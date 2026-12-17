import { ExternalAccountClient, GoogleAuth } from 'google-auth-library';
import { getVercelOidcToken } from '@vercel/oidc';
import { canReceiveRoomPush, hash } from './pushService.js';
import { canAccessRoom } from './authorization.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const q = encodeURIComponent;
const tokenValid = token => typeof token === 'string' && /^[\x21-\x7e]{20,4096}$/.test(token);
const capabilityValid = token => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);

// FCM payloads are small and are visible to the provider and the recipient device.
// Read the persisted message, never an untrusted action's proposed content.
export function nativeMessagePreview(message) {
  const clean = (value, limit) => Array.from(String(value || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, limit).join('');
  return {
    type: 'message',
    sender: clean(message.sender_name, 80) || 'i-tutor',
    preview: clean(message.body, 180) || (Array.isArray(message.attachments) && message.attachments.length ? 'Sent an attachment' : 'New message')
  };
}

export function nativePushFederation(env) {
  const project = env.FCM_PROJECT_ID || '';
  const number = env.FCM_PROJECT_NUMBER || '';
  const email = env.FCM_SERVICE_ACCOUNT_EMAIL || '';
  const pool = env.FCM_IDENTITY_POOL_ID || '';
  const provider = env.FCM_IDENTITY_PROVIDER_ID || '';
  if (!/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(project) || !/^[0-9]{6,20}$/.test(number) ||
      !/^[a-z0-9-]{6,30}@[a-z][a-z0-9-]{4,61}[a-z0-9]\.iam\.gserviceaccount\.com$/.test(email) ||
      !email.endsWith(`@${project}.iam.gserviceaccount.com`) ||
      !/^[a-z0-9-]{4,32}$/.test(pool) || !/^[a-z0-9-]{4,32}$/.test(provider)) return null;
  const audience = `//iam.googleapis.com/projects/${number}/locations/global/workloadIdentityPools/${pool}/providers/${provider}`;
  // STS uses the provider resource name; the JWT uses its HTTPS audience URL.
  return { project, email, audience, tokenAudience: `https:${audience}` };
}

// Only server-side service account credentials belong here; never ship them in an APK.
export function createNativePushService({ db, env = process.env, send: injectedSend }) {
  function credentials() {
    try {
      const value = JSON.parse(env.FCM_SERVICE_ACCOUNT || '{}');
      if (value.type !== 'service_account' || !/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(value.project_id || '') ||
          typeof value.client_email !== 'string' || !value.client_email.endsWith('.gserviceaccount.com') ||
          typeof value.private_key !== 'string' || !value.private_key.includes('PRIVATE KEY')) return null;
      return value;
    } catch { return null; }
  }
  const federation = () => nativePushFederation(env);
  const configured = () => Boolean((federation() || credentials()) && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
  let client;
  async function send(token, data = { type: 'message' }, ttl = '86400s') {
    const fed = federation();
    const account = fed ? null : credentials();
    if (!client && fed) client = ExternalAccountClient.fromJSON({
      type: 'external_account', audience: fed.audience,
      subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
      token_url: 'https://sts.googleapis.com/v1/token',
      service_account_impersonation_url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${fed.email}:generateAccessToken`,
      scopes: ['https://www.googleapis.com/auth/firebase.messaging'],
      subject_token_supplier: { getSubjectToken: () => getVercelOidcToken({ audience: fed.tokenAudience }) }
    });
    if (!client) client = new GoogleAuth({ credentials: account, scopes: ['https://www.googleapis.com/auth/firebase.messaging'] });
    const result = await client.getAccessToken();
    const accessToken = typeof result === 'string' ? result : result?.token;
    if (!accessToken) throw new Error('FCM authorization unavailable');
    const response = await fetch(`https://fcm.googleapis.com/v1/projects/${fed?.project || account.project_id}/messages:send`, {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token, data, android: { priority: 'high', ttl } } })
    });
    if (!response.ok) {
      // Only FCM's explicit UNREGISTERED code proves the token is invalid. A 404
      // alone can instead mean a misconfigured project and must not delete devices.
      let data = {};
      try { data = await response.json(); } catch { /* transient provider failure */ }
      const expired = data.error?.details?.some?.(item => item.errorCode === 'UNREGISTERED');
      throw Object.assign(new Error('FCM delivery failed'), { expired: Boolean(expired) });
    }
  }
  async function subscribe({ profile, token, deviceToken, sound, rich, requestOrigin }) {
    if (!configured()) throw fail(503, 'Android notifications are not configured on the server yet.');
    if (!['http://localhost', 'https://localhost', 'capacitor://localhost'].includes(requestOrigin)) throw fail(403, 'Enable notifications in the Android app.');
    if (!profile || profile.status !== 'active' || profile.role === 'visitor') throw fail(401, 'Sign in to an active account.');
    if (!tokenValid(token) || !capabilityValid(deviceToken)) throw fail(400, 'Invalid device registration.');
    await db('itutor_native_push_devices?on_conflict=token_hash', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: { token_hash: hash(token), user_id: profile.id, fcm_token: token,
        capability_hash: hash(deviceToken), sound: Boolean(sound), rich: rich === true, updated_at: new Date().toISOString() }
    });
  }
  async function unsubscribe({ token, deviceToken }) {
    if (!tokenValid(token) || !capabilityValid(deviceToken)) throw fail(400, 'Invalid device registration.');
    await db(`itutor_native_push_devices?token_hash=eq.${hash(token)}&capability_hash=eq.${hash(deviceToken)}`, { method: 'DELETE', prefer: 'return=minimal' });
  }
  async function notifyMessages(actions, snapshot) {
    if (!configured() || snapshot.backend !== 'supabase') return;
    const ids = new Set(actions.filter(a => a.type === 'SEND_MESSAGE').map(a => a.payload?.id));
    if (!ids.size) return;
    let unsentDevices = 0;
    let skippedMessages = 0;
    const budgetRaw = Number(env.ITUTOR_PUSH_BUDGET_MS);
    const deadline = Date.now() + (env.ITUTOR_PUSH_BUDGET_MS !== undefined && env.ITUTOR_PUSH_BUDGET_MS !== '' && Number.isFinite(budgetRaw)
      ? Math.max(0, budgetRaw) : 7000);
    const batchSize = Math.max(1, Number(env.ITUTOR_PUSH_BATCH) || 32);
    const devices = await db('itutor_native_push_devices?select=token_hash,user_id,fcm_token,rich');
    const profiles = new Map((snapshot.profiles || []).map(p => [p.id, p]));
    for (const id of ids) {
      if (typeof id !== 'string') continue;
      if (Date.now() >= deadline) { skippedMessages += 1; continue; }
      const [message] = await db(`itutor_v2_messages?id=eq.${q(id)}&select=id,room_id,sender_id,sender_name,body,attachments&limit=1`);
      if (!message) continue;
      const room = snapshot.rooms?.find(r => r.id === message.room_id);
      if (!room) continue;
      const targets = devices.filter(d => d.user_id !== message.sender_id && profiles.has(d.user_id) && canReceiveRoomPush(profiles.get(d.user_id), room) && canAccessRoom(profiles.get(d.user_id), room));
      for (let i = 0; i < targets.length; i += batchSize) {
        if (Date.now() >= deadline) {
          unsentDevices += targets.length - i;
          break;
        }
        const batch = targets.slice(i, i + batchSize);
        let fresh;
        try {
          fresh = await db('itutor_native_push_deliveries?on_conflict=message_id,token_hash', {
            method: 'POST', prefer: 'resolution=ignore-duplicates,return=representation',
            body: batch.map(device => ({ message_id: message.id, token_hash: device.token_hash }))
          });
        } catch {
          unsentDevices += batch.length;
          continue;
        }
        const freshSet = new Set((Array.isArray(fresh) ? fresh : []).map(row => row?.token_hash));
        await Promise.allSettled(batch.filter(device => freshSet.has(device.token_hash)).map(async device => {
          const path = `itutor_native_push_deliveries?message_id=eq.${q(message.id)}&token_hash=eq.${device.token_hash}`;
          try {
            if (!tokenValid(device.fcm_token)) throw new Error('Invalid stored FCM token');
            const data = device.rich && typeof message.room_id === 'string' && message.room_id.length <= 200 ? {
              ...nativeMessagePreview(message), room: message.room_id, recipient: device.user_id, message_id: message.id
            } : { type: 'message' };
            await (injectedSend || send)(device.fcm_token, data);
          } catch (err) {
            if (err.expired) await db(`itutor_native_push_devices?token_hash=eq.${device.token_hash}`, { method: 'DELETE', prefer: 'return=minimal' });
            else {
              await db(path, { method: 'DELETE', prefer: 'return=minimal' });
              console.warn('Native push delivery failed; message remains saved.');
            }
          }
        }));
      }
    }
    if (unsentDevices || skippedMessages) {
      console.warn(`Native push budget exhausted: ${unsentDevices} device(s), ${skippedMessages} message(s) unsent.`);
    }
  }
  async function notifyCallOffer({ toUserId, fromName, roomId, callId }) {
    if (!configured() || !toUserId || !callId) return;
    let devices = [];
    try {
      devices = await db(`itutor_native_push_devices?user_id=eq.${q(toUserId)}&select=token_hash,fcm_token,rich`);
    } catch { return; }
    await Promise.allSettled(devices.map(async (device) => {
      try {
        if (!tokenValid(device.fcm_token)) return;
        await (injectedSend || send)(device.fcm_token, {
          type: 'call', recipient: toUserId, room: roomId, call_id: callId, sender: fromName || 'i-tutor',
        }, '60s');
      } catch (err) {
        if (err.expired) {
          await db(`itutor_native_push_devices?token_hash=eq.${q(device.token_hash)}`, { method: 'DELETE', prefer: 'return=minimal' });
        }
      }
    }));
  }
  return { configured, subscribe, unsubscribe, notifyMessages, notifyCallOffer };
}

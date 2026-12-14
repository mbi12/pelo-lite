import { ExternalAccountClient, GoogleAuth } from 'google-auth-library';
import { getVercelOidcToken } from '@vercel/oidc';
import { canReceiveRoomPush, hash } from './pushService.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const q = encodeURIComponent;
const tokenValid = token => typeof token === 'string' && /^[\x21-\x7e]{20,4096}$/.test(token);
const capabilityValid = token => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);

// Classify provider failures without storing credentials, account IDs, URLs, or error text.
export function classifyGoogleAuthError(err) {
  const url = String(err?.config?.url || err?.response?.config?.url || '');
  let host = '';
  try { host = new URL(url).hostname; } catch { /* no transport metadata */ }
  const service = host === 'sts.googleapis.com' ? 'sts' : host === 'iamcredentials.googleapis.com' ? 'iam' : 'unknown';
  const status = Number(err?.response?.status || err?.status || err?.code);
  const safeStatus = Number.isInteger(status) && status >= 400 && status <= 599 ? status : 0;
  const raw = err?.response?.data?.error;
  const reason = typeof raw === 'string' ? raw : raw?.status;
  const allowed = ['invalid_grant', 'invalid_target', 'unauthorized_client', 'invalid_request', 'invalid_scope', 'permission_denied', 'unauthenticated', 'not_found'];
  const normalized = String(reason || '').toLowerCase();
  return `google_auth_${service}_${safeStatus}_${allowed.includes(normalized) ? normalized : 'other'}`;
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
  // The STS request requires the provider's full resource name (//...),
  // while the incoming OIDC JWT must use the HTTPS audience URL.
  const audience = `//iam.googleapis.com/projects/${number}/locations/global/workloadIdentityPools/${pool}/providers/${provider}`;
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
  // Temporary, privacy-preserving delivery diagnostics for the ongoing phone test.
  // This records stages only, never tokens, account IDs, messages or provider errors.
  async function trace(stage) {
    if (Date.now() > Date.parse('2026-12-14T23:30:00Z')) return;
    try { await db('itutor_native_push_diagnostics', { method: 'POST', prefer: 'return=minimal', body: { stage } }); } catch { /* diagnostics must never break messages */ }
  }
  let client;
  async function send(token) {
    const fed = federation();
    const account = fed ? null : credentials();
    if (!client && fed) client = ExternalAccountClient.fromJSON({
      type: 'external_account', audience: fed.audience,
      subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
      token_url: 'https://sts.googleapis.com/v1/token',
      service_account_impersonation_url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${fed.email}:generateAccessToken`,
      scopes: ['https://www.googleapis.com/auth/firebase.messaging'],
      subject_token_supplier: { getSubjectToken: async () => { try { return await getVercelOidcToken({ audience: fed.tokenAudience }); } catch (err) { await trace('oidc_error'); throw err; } } }
    });
    if (!client) client = new GoogleAuth({ credentials: account, scopes: ['https://www.googleapis.com/auth/firebase.messaging'] });
    let result;
    try { result = await client.getAccessToken(); } catch (err) { await trace(classifyGoogleAuthError(err)); throw err; }
    const accessToken = typeof result === 'string' ? result : result?.token;
    if (!accessToken) throw new Error('FCM authorization unavailable');
    const response = await fetch(`https://fcm.googleapis.com/v1/projects/${fed?.project || account.project_id}/messages:send`, {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token, data: { type: 'message' }, android: { priority: 'high', ttl: '86400s' } } })
    });
    if (!response.ok) {
      await trace(`fcm_http_${Number.isInteger(response.status) ? response.status : 0}`);
      // Only FCM's explicit UNREGISTERED code proves the token is invalid. A 404
      // alone can instead mean a misconfigured project and must not delete devices.
      let data = {};
      try { data = await response.json(); } catch { /* transient provider failure */ }
      const expired = data.error?.details?.some?.(item => item.errorCode === 'UNREGISTERED');
      throw Object.assign(new Error('FCM delivery failed'), { expired: Boolean(expired) });
    }
  }
  async function subscribe({ profile, token, deviceToken, sound, requestOrigin }) {
    if (!configured()) throw fail(503, 'Android notifications are not configured on the server yet.');
    if (!['http://localhost', 'https://localhost', 'capacitor://localhost'].includes(requestOrigin)) throw fail(403, 'Enable notifications in the Android app.');
    if (!profile || profile.status !== 'active' || profile.role === 'visitor') throw fail(401, 'Sign in to an active account.');
    if (!tokenValid(token) || !capabilityValid(deviceToken)) throw fail(400, 'Invalid device registration.');
    await db('itutor_native_push_devices?on_conflict=token_hash', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: { token_hash: hash(token), user_id: profile.id, fcm_token: token,
        capability_hash: hash(deviceToken), sound: Boolean(sound), updated_at: new Date().toISOString() }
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
    await trace('begin');
    const devices = await db('itutor_native_push_devices?select=token_hash,user_id,fcm_token');
    const profiles = new Map((snapshot.profiles || []).map(p => [p.id, p]));
    for (const id of ids) {
      if (typeof id !== 'string') continue;
      const [message] = await db(`itutor_v2_messages?id=eq.${q(id)}&select=id,room_id,sender_id&limit=1`);
      if (!message) { await trace('message_missing'); continue; }
      const room = snapshot.rooms?.find(r => r.id === message.room_id);
      if (!room) { await trace('room_missing'); continue; }
      const targets = devices.filter(d => d.user_id !== message.sender_id && profiles.has(d.user_id) && canReceiveRoomPush(profiles.get(d.user_id), room));
      await trace(targets.length ? 'targets_found' : 'no_targets');
      for (let i = 0; i < targets.length; i += 8) {
        await Promise.allSettled(targets.slice(i, i + 8).map(async device => {
          const path = `itutor_native_push_deliveries?message_id=eq.${q(message.id)}&token_hash=eq.${device.token_hash}`;
          let claim;
          try { claim = await db('itutor_native_push_deliveries?on_conflict=message_id,token_hash', {
            method: 'POST', prefer: 'resolution=ignore-duplicates,return=representation',
            body: { message_id: message.id, token_hash: device.token_hash }
          }); } catch (err) { await trace('claim_error'); throw err; }
          if (!claim?.length) { await trace('already_claimed'); return; }
          await trace('claimed');
          try {
            if (!tokenValid(device.fcm_token)) throw new Error('Invalid stored FCM token');
            await (injectedSend || send)(device.fcm_token);
            await trace('sent');
          } catch (err) {
            await trace('send_error');
            if (err.expired) await db(`itutor_native_push_devices?token_hash=eq.${device.token_hash}`, { method: 'DELETE', prefer: 'return=minimal' });
            else {
              await db(path, { method: 'DELETE', prefer: 'return=minimal' });
              console.warn('Native push delivery failed; message remains saved.');
            }
          }
        }));
      }
    }
  }
  return { configured, subscribe, unsubscribe, notifyMessages };
}

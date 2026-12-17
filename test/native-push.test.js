import test from 'node:test';
import assert from 'node:assert/strict';
import { createNativePushService, nativePushFederation, nativeMessagePreview } from '../src/nativePushService.js';
import { hash } from '../src/pushService.js';

const token = 'some_FCM_registration_token_0123456789';
const deviceToken = 'a'.repeat(64);
const env = { SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fake', FCM_SERVICE_ACCOUNT: JSON.stringify({
  type: 'service_account', project_id: 'test-project', client_email: 'test@test-project.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY----- fake'
}) };
const actor = (id, extras = {}) => ({ id, status: 'active', role: 'student', subjects: ['Math'], ...extras });
const snapshot = { backend: 'supabase', profiles: [actor('sender'), actor('recipient'), actor('outsider'), actor('suspended', { status: 'suspended' })],
  rooms: [{ id: 'r', room_type: 'direct', participant_ids: ['sender', 'recipient', 'suspended'] }] };
const action = { type: 'SEND_MESSAGE', payload: { id: 'm', body: 'must not appear' } };
function harness(send = async () => {}, rich = false) {
  let saved; const removed = [], claims = new Set();
  const devices = ['sender', 'recipient', 'outsider', 'suspended'].map((id) => ({ user_id: id, fcm_token: token + id, token_hash: hash(id), rich }));
  const db = async (path, options = {}) => {
    if (path === 'itutor_native_push_devices?on_conflict=token_hash') { saved = options.body; return; }
    if (path.startsWith('itutor_native_push_devices?') && options.method === 'DELETE') { removed.push(path); return; }
    if (path === 'itutor_native_push_devices?select=token_hash,user_id,fcm_token,rich') return devices;
    if (path.startsWith('itutor_v2_messages?')) return [{ id: 'm', room_id: 'r', sender_id: 'sender', sender_name: 'Teacher', body: 'Hello', attachments: [] }];
    if (path.startsWith('itutor_native_push_deliveries?on_conflict=')) {
      const rows = Array.isArray(options.body) ? options.body : [options.body];
      const inserted = [];
      for (const row of rows) {
        const key = `${row.message_id}:${row.token_hash}`;
        if (!claims.has(key)) { claims.add(key); inserted.push(row); }
      }
      return inserted;
    }
    if (path.startsWith('itutor_native_push_deliveries?') && options.method === 'DELETE') {
      const p = new URLSearchParams(path.split('?')[1]);
      claims.delete(`${p.get('message_id').slice(3)}:${p.get('token_hash').slice(3)}`); return;
    }
    throw new Error(`unexpected query ${path}`);
  };
  return { service: createNativePushService({ db, env, send }), removed, get saved() { return saved; } };
}
test('native registration requires config, an active authenticated account, origin, token and capability', async () => {
  const h = harness(); const args = { profile: actor('recipient'), token, deviceToken, sound: true, requestOrigin: 'https://localhost' };
  for (const patch of [{ profile: null }, { profile: actor('x', { status: 'suspended' }) }, { requestOrigin: 'https://evil.invalid' }, { token: 'bad' }, { deviceToken: 'bad' }]) {
    await assert.rejects(h.service.subscribe({ ...args, ...patch }));
  }
  await h.service.subscribe(args);
  assert.equal(h.saved.user_id, 'recipient');
  assert.equal(h.saved.capability_hash, hash(deviceToken));
  await h.service.unsubscribe({ token, deviceToken });
  assert.match(h.removed[0], new RegExp(`capability_hash=eq.${hash(deviceToken)}`));
  const disabled = createNativePushService({ db() { throw Error('not called'); }, env: {} });
  assert.equal(disabled.configured(), false);
  await assert.rejects(disabled.subscribe(args), { status: 503 });
  await disabled.notifyMessages([action], snapshot);
});
test('native dispatch uses persisted messages, filters recipients and prevents duplicates', async () => {
  const sent = []; const h = harness(async (...args) => sent.push(args));
  await h.service.notifyMessages([action], snapshot);
  await h.service.notifyMessages([action], snapshot);
  assert.deepEqual(sent, [[token + 'recipient', { type: 'message' }]]);
  await h.service.notifyMessages([action], { ...snapshot, backend: 'local' });
  assert.equal(sent.length, 1);
});
test('expired FCM token is removed; temporary failure releases claim for retries', async () => {
  const gone = harness(async () => { throw Object.assign(Error('expired'), { expired: true }); });
  await gone.service.notifyMessages([action], snapshot);
  assert.equal(gone.removed.length, 1);
  let tries = 0; const flaky = harness(async () => { if (++tries === 1) throw Error('temporary'); });
  await flaky.service.notifyMessages([action], snapshot);
  await flaky.service.notifyMessages([action], snapshot);
  assert.equal(tries, 2);
});

test('native opt-in and sign-out register and revoke the same device capability', async (t) => {
  const old = { Capacitor: globalThis.Capacitor, localStorage: globalThis.localStorage, fetch: globalThis.fetch };
  t.after(() => Object.assign(globalThis, old));
  const map = new Map(), calls = [], operations = [];
  globalThis.localStorage = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) };
  globalThis.Capacitor = { isNativePlatform: () => true, Plugins: { NativePush: {
    getToken: async opts => { operations.push(['getToken', opts]); return { token }; },
    setEnabled: async opts => { operations.push(['setEnabled', opts]); }
  } } };
  globalThis.fetch = async (path, opts = {}) => {
    calls.push([path, opts.body && JSON.parse(opts.body)]);
    return { ok: true, json: async () => path.endsWith('/config') ? { enabled: true } : { ok: true } };
  };
  const { enableClosedAppNotifications, disableClosedAppNotifications, getPushDevice, refreshNativeNotifications } = await import('../public/js/notifications.js');
  await enableClosedAppNotifications({ id: 'recipient' }, { sound: false });
  assert.equal(getPushDevice().userId, 'recipient');
  assert.ok(calls[1][0].endsWith('/api/native-push/subscribe'));
  assert.equal(calls[1][1].sound, false);
  assert.deepEqual(operations[1], ['setEnabled', { enabled: true, sound: false, userId: 'recipient', session: '', syncUrl: 'https://i-tutor-alpha.vercel.app/api/sync' }]);
  await refreshNativeNotifications({ id: 'recipient' });
  assert.ok(operations.some(([name, args]) => name === 'getToken' && args.noPrompt));
  await disableClosedAppNotifications();
  const revoke = calls.find(([path]) => path.endsWith('/api/native-push/unsubscribe'))[1];
  assert.equal(revoke.deviceToken, calls[1][1].deviceToken);
  assert.equal(getPushDevice(), null);
  assert.deepEqual(operations.at(-1), ['setEnabled', { enabled: false }]);
});

test('native sign-out disables local alerts first and retains revocation capability when offline', async (t) => {
  const old = { Capacitor: globalThis.Capacitor, localStorage: globalThis.localStorage, fetch: globalThis.fetch };
  t.after(() => Object.assign(globalThis, old));
  const map = new Map(), operations = [];
  globalThis.localStorage = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) };
  globalThis.Capacitor = { isNativePlatform: () => true, Plugins: { NativePush: {
    getToken: async () => ({ token }), setEnabled: async opts => operations.push(opts.enabled)
  } } };
  let offline = false;
  globalThis.fetch = async (url) => {
    if (offline && url.endsWith('/unsubscribe')) throw new Error('offline');
    return { ok: true, json: async () => url.endsWith('/config') ? { enabled: true } : { ok: true } };
  };
  const { enableClosedAppNotifications, disableClosedAppNotifications, getPushDevice } = await import('../public/js/notifications.js');
  await enableClosedAppNotifications({ id: 'recipient' });
  offline = true;
  await assert.rejects(disableClosedAppNotifications());
  assert.equal(operations.at(-1), false);
  assert.equal(getPushDevice().userId, 'recipient');
  offline = false;
  await disableClosedAppNotifications();
  assert.equal(getPushDevice(), null);
});

test('a sign-out queued during a pending native opt-in revokes the device after registration', async (t) => {
  const old = { Capacitor: globalThis.Capacitor, localStorage: globalThis.localStorage, fetch: globalThis.fetch };
  t.after(() => Object.assign(globalThis, old));
  const map = new Map(), events = [];
  globalThis.localStorage = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) };
  let proceed; const wait = new Promise(resolve => { proceed = resolve; });
  globalThis.Capacitor = { isNativePlatform: () => true, Plugins: { NativePush: {
    getToken: async () => { await wait; return { token }; },
    setEnabled: async opts => events.push(`enabled:${opts.enabled}`)
  } } };
  globalThis.fetch = async url => {
    events.push(url.split('/').at(-1));
    return { ok: true, json: async () => url.endsWith('/config') ? { enabled: true } : { ok: true } };
  };
  const { enableClosedAppNotifications, disableClosedAppNotifications, getPushDevice } = await import('../public/js/notifications.js');
  const enabling = enableClosedAppNotifications({ id: 'recipient' });
  // Allow the permission request to start before sign-out.
  await new Promise(resolve => setImmediate(resolve));
  const disabling = disableClosedAppNotifications();
  proceed();
  await Promise.all([enabling, disabling]);
  assert.equal(getPushDevice(), null);
  assert.deepEqual(events.slice(-4), ['enabled:true', 'subscribe', 'enabled:false', 'unsubscribe']);
});

test('keyless FCM configuration accepts only valid workload identity settings', () => {
  const keyless = {
    SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fake',
    FCM_PROJECT_ID: 'example-project', FCM_PROJECT_NUMBER: '123456789012',
    FCM_SERVICE_ACCOUNT_EMAIL: 'notifications@example-project.iam.gserviceaccount.com',
    FCM_IDENTITY_POOL_ID: 'vercel-pool', FCM_IDENTITY_PROVIDER_ID: 'vercel-provider'
  };
  assert.equal(createNativePushService({ db() {}, env: keyless }).configured(), true);
  const fed = nativePushFederation(keyless);
  assert.equal(fed.audience, '//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/vercel-pool/providers/vercel-provider');
  assert.equal(fed.tokenAudience, `https:${fed.audience}`);
  for (const patch of [{ FCM_PROJECT_NUMBER: 'not-a-number' }, { FCM_IDENTITY_POOL_ID: '../../bad' },
    { FCM_SERVICE_ACCOUNT_EMAIL: 'fake@example.com' }, { FCM_PROJECT_ID: 'evil/invalid' }]) {
    assert.equal(createNativePushService({ db() {}, env: { ...keyless, ...patch } }).configured(), false);
  }
});

test('native preview uses bounded plain text and handles attachments', () => {
  assert.deepEqual(nativeMessagePreview({ sender_name: '  Ms.\nTeacher ', body: ' Hi\nthere! ' }),
    { type: 'message', sender: 'Ms. Teacher', preview: 'Hi there!' });
  assert.equal(nativeMessagePreview({ attachments: [{ name: 'x' }] }).preview, 'Sent an attachment');
  assert.equal(Array.from(nativeMessagePreview({ body: '😀'.repeat(300) }).preview).length, 180);
});

test('rich native pushes use persisted content and remain limited to allowed recipients', async () => {
  const sent = []; const h = harness(async (...args) => sent.push(args), true);
  await h.service.notifyMessages([action], snapshot);
  assert.deepEqual(sent, [[token + 'recipient', { type: 'message', sender: 'Teacher', preview: 'Hello', room: 'r', recipient: 'recipient', message_id: 'm' }]]);
});

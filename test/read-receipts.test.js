import test from 'node:test';
import assert from 'node:assert/strict';
import { createReadReceiptService } from '../src/readReceiptService.js';

const actor = { id: 'p1', role: 'parent', status: 'active' };
function harness(room = { id: 'r1', room_type: 'direct', participant_ids: ['p1', 'p2'] }) {
  const calls = [];
  const db = async (path, options = {}) => {
    calls.push([path, options]);
    if (path.startsWith('itutor_v2_rooms?')) return room ? [room] : [];
    if (path.startsWith('itutor_v2_messages?') && path.includes('sender_id=eq.')) return [{ id: 'mine' }];
    if (path.startsWith('itutor_v2_messages?')) return [{ id: 'theirs', sender_id: 'p2' }, { id: 'mine', sender_id: 'p1' }];
    if (path.startsWith('itutor_message_reads?on_conflict')) return [];
    if (path.startsWith('itutor_message_reads?')) return [{ message_id: 'mine' }, { message_id: 'unrelated' }];
    if (path.startsWith('itutor_message_deliveries?on_conflict')) return [];
    if (path.startsWith('itutor_message_deliveries?')) return [{ message_id: 'mine' }];
    throw new Error(path);
  };
  return { service: createReadReceiptService({ db }), calls };
}
test('read marking is limited to other senders and authorized rooms', async () => {
  const h = harness();
  await h.service.mark(actor, 'r1', ['theirs', 'mine', 'theirs']);
  const write = h.calls.find(([path]) => path.includes('on_conflict'))[1];
  assert.deepEqual(write.body, [{ message_id: 'theirs', room_id: 'r1', reader_id: 'p1' }]);
  await assert.rejects(harness({ id: 'r1', room_type: 'direct', participant_ids: ['p2'] }).service.mark(actor, 'r1', ['theirs']), { status: 403 });
  await assert.rejects(h.service.mark(actor, 'r1', ['bad,id']), { status: 400 });
});
test('status reveals only reads of the current account’s own messages', async () => {
  const h = harness();
  assert.deepEqual(await h.service.status(actor, 'r1', ['mine']), { saved: ['mine'], delivered: ['mine'], read: ['mine'] });
  await assert.rejects(h.service.status({ ...actor, status: 'suspended' }, 'r1', ['mine']), { status: 401 });
});

test('client marks only visible messages and displays only confirmed receipts', async (t) => {
  const old = { document: globalThis.document, window: globalThis.window, localStorage: globalThis.localStorage, fetch: globalThis.fetch, IntersectionObserver: globalThis.IntersectionObserver };
  t.after(() => Object.assign(globalThis, old));
  let callback, requests = [];
  const bubble = { dataset: { incomingMessage: 'theirs' } };
  const badge = { dataset: { receiptFor: 'mine' }, hidden: false, getBoundingClientRect: () => ({ top: 5, bottom: 10 }), setAttribute() {}, classList: { toggle() {} } };
  const root = { isConnected: true, getClientRects: () => [1], getBoundingClientRect: () => ({ top: 0, bottom: 100 }), querySelectorAll: selector => selector === '[data-incoming-message]' ? [bubble] : [badge] };
  globalThis.document = { hidden: false };
  globalThis.window = { IntersectionObserver: true };
  globalThis.localStorage = { getItem: () => '' };
  globalThis.IntersectionObserver = class { constructor(cb) { callback = cb; } observe() {} disconnect() {} };
  globalThis.fetch = async (url, options) => {
    requests.push([url, options]);
    return { ok: true, json: async () => ({ saved: ['mine'], delivered: ['mine'], read: ['mine'] }) };
  };
  const { createReadReceiptController } = await import('../public/js/readReceipts.js');
  const ctl = createReadReceiptController({ getContext: () => ({ userId: 'p1', roomId: 'r1', root }) });
  ctl.scan();
  await ctl.poll();
  assert.equal(badge.dataset.state, 'read');
  assert.equal(badge.title, 'Read by a participant');
  assert.equal(requests.length, 1);
  callback([{ target: bubble, isIntersecting: false, intersectionRatio: 0 }]);
  await new Promise(resolve => setTimeout(resolve, 550));
  assert.equal(requests.length, 1);
  callback([{ target: bubble, isIntersecting: true, intersectionRatio: 0.8 }]);
  await new Promise(resolve => setTimeout(resolve, 550));
  assert.equal(requests.length, 2);
  assert.deepEqual(JSON.parse(requests[1][1].body), { room: 'r1', ids: ['theirs'] });
});

test('mobile chat gives scrolling space to the message list and keeps composer in layout', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
  const manifest = readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  assert.match(css, /\.main-stage\.is-chat-layout \{ height: 100dvh/);
  assert.match(css, /\.is-chat-layout \.chat-messages-scroll \{ min-height: 0; max-height: none; flex: 1 1 0;/);
  assert.match(css, /\.is-chat-layout \.chat-composer-bar \{ flex: 0 0 auto;/);
  assert.match(manifest, /android:windowSoftInputMode="adjustResize"/);
});

test('delivery receipts are recorded separately and never for own messages', async () => {
  const h = harness();
  await h.service.mark(actor, 'r1', ['theirs', 'mine'], 'delivered');
  const entry = h.calls.find(([path]) => path.startsWith('itutor_message_deliveries?on_conflict'));
  assert.deepEqual(entry[1].body, [{ message_id: 'theirs', room_id: 'r1', reader_id: 'p1' }]);
});

test('older clients still receive read receipts without an id list', async () => {
  const h = harness();
  const status = await h.service.status(actor, 'r1');
  assert.deepEqual(status.read, ['mine']);
});

test('delivery acknowledgments include only incoming messages and retry on failure', async (t) => {
  const old = { localStorage: globalThis.localStorage, fetch: globalThis.fetch };
  t.after(() => Object.assign(globalThis, old));
  globalThis.localStorage = { getItem: () => '' };
  const calls = [];
  globalThis.fetch = async (url, options) => { calls.push(JSON.parse(options.body)); return { ok: calls.length > 1 }; };
  const { createDeliveryAcknowledger } = await import('../public/js/messageDelivery.js');
  const ack = createDeliveryAcknowledger();
  const messages = [{ id: 'mine', room_id: 'r1', sender_id: 'p1' }, { id: 'theirs', room_id: 'r1', sender_id: 'p2' }];
  await ack('p1', messages); await ack('p1', messages); await ack('p1', messages);
  assert.deepEqual(calls, [{ room: 'r1', ids: ['theirs'] }, { room: 'r1', ids: ['theirs'] }]);
});


test('receipts work when Safari lacks AbortSignal.timeout', async (t) => {
  const originalTimeout = AbortSignal.timeout;
  const old = { document: globalThis.document, window: globalThis.window, localStorage: globalThis.localStorage, fetch: globalThis.fetch, IntersectionObserver: globalThis.IntersectionObserver };
  t.after(() => { AbortSignal.timeout = originalTimeout; Object.assign(globalThis, old); });
  AbortSignal.timeout = undefined;
  globalThis.document = { hidden: false };
  globalThis.window = { IntersectionObserver: true };
  globalThis.localStorage = { getItem: () => '' };
  let callback;
  globalThis.IntersectionObserver = class { constructor(cb) { callback = cb; } observe() {} disconnect() {} };
  const bubble = { dataset: { incomingMessage: 'theirs' } };
  const badge = { dataset: { receiptFor: 'mine' }, getBoundingClientRect: () => ({ top: 1, bottom: 2 }), setAttribute() {} };
  const root = { isConnected: true, getClientRects: () => [1], getBoundingClientRect: () => ({ top: 0, bottom: 100 }), querySelectorAll: s => s === '[data-incoming-message]' ? [bubble] : [badge] };
  const requests = [];
  globalThis.fetch = async (url, options) => { requests.push({ url, options }); return { ok: true, json: async () => ({ saved: ['mine'], delivered: ['mine'], read: [] }) }; };
  const { createReadReceiptController } = await import('../public/js/readReceipts.js');
  const ctl = createReadReceiptController({ getContext: () => ({ userId: 'p1', roomId: 'r1', root }) });
  ctl.scan(); await ctl.poll();
  assert.equal(badge.dataset.state, 'delivered');
  callback([{ target: bubble, isIntersecting: true, intersectionRatio: 1 }]);
  await new Promise(resolve => setTimeout(resolve, 550));
  assert.equal(requests.length, 2);
  assert.equal(requests[1].options.method, 'POST');
  const { createDeliveryAcknowledger } = await import('../public/js/messageDelivery.js');
  await createDeliveryAcknowledger()('p1', [{ id: 'theirs', room_id: 'r1', sender_id: 'p2' }]);
  assert.equal(requests.length, 3);
  assert.equal(requests[2].url, '/api/message-deliveries');
});

test('fallback for browsers without IntersectionObserver only marks a visible bubble', async (t) => {
  const old = { document: globalThis.document, window: globalThis.window, localStorage: globalThis.localStorage, fetch: globalThis.fetch };
  t.after(() => Object.assign(globalThis, old));
  globalThis.document = { hidden: false };
  globalThis.window = { innerHeight: 500, innerWidth: 300 };
  globalThis.localStorage = { getItem: () => '' };
  const visible = { dataset: { incomingMessage: 'visible' }, getBoundingClientRect: () => ({ top: 5, bottom: 105, left: 0, right: 100, width: 100, height: 100 }) };
  const offscreen = { dataset: { incomingMessage: 'offscreen' }, getBoundingClientRect: () => ({ top: 600, bottom: 700, left: 0, right: 100, width: 100, height: 100 }) };
  const root = { isConnected: true, getClientRects: () => [1], getBoundingClientRect: () => ({ top: 0, bottom: 400, left: 0, right: 300 }), querySelectorAll: s => s === '[data-incoming-message]' ? [visible, offscreen] : [] };
  const requests = [];
  globalThis.fetch = async (url, options) => { requests.push(JSON.parse(options.body)); return { ok: true }; };
  const { createReadReceiptController } = await import('../public/js/readReceipts.js');
  createReadReceiptController({ getContext: () => ({ userId: 'p1', roomId: 'r1', root }) }).scan();
  await new Promise(resolve => setTimeout(resolve, 550));
  assert.deepEqual(requests, [{ room: 'r1', ids: ['visible'] }]);
});

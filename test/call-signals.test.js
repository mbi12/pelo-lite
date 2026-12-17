import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';

async function json(response) {
  return response.json();
}

function post(baseUrl, url, headers, body) {
  return fetch(`${baseUrl}${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

test('call signaling validates direct rooms, scopes sync by recipient, and fast-peeks', async (t) => {
  const previousPassword = process.env.ITUTOR_LOCAL_ADMIN_PASSWORD;
  const previousDb = process.env.ITUTOR_LOCAL_DB_PATH;
  process.env.ITUTOR_LOCAL_ADMIN_PASSWORD = 'Local-test-admin-2026!';
  const tempDb = path.join(os.tmpdir(), `itutor-call-test-${process.pid}-${Date.now()}.json`);
  process.env.ITUTOR_LOCAL_DB_PATH = tempDb;
  t.after(() => {
    if (previousPassword === undefined) delete process.env.ITUTOR_LOCAL_ADMIN_PASSWORD;
    else process.env.ITUTOR_LOCAL_ADMIN_PASSWORD = previousPassword;
    if (previousDb === undefined) delete process.env.ITUTOR_LOCAL_DB_PATH;
    else process.env.ITUTOR_LOCAL_DB_PATH = previousDb;
    try { fs.unlinkSync(tempDb); } catch { /* already gone */ }
  });

  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const adminLogin = await json(await post(baseUrl, '/api/auth/login', {}, {
    identifier: 'admin-itutor', password: 'Local-test-admin-2026!',
  }));
  assert.ok(adminLogin.token, 'admin login');
  const adminHeaders = { Authorization: `Bearer ${adminLogin.token}` };
  const adminId = adminLogin.profile.id;

  // Second account: the call peer.
  const suffix = Date.now();
  const peerId = `call-peer-${suffix}`;
  const peerEmail = `call-${suffix}@example.com`;
  const peerProfile = {
    id: peerId, name: 'Call Peer', role: 'student', subtitle: 'Form 4', grade: 'Form 4',
    email: peerEmail, phone: '70000000', status: 'active', subjects: ['Mathematics'],
    selected_plan: 'Test', linked_student_id: '', notes: '', avatar: '\u{1F393}', subject_notes: {},
  };
  const setPw = await post(baseUrl, '/api/auth/admin/password', adminHeaders, {
    userId: peerId, newPassword: 'Peer-secure-2026!', profile: peerProfile,
  });
  assert.equal(setPw.status, 200, 'peer password set');
  const created = await post(baseUrl, '/api/sync', adminHeaders, {
    actions: [{ type: 'UPSERT_ACCOUNT', payload: peerProfile }],
  });
  assert.equal(created.status, 200, 'peer account created');
  const peerLogin = await json(await post(baseUrl, '/api/auth/login', {}, {
    identifier: peerEmail, password: 'Peer-secure-2026!',
  }));
  assert.ok(peerLogin.token, 'peer login');
  const peerHeaders = { Authorization: `Bearer ${peerLogin.token}` };

  // Direct room (admin ↔ peer) plus a group room for rejection checks.
  const roomId = `call-room-${suffix}`;
  const groupId = `call-group-${suffix}`;
  const roomSetup = await post(baseUrl, '/api/sync', adminHeaders, {
    actions: [
      { type: 'UPSERT_ROOM', payload: { id: roomId, room_type: 'direct', participant_ids: [adminId, peerId], name: '', subject: '', created_at: new Date().toISOString(), updated_at: new Date().toISOString() } },
      { type: 'UPSERT_ROOM', payload: { id: groupId, room_type: 'group', subject: 'Mathematics', participant_ids: [peerId], name: 'Math Class', created_at: new Date().toISOString(), updated_at: new Date().toISOString() } },
    ],
  });
  assert.equal(roomSetup.status, 200, 'rooms created');
  assert.ok((await json(roomSetup)).rooms.some((room) => room.id === roomId));

  const baseSignal = { call_id: `call-${suffix}-aaaaaaaa`, room_id: roomId, to_user: adminId, kind: 'offer', payload: '{}' };

  // Authentication required.
  const unauth = await post(baseUrl, '/api/calls/signals', {}, baseSignal);
  assert.equal(unauth.status, 401, 'unauthenticated rejected');

  // Direct rooms only.
  const groupCall = await post(baseUrl, '/api/calls/signals', peerHeaders, { ...baseSignal, room_id: groupId });
  assert.equal(groupCall.status, 403, 'group room rejected');

  // Kind whitelist + payload cap + recipient rules.
  const badKind = await post(baseUrl, '/api/calls/signals', peerHeaders, { ...baseSignal, kind: 'explode' });
  assert.equal(badKind.status, 400, 'bad kind rejected');
  const huge = await post(baseUrl, '/api/calls/signals', peerHeaders, { ...baseSignal, payload: 'x'.repeat(65 * 1024) });
  assert.equal(huge.status, 413, 'oversized payload rejected');
  const selfSend = await post(baseUrl, '/api/calls/signals', peerHeaders, { ...baseSignal, to_user: peerId });
  assert.equal(selfSend.status, 400, 'self-recipient rejected');
  const outsider = await post(baseUrl, '/api/calls/signals', peerHeaders, { ...baseSignal, to_user: 'stranger-not-in-room' });
  assert.equal(outsider.status, 403, 'non-participant rejected');
  const badCallId = await post(baseUrl, '/api/calls/signals', peerHeaders, { ...baseSignal, call_id: 'no spaces allowed' });
  assert.equal(badCallId.status, 400, 'malformed call id rejected');

  // Valid offer: peer → admin.
  const offerPayload = JSON.stringify({ sdp: 'v=0 fake-offer', type: 'offer', from_name: 'Call Peer' });
  const offer = await post(baseUrl, '/api/calls/signals', peerHeaders, { ...baseSignal, payload: offerPayload });
  assert.equal(offer.status, 201, 'offer accepted');
  const offerId = (await json(offer)).id;
  assert.ok(offerId);

  // Recipient scoping: admin's snapshot carries the offer, peer's does not.
  const adminSync = await json(await fetch(`${baseUrl}/api/sync`, { headers: adminHeaders }));
  const adminSignals = adminSync.callSignals || [];
  assert.ok(adminSignals.some((signal) => signal.id === offerId && signal.to_user === adminId), 'admin sees offer in sync');
  const peerSync = await json(await fetch(`${baseUrl}/api/sync`, { headers: peerHeaders }));
  assert.equal((peerSync.callSignals || []).length, 0, 'peer does not see signals addressed to admin');

  // Fast peek: admin receives addressed signals; peer's peek stays empty.
  const adminPeek = await json(await fetch(`${baseUrl}/api/calls/peek`, { headers: adminHeaders }));
  assert.ok(adminPeek.signals.some((signal) => signal.id === offerId), 'admin peek returns offer');
  const peerPeek = await json(await fetch(`${baseUrl}/api/calls/peek`, { headers: peerHeaders }));
  assert.equal(peerPeek.signals.length, 0, 'peer peek empty for admin-addressed signals');

  // Decline flows back: admin → peer.
  const decline = await post(baseUrl, '/api/calls/signals', adminHeaders, {
    ...baseSignal, from_user: undefined, to_user: peerId, kind: 'decline', payload: '',
  });
  assert.equal(decline.status, 201, 'decline accepted');
  const declineId = (await json(decline)).id;
  const peerPeek2 = await json(await fetch(`${baseUrl}/api/calls/peek`, { headers: peerHeaders }));
  assert.ok(peerPeek2.signals.some((signal) => signal.id === declineId && signal.kind === 'decline'), 'peer peek sees decline');

  // `after` cursor: strictly-after queries return nothing.
  const afterAll = await json(await fetch(`${baseUrl}/api/calls/peek?after=${encodeURIComponent(new Date(Date.now() + 60000).toISOString())}`, { headers: peerHeaders }));
  assert.equal(afterAll.signals.length, 0, 'future cursor returns nothing');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.js';
import {
  getSyncSnapshot, getFilteredSync, invalidateSyncSnapshot
} from '../src/syncCache.js';
import { checkSyncRate, resetSyncRate } from '../src/rateLimit.js';

test('snapshot cache is single-flight, TTL-bounded and invalidatable', async () => {
  delete process.env.ITUTOR_SYNC_CACHE_TTL_MS;
  invalidateSyncSnapshot();
  let loads = 0;
  const loader = async () => {
    loads += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { v: loads };
  };

  const [a, b, c] = await Promise.all([
    getSyncSnapshot(loader), getSyncSnapshot(loader), getSyncSnapshot(loader)
  ]);
  assert.equal(loads, 1, 'concurrent pollers share one load');
  assert.equal(a.v, 1);
  assert.equal(b.v, 1);
  assert.equal(c.v, 1);

  const d = await getSyncSnapshot(loader);
  assert.equal(loads, 1, 'a second poll inside the TTL reuses the snapshot');
  assert.equal(d.v, 1);

  invalidateSyncSnapshot();
  await getSyncSnapshot(loader);
  assert.equal(loads, 2, 'a write invalidation forces a fresh load');
});

test('cache can be disabled for A/B measurement', async () => {
  process.env.ITUTOR_SYNC_CACHE_TTL_MS = '0';
  invalidateSyncSnapshot();
  let loads = 0;
  const loader = async () => ({ v: ++loads });
  await getSyncSnapshot(loader);
  await getSyncSnapshot(loader);
  assert.equal(loads, 2, 'TTL 0 loads every request');
  delete process.env.ITUTOR_SYNC_CACHE_TTL_MS;
  invalidateSyncSnapshot();
});

test('ETag ignores presence and sync-time drift but tracks real changes', () => {
  const makeSnapshot = (lastSeen, syncedAt, messageCount) => ({
    backend: 'local',
    syncedAt,
    profiles: [{ id: 'a', name: 'A', role: 'student', last_seen_at: lastSeen }],
    directoryProfiles: [{ id: 'b', name: 'B', role: 'teacher', status: 'active', last_seen_at: lastSeen }],
    rooms: [{ id: 'r', room_type: 'direct', participant_ids: ['a'] }],
    messages: Array.from({ length: messageCount }, (_, i) => ({ id: `m${i}`, room_id: 'r' })),
    timetables: [], assignments: [], submissions: [], attendance: [], notes: [],
    quizzes: [], flashcards: [], broadcasts: [], enquiries: [], tuitionInfo: {}
  });
  const identity = (snapshot) => snapshot;
  invalidateSyncSnapshot();

  const first = getFilteredSync(makeSnapshot('2026-01-01T00:00:00Z', 't1', 1), null, identity);
  const presenceDrift = getFilteredSync(makeSnapshot('2026-01-02T00:00:00Z', 't2', 1), null, identity);
  assert.equal(first.etag, presenceDrift.etag, 'presence-only drift must not break 304s');

  const realChange = getFilteredSync(makeSnapshot('2026-01-02T00:00:00Z', 't2', 2), null, identity);
  assert.notEqual(first.etag, realChange.etag, 'new messages must produce a new ETag');
});

test('rate limiter allows normal polling and blocks a runaway key', () => {
  resetSyncRate();
  delete process.env.ITUTOR_SYNC_RATE_LIMIT;
  process.env.ITUTOR_SYNC_RATE_BURST = '3';
  process.env.ITUTOR_SYNC_RATE_REFILL = '0';
  try {
    const now = Date.now();
    assert.equal(checkSyncRate('k', now).allowed, true);
    assert.equal(checkSyncRate('k', now).allowed, true);
    assert.equal(checkSyncRate('k', now).allowed, true);
    assert.equal(checkSyncRate('k', now).allowed, false, 'burst exhausted');
    assert.equal(checkSyncRate('other-key', now).allowed, true, 'buckets are per key');
    // A generous bucket never trips legitimate usage.
    delete process.env.ITUTOR_SYNC_RATE_BURST;
    process.env.ITUTOR_SYNC_RATE_LIMIT = '0';
    assert.equal(checkSyncRate('k', now).allowed, true, 'kill switch');
  } finally {
    delete process.env.ITUTOR_SYNC_RATE_BURST;
    delete process.env.ITUTOR_SYNC_RATE_REFILL;
    delete process.env.ITUTOR_SYNC_RATE_LIMIT;
    resetSyncRate();
  }
});

test('sync endpoint: stable ETag, 304 polling, write visibility, heartbeat, 429', async (t) => {
  const previousPassword = process.env.ITUTOR_LOCAL_ADMIN_PASSWORD;
  process.env.ITUTOR_LOCAL_ADMIN_PASSWORD = 'Local-test-admin-2026!';
  // Isolated local database so this test's write never touches the shared file.
  const previousDbPath = process.env.ITUTOR_LOCAL_DB_PATH;
  const tempDb = join(tmpdir(), `itutor-sync-scale-${process.pid}-${Date.now()}.json`);
  process.env.ITUTOR_LOCAL_DB_PATH = tempDb;
  invalidateSyncSnapshot();
  resetSyncRate();
  t.after(() => {
    if (previousPassword === undefined) delete process.env.ITUTOR_LOCAL_ADMIN_PASSWORD;
    else process.env.ITUTOR_LOCAL_ADMIN_PASSWORD = previousPassword;
    if (previousDbPath === undefined) delete process.env.ITUTOR_LOCAL_DB_PATH;
    else process.env.ITUTOR_LOCAL_DB_PATH = previousDbPath;
    try { unlinkSync(tempDb); } catch {}
    delete process.env.ITUTOR_SYNC_RATE_BURST;
    delete process.env.ITUTOR_SYNC_RATE_REFILL;
    invalidateSyncSnapshot();
    resetSyncRate();
  });

  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'admin-itutor', password: 'Local-test-admin-2026!' })
  });
  assert.equal(login.status, 200);
  const { token } = await login.json();
  const auth = { Authorization: `Bearer ${token}` };

  const first = await fetch(`${baseUrl}/api/sync`, { headers: auth });
  assert.equal(first.status, 200);
  const etag = first.headers.get('etag');
  assert.ok(etag, 'sync responses carry an ETag');

  const repeat = await fetch(`${baseUrl}/api/sync`, { headers: { ...auth, 'If-None-Match': etag } });
  assert.equal(repeat.status, 304, 'unchanged snapshots answer 304');

  const write = await fetch(`${baseUrl}/api/sync`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ actions: [{ type: 'UPDATE_TUITION_INFO', payload: { registration_fee: 'P999' } }] })
  });
  assert.equal(write.status, 200);
  const written = await write.json();
  assert.equal(written.tuitionInfo.registration_fee, 'P999');

  const afterWrite = await fetch(`${baseUrl}/api/sync`, { headers: { ...auth, 'If-None-Match': etag } });
  assert.equal(afterWrite.status, 200, 'a write invalidates the cached ETag');
  const fresh = await afterWrite.json();
  assert.equal(fresh.tuitionInfo.registration_fee, 'P999', 'read-after-write sees the change immediately');
  const freshEtag = afterWrite.headers.get('etag');
  assert.notEqual(freshEtag, etag);

  const heartbeat = await fetch(`${baseUrl}/api/sync?heartbeat=1`, {
    headers: { ...auth, 'If-None-Match': freshEtag }
  });
  assert.equal(heartbeat.status, 200, 'heartbeats stay unconditional so presence refreshes');

  // Runaway key protection: tiny bucket, zero refill.
  process.env.ITUTOR_SYNC_RATE_BURST = '3';
  process.env.ITUTOR_SYNC_RATE_REFILL = '0';
  resetSyncRate();
  const statuses = [];
  for (let i = 0; i < 6; i += 1) {
    const res = await fetch(`${baseUrl}/api/sync`, { headers: auth });
    statuses.push(res.status);
    if (res.status === 429) assert.equal(res.headers.get('retry-after'), '1');
  }
  assert.equal(statuses[0], 200, 'first requests pass');
  assert.ok(statuses.includes(429), `burst beyond the bucket is throttled: ${statuses}`);
  assert.ok(statuses.filter((s) => s === 200).length >= 3, `bucket capacity respected: ${statuses}`);
});

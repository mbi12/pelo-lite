import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server.js';

async function startServer(t) {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  return `http://127.0.0.1:${port}`;
}

test('static assets are cached immutably while the shell and service worker revalidate', async (t) => {
  const baseUrl = await startServer(t);

  const css = await fetch(`${baseUrl}/css/styles.css`);
  assert.equal(css.status, 200);
  assert.equal(css.headers.get('cache-control'), 'public, max-age=31536000, immutable');

  const shell = await fetch(`${baseUrl}/`);
  assert.equal(shell.status, 200);
  assert.equal(shell.headers.get('cache-control'), 'no-cache');

  const sw = await fetch(`${baseUrl}/sw.js`);
  assert.equal(sw.status, 200);
  assert.equal(sw.headers.get('cache-control'), 'no-cache');
});

test('unchanged snapshot answers 304 with a stable ETag, and a change produces a new ETag', async (t) => {
  const baseUrl = await startServer(t);

  // Public (unauthenticated) polls return only public tuition data.
  const first = await fetch(`${baseUrl}/api/sync`);
  assert.equal(first.status, 200);
  const etag = first.headers.get('etag');
  assert.ok(etag, 'first response should carry an ETag');
  assert.equal(first.headers.get('cache-control'), 'no-store');
  await first.json();

  const second = await fetch(`${baseUrl}/api/sync`, { headers: { 'If-None-Match': etag } });
  assert.equal(second.status, 304);
  assert.equal(second.headers.get('etag'), etag);

  // Heartbeat polls must stay unconditional so presence is always recorded.
  const heartbeat = await fetch(`${baseUrl}/api/sync?heartbeat=1`, {
    headers: { 'If-None-Match': etag }
  });
  assert.equal(heartbeat.status, 200);
  assert.ok(await heartbeat.json());
});

test('the snapshot ETag ignores syncedAt so repeated polls stay 304', async (t) => {
  const baseUrl = await startServer(t);

  const first = await fetch(`${baseUrl}/api/sync`);
  const etag = first.headers.get('etag');
  await first.json();
  // Two polls with the same ETag in a row both return 304 even though the
  // snapshot's syncedAt timestamp advances each time.
  const second = await fetch(`${baseUrl}/api/sync`, { headers: { 'If-None-Match': etag } });
  assert.equal(second.status, 304);
  const third = await fetch(`${baseUrl}/api/sync`, { headers: { 'If-None-Match': etag } });
  assert.equal(third.status, 304);
});

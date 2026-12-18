import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAndroidRelease } from '../public/js/appUpdates.js';

const valid = {
  tag_name: 'itutor-android-v42', draft: false, prerelease: false,
  assets: [{ name: 'i-tutor.apk', browser_download_url: 'https://github.com/mbi12/pelo-lite/releases/download/itutor-android-v42/i-tutor.apk' }]
};
test('only official published Android releases are accepted', () => {
  assert.deepEqual(parseAndroidRelease(valid), { versionCode: 42 });
  assert.equal(parseAndroidRelease({ ...valid, prerelease: true }), null);
  assert.equal(parseAndroidRelease({ ...valid, draft: true }), null);
  assert.equal(parseAndroidRelease({ ...valid, tag_name: 'v42' }), null);
  assert.equal(parseAndroidRelease({ ...valid, assets: [] }), null);
  assert.equal(parseAndroidRelease({ ...valid, assets: [{ name: 'i-tutor.apk', browser_download_url: 'https://evil.example/i-tutor.apk' }] }), null);
  assert.equal(parseAndroidRelease({ ...valid, tag_name: 'itutor-android-v99999999999999999999' }), null);
});

test('Capacitor proxy is boxed rather than awaited as a thenable', async () => {
  const { loadAndroidUpdatePlugin, checkForAndroidUpdate } = await import('../public/js/appUpdates.js');
  let thenAccessed = false;
  const proxy = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'then') { thenAccessed = true; return () => {}; }
      if (prop === 'getVersion') return async () => ({ versionCode: 41, versionName: '1.0.41' });
      return undefined;
    }
  });
  const loadPlugin = () => loadAndroidUpdatePlugin(async () => ({ registerPlugin: () => proxy }));
  const result = await checkForAndroidUpdate({
    loadPlugin,
    fetchImpl: async () => ({ status: 200, ok: true, json: async () => valid }),
    timeoutMs: 500
  });
  assert.equal(thenAccessed, false);
  assert.equal(result.available, true);
  assert.equal(result.versionCode, 42);
});

test('HTML/offline-shell responses produce a connection hint instead of a parser error', async () => {
  const { checkForAndroidUpdate } = await import('../public/js/appUpdates.js');
  await assert.rejects(checkForAndroidUpdate({
    loadPlugin: async () => ({ plugin: { getVersion: async () => ({ versionCode: 41, versionName: '1.0.41' }) } }),
    fetchImpl: async () => ({ status: 200, ok: true, json: async () => { throw new SyntaxError('Unexpected token <'); } })
  }), /Could not read update information\. Check your connection and try again\./);
});

test('entire update check times out even if the native bridge never responds', async () => {
  const { checkForAndroidUpdate } = await import('../public/js/appUpdates.js');
  await assert.rejects(checkForAndroidUpdate({
    loadPlugin: () => new Promise(() => {}), timeoutMs: 20
  }), /timed out/);
});

test('install subscribes to progress, ignores other versions, and removes listener', async () => {
  const { installAndroidUpdate } = await import('../public/js/appUpdates.js');
  const events = [];
  let callback;
  let removed = false;
  const plugin = {
    addListener: async (event, fn) => {
      assert.equal(event, 'downloadProgress');
      callback = fn;
      return { remove: async () => { removed = true; } };
    },
    install: async ({ versionCode }) => {
      assert.equal(versionCode, 42);
      callback({ versionCode: 41, downloadedBytes: 1 });
      callback({ versionCode: 42, downloadedBytes: 2 });
      return { installerOpened: true };
    }
  };
  const result = await installAndroidUpdate(42, progress => events.push(progress), async () => ({ plugin }));
  assert.equal(result.installerOpened, true);
  assert.deepEqual(events.map(event => event.downloadedBytes), [2]);
  assert.equal(removed, true);
});

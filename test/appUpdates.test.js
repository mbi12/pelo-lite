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

test('entire update check times out even if the native bridge never responds', async () => {
  const { checkForAndroidUpdate } = await import('../public/js/appUpdates.js');
  await assert.rejects(checkForAndroidUpdate({
    loadPlugin: () => new Promise(() => {}), timeoutMs: 20
  }), /timed out/);
});

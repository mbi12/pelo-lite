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

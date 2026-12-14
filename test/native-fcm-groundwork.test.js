import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('native push groundwork stays off until configured and opted in', () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  const push = read('android/app/src/main/java/app/itutor/academy/NativePushPlugin.java');
  const receiver = read('android/app/src/main/java/app/itutor/academy/ItutorMessagingService.java');
  const notifications = read('public/js/notifications.js');
  const workflow = read('.github/workflows/android-apk.yml');
  assert.match(manifest, /firebase_messaging_auto_init_enabled" android:value="false"/);
  assert.match(manifest, /android:name="\.ItutorMessagingService"\s+android:exported="false"/);
  assert.match(push, /FirebaseApp\.getApps\(getContext\(\)\)\.isEmpty\(\)/);
  assert.match(receiver, /getBoolean\(NativePushPlugin\.ENABLED, false\)/);
  assert.match(notifications, /if \(isNativeApp\(\)\) throw new Error\('Android push needs Firebase configuration/);
  assert.match(workflow, /FIREBASE_ANDROID_CONFIG/);
  assert.match(workflow, /Expected Android client configuration, not a service-account key/);
});

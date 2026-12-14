import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('native push requires configuration and user opt-in', () => {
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
  assert.match(notifications, /if \(isNativeApp\(\)\) return queueNativeOperation/);
  assert.match(workflow, /FIREBASE_ANDROID_CONFIG/);
  assert.match(workflow, /Expected Android client configuration, not a service-account key/);
});

test('notification reply is explicit, queued and tied to the signed-in session', () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  const service = read('android/app/src/main/java/app/itutor/academy/ItutorMessagingService.java');
  const receiver = read('android/app/src/main/java/app/itutor/academy/NotificationReplyReceiver.java');
  const worker = read('android/app/src/main/java/app/itutor/academy/NotificationReplyWorker.java');
  const plugin = read('android/app/src/main/java/app/itutor/academy/NativePushPlugin.java');
  assert.match(manifest, /android:name="\.NotificationReplyReceiver" android:exported="false"/);
  assert.match(service, /recipient\.equals\(prefs\.getString\(NativePushPlugin\.USER/);
  assert.match(service, /addRemoteInput\(input\)/);
  assert.match(receiver, /setRequiredNetworkType\(NetworkType\.CONNECTED\)/);
  assert.match(worker, /binding\.equals\(prefs\.getString\(NativePushPlugin\.BINDING/);
  assert.match(worker, /setInstanceFollowRedirects\(false\)/);
  assert.match(plugin, /cancelAllWorkByTag\("itutor-reply"\)/);
});

test('Android notifications use the i-tutor status icon and branded artwork', () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const icon = read('android/app/src/main/res/drawable/ic_notification.xml');
  assert.match(icon, /<vector/);
  for (const name of ['ItutorMessagingService', 'NotificationReplyReceiver', 'NotificationReplyWorker']) {
    const code = read(`android/app/src/main/java/app/itutor/academy/${name}.java`);
    assert.match(code, /setSmallIcon\(R\.drawable\.ic_notification\)/);
    assert.match(code, /setLargeIcon\(BitmapFactory\.decodeResource/);
    assert.doesNotMatch(code, /android\.R\.drawable\.ic_dialog_email/);
  }
});

test('delivery is acknowledged on the device and tied to the current account session', () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const receiver = read('android/app/src/main/java/app/itutor/academy/ItutorMessagingService.java');
  const worker = read('android/app/src/main/java/app/itutor/academy/MessageDeliveryWorker.java');
  const plugin = read('android/app/src/main/java/app/itutor/academy/NativePushPlugin.java');
  assert.match(receiver, /OneTimeWorkRequest\.Builder\(MessageDeliveryWorker\.class\)/);
  assert.match(worker, /binding\.equals\(prefs\.getString\(NativePushPlugin\.BINDING/);
  assert.match(worker, /api\/message-deliveries/);
  assert.match(worker, /setInstanceFollowRedirects\(false\)/);
  assert.match(plugin, /cancelAllWorkByTag\("itutor-delivery"\)/);
});

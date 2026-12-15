import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAndroidUpdateController } from '../public/js/appUpdateController.js';

test('update result and install action survive account page redraws', async () => {
  let resolveCheck;
  let calls = 0;
  const notifications = [];
  const updater = createAndroidUpdateController({
    check: () => { calls++; return new Promise(resolve => { resolveCheck = resolve; }); },
    install: async version => { assert.equal(version, 30); return { permissionRequired: true }; },
    onChange: state => notifications.push({ ...state })
  });
  const pending = updater.checkNow();
  await updater.checkNow(); // double taps do not launch another check
  assert.equal(calls, 1);
  assert.equal(updater.state.checking, true);
  // Simulate a new page binding to the controller while the old one is gone.
  const recreatedPage = () => ({ ...updater.state });
  assert.match(recreatedPage().status, /Checking/);
  resolveCheck({ available: true, versionCode: 30, versionName: '1.0.29' });
  await pending;
  assert.equal(recreatedPage().availableVersion, 30);
  assert.equal(recreatedPage().checking, false);
  await updater.installNow();
  assert.match(recreatedPage().status, /return here/);
  assert.equal(recreatedPage().availableVersion, 30);
  assert.ok(notifications.length >= 4);
});

test('errors and up-to-date results clear any previous update', async () => {
  let call = 0;
  const updater = createAndroidUpdateController({
    check: async () => {
      if (++call === 1) return { available: true, versionCode: 50 };
      if (call === 2) throw new Error('Network unavailable');
      return { available: false, versionName: '1.0.50' };
    },
    install: async () => { throw new Error('must not install'); }
  });
  await updater.checkNow();
  assert.equal(updater.state.availableVersion, 50);
  await updater.checkNow();
  assert.equal(updater.state.availableVersion, null);
  assert.equal(updater.state.status, 'Network unavailable');
  await updater.checkNow();
  assert.match(updater.state.status, /1\.0\.50/);
  await updater.installNow();
});

test('shows download progress and verification until the installer opens', async () => {
  let sendProgress, finish;
  const updater = createAndroidUpdateController({
    check: async () => ({ available: true, versionCode: 60 }),
    install: (_version, progress) => {
      sendProgress = progress;
      return new Promise(resolve => { finish = resolve; });
    }
  });
  await updater.checkNow();
  const pending = updater.installNow();
  sendProgress({ phase: 'downloading', downloadedBytes: 524288, totalBytes: 1048576 });
  assert.equal(updater.state.progressVisible, true);
  assert.equal(updater.state.progressPercent, 50);
  assert.match(updater.state.status, /50%/);
  sendProgress({ phase: 'downloading', downloadedBytes: 1048576, totalBytes: -1 });
  assert.equal(updater.state.progressPercent, null);
  assert.match(updater.state.status, /1\.0 MB downloaded/);
  sendProgress({ phase: 'verifying', downloadedBytes: 1048576, totalBytes: 1048576 });
  assert.equal(updater.state.progressPercent, 100);
  assert.match(updater.state.status, /Checking the update/);
  finish({ installerOpened: true });
  await pending;
  assert.equal(updater.state.progressVisible, false);
  assert.match(updater.state.status, /Confirm the update/);
});

test('download error hides progress and permits retry', async () => {
  const updater = createAndroidUpdateController({
    check: async () => ({ available: true, versionCode: 61 }),
    install: async (_version, progress) => {
      progress({ phase: 'downloading', downloadedBytes: 10, totalBytes: 100 });
      throw new Error('Download failed');
    }
  });
  await updater.checkNow();
  await updater.installNow();
  assert.equal(updater.state.progressVisible, false);
  assert.equal(updater.state.installing, false);
  assert.equal(updater.state.availableVersion, 61);
  assert.equal(updater.state.status, 'Download failed');
});

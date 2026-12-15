import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('account settings are compact without removing account controls', () => {
  const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  const start = app.indexOf('function buildMyAccountStage(user)');
  const end = app.indexOf('5. OVERVIEW HUB', start);
  const account = app.slice(start, end);
  for (const panel of ['profile', 'notifications', 'security']) {
    assert.match(account, new RegExp(`<details[^>]+data-account-panel="${panel}"`));
  }
  for (const id of ['my-profile-form', 'change-password-form', 'test-notification-sound', 'btn-signout-main']) {
    assert.ok(account.includes(`id="${id}"`), `${id} must still exist`);
  }
  assert.match(account, /renderAndroidUpdates\(\)/);
  assert.match(account, /user\.must_change_password/);
  assert.match(app, /ui\.accountPanels\[panel\.dataset\.accountPanel\] = panel\.open/);
  const css = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
  assert.match(css, /#install-app-update\[hidden\]\s*\{\s*display:\s*none/);
});

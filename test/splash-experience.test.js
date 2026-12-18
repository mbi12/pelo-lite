import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
const shell = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const serviceWorker = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const splash = app.slice(app.indexOf('function runAnimatedSplash'), app.indexOf('function renderAuthPortal'));

test('brand intro is brief, immediately dismissible, and does not fake loading progress', () => {
  const duration = Number(app.match(/const SPLASH_DURATION_MS = (\d+);/)?.[1]);
  assert.ok(duration > 0 && duration <= 1800, `expected a brief intro, got ${duration}ms`);
  assert.match(splash, /prefersReducedMotion \? 120 : SPLASH_DURATION_MS/);
  assert.match(splash, /skipEl\?\.addEventListener\('click', finishSplash, \{ once: true \}\)/);
  assert.match(splash, /class="splash-status" role="status" aria-live="polite"/);
  assert.doesNotMatch(splash, /LOADING_CAPTIONS|loader-percent|loader-bar|aria-valuemax=/);
  assert.match(css, /\.splash-skip-btn\s*\{[^}]*opacity:\s*1;/s);
  assert.match(css, /\.splash-screen\s*\{[^}]*transition: opacity 0\.28s ease, transform 0\.28s ease;/s);
});

test('late startup sync refreshes the presented workspace only when editing is safe', () => {
  assert.match(app, /if \(!hasPresentedApp \|\| previousSignature === getVaultSyncSignature\(vaultState\) \|\| ui\.showAuthPortal\) return;/);
  assert.match(app, /if \(isEditingField \|\| hasDirtyVisibleForm \|\| activeFloatingPopover \|\| ui\.editingMessageId\) return;/);
  assert.match(app, /renderApp\(\{ preserveScroll: true \}\);/);
});

test('service worker leaves cross-origin requests to the network instead of the offline shell', () => {
  assert.match(serviceWorker, /const url = new URL\(request\.url\);[\s\S]*if \(request\.method !== 'GET' \|\| url\.origin !== self\.location\.origin \|\| url\.pathname\.startsWith\('\/api\/'\)\) return;/);
});

test('web shell and service worker request the refreshed app assets', () => {
  assert.match(shell, /styles\.css\?v=100/);
  assert.match(shell, /app\.js\?v=93/);
  assert.match(app, /register\('\/sw\.js\?v=46'/);
  assert.match(serviceWorker, /itutor-standalone-v106/);
  assert.match(serviceWorker, /styles\.css\?v=100/);
  assert.match(serviceWorker, /app\.js\?v=93/);
  assert.match(serviceWorker, /\/js\/chatMenu\.js/);
});

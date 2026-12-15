import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('authentication UI imports the vault writer used after sign-in and password changes', () => {
  const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  const offlineStoreImport = app.match(/import\s*\{([\s\S]*?)\}\s*from '\.\/offlineStore\.js';/);
  assert.ok(offlineStoreImport, 'offlineStore import should exist');
  assert.match(offlineStoreImport[1], /\bsaveVault\b/);
  assert.match(app, /saveVault\(vaultState\)/);
});

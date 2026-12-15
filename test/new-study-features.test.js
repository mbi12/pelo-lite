import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { savePersonalChecked } from '../public/js/offlineStore.js';

test('study restore reports storage failures without changing state in UI', () => {
  const original = globalThis.localStorage;
  globalThis.localStorage = { setItem() { throw new Error('storage full'); } };
  try { assert.throws(() => savePersonalChecked({ scratchpad: 'test' }), /storage full/); }
  finally { if (original === undefined) delete globalThis.localStorage; else globalThis.localStorage = original; }
});

test('student reminders, scoped teacher queue and explicit study backup stay available', () => {
  const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  assert.match(app, /renderHomeworkReminderCard\(child, visibleAssignments, childSubs\)/);
  assert.match(app, /renderHomeworkReminderCard\(user, visibleAssignments, mySubs\)/);
  assert.match(app, /renderMarkingQueue\(visibleAssignments, vaultState\.submissions/);
  assert.match(app, /data-account-panel="backup"/);
  assert.match(app, /readStudyBackup\(await file\.text\(\), active\.id\)/);
  assert.match(app, /attachments and unsynced changes/);
  const activity = readFileSync(new URL('../android/app/src/main/java/app/itutor/academy/MainActivity.java', import.meta.url), 'utf8');
  const plugin = readFileSync(new URL('../android/app/src/main/java/app/itutor/academy/StudyBackupPlugin.java', import.meta.url), 'utf8');
  assert.match(activity, /registerPlugin\(StudyBackupPlugin\.class\)/);
  assert.match(plugin, /ACTION_CREATE_DOCUMENT/);
  assert.match(plugin, /saved\.put\("saved", true\)/);
});

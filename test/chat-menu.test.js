import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildChatExportText,
  filterClearedChatMessages,
  getChatRoomPreferences,
  safeChatTheme,
  updateChatRoomPreferences
} from '../public/js/chatMenu.js';

const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
const auth = readFileSync(new URL('../src/authorization.js', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../supabase/migrations/20261217_group_chat_preferences.sql', import.meta.url), 'utf8');

test('chat preferences are isolated by account and room, with safe theme values', () => {
  const personal = {};
  updateChatRoomPreferences(personal, 'student-1', 'room-a', { saved: true, theme: 'ocean' });
  updateChatRoomPreferences(personal, 'student-1', 'room-b', { shortcut: true });
  updateChatRoomPreferences(personal, 'student-2', 'room-a', { theme: '__proto__' });

  assert.equal(getChatRoomPreferences(personal, 'student-1', 'room-a').saved, true);
  assert.equal(getChatRoomPreferences(personal, 'student-1', 'room-a').theme, 'ocean');
  assert.equal(getChatRoomPreferences(personal, 'student-1', 'room-b').shortcut, true);
  assert.equal(getChatRoomPreferences(personal, 'student-2', 'room-a').saved, false);
  assert.equal(getChatRoomPreferences(personal, 'student-2', 'room-a').theme, 'classic');
  assert.equal(safeChatTheme('missing'), 'classic');
});

test('clearing a chat hides old and delayed messages without deleting future messages', () => {
  const messages = [
    { id: 'old', created_at: '2026-12-17T12:00:00.000Z' },
    { id: 'delayed', created_at: '2026-12-17T12:03:00.000Z' },
    { id: 'new', created_at: '2026-12-17T12:06:00.000Z' },
    { id: 'id-only' }
  ];
  const visible = filterClearedChatMessages(messages, {
    clearedAt: '2026-12-17T12:05:00.000Z',
    clearedMessageIds: ['id-only']
  });
  assert.deepEqual(visible.map((message) => message.id), ['new']);
});

test('chat export contains message times and attachment names but never changes source messages', () => {
  const source = [{
    id: 'm1', sender_name: 'Thabo', created_at: '2026-12-17T12:00:00.000Z',
    body: 'Please review this.', attachments: [{ name: 'worksheet.pdf' }]
  }];
  const before = structuredClone(source);
  const exported = buildChatExportText('Math Group', source, new Date('2026-12-17T13:00:00.000Z'));
  assert.match(exported, /Conversation: Math Group/);
  assert.match(exported, /Thabo:\nPlease review this\./);
  assert.match(exported, /\[Attachment: worksheet\.pdf\]/);
  assert.deepEqual(source, before);
});

test('Messages thread exposes every requested group-chat menu option and keeps destructive actions scoped', () => {
  const thread = app.slice(app.indexOf('function buildMessagesStage'), app.indexOf('/* ==========================================================================', app.indexOf('function buildMessagesStage') + 1));
  const menu = app.slice(app.indexOf('function renderChatRoomMenuHTML'), app.indexOf('// Explicit labels keep less common actions'));
  const messageMenu = `${thread}\n${menu}`;
  for (const label of ['Add to list', 'Group info', 'Group media', 'Search', 'Mute notifications', 'Chat theme', 'More', 'Clear chat', 'Export chat', 'Add shortcut', 'Report', 'Leave group']) {
    assert.ok(messageMenu.includes(label), `missing menu label: ${label}`);
  }
  assert.match(messageMenu, /data-chat-action="clear"/);
  assert.match(messageMenu, /data-chat-action="leave"/);
  assert.doesNotMatch(thread, /data-chat-action="clear"[^>]*DELETE_MESSAGE/);
  assert.match(auth, /type === 'LEAVE_ROOM'[\s\S]*room\.room_type !== 'group'/);
  assert.match(auth, /MUTE_ROOM/);
  assert.match(migration, /add column if not exists created_by_id text/i);
  assert.match(migration, /add column if not exists left_user_ids jsonb/i);
  assert.match(migration, /add column if not exists muted_user_ids jsonb/i);
  assert.match(css, /chat-stage-pane\[data-chat-theme=/);
});

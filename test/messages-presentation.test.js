import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
const emblem = readFileSync(new URL('../public/js/emblem.js', import.meta.url), 'utf8');
const messageStageStart = app.indexOf('function buildMessagesStage');
const messageStageEnd = app.indexOf('/* ==========================================================================', messageStageStart);
const messages = app.slice(messageStageStart, messageStageEnd);

test('Messages opens on a searchable directory and no longer renders the compose or conversations panels', () => {
  assert.match(messages, /class="people-directory-page"/);
  assert.match(messages, /<h1 tabindex="-1">People<\/h1>/);
  assert.match(messages, /id="people-directory-search"/);
  assert.match(messages, /class="direct-recipient-list people-directory-list"/);
  assert.match(messages, /data-directory-person data-chat-person=/);
  assert.match(messages, /if \(!ui\.mobileChatThreadOpen \|\| !activeRoom\)[\s\S]*people-directory-page/);
  assert.doesNotMatch(messages, /Conversations ·|Search conversations|room-filter-chips|data-room-filter=/);
  assert.doesNotMatch(messages, /placeholder="Topic \(optional\)|First message \(optional|>Open Chat</);
  assert.doesNotMatch(app, /renderMessagesComposeButton|class="messages-compose-btn|id="toggle-group-creator"/);
  assert.doesNotMatch(css, /\.messages-compose-btn/);
  assert.match(messages, /function renderMessagesNewChatButton\(user\)/);
  assert.match(messages, /class="messages-new-chat-btn" id="messages-new-chat-button"/);
  assert.match(app, /document\.getElementById\('messages-new-chat-button'\)\?\.addEventListener\('click'/);
  assert.match(css, /\.main-stage\.is-messages-view \.messages-new-chat-btn/);
  assert.match(emblem, /newChat:\s*`[\s\S]*messages-new-chat-icon/);
});

test('the directory lists every active non-visitor role and starts or reopens a direct chat on tap', () => {
  assert.match(messages, /Array\.isArray\(vaultState\.directoryProfiles\)/);
  assert.match(messages, /person\.id !== user\.id && person\.role !== 'visitor' && person\.status === 'active'/);
  assert.match(messages, /formatRoleLabel\(person\.role\)/);
  assert.match(app, /function openDirectChatWithPerson\(personId, user\)/);
  assert.match(app, /existingDirect = getVisibleRooms\(user\)\.find/);
  assert.match(app, /await performActionAndSync\('UPSERT_ROOM'/);
  assert.match(app, /participant_ids: Array\.from\(new Set\(\[user\.id, personKey, 'admin-itutor'\]\)\)/);
  assert.match(app, /document\.querySelectorAll\('\[data-chat-person\]'\)/);
  assert.match(app, /people-directory-search'\)\?\.addEventListener\('input'/);
  assert.match(css, /\.direct-recipient-list\s*\{[\s\S]*overflow: auto/);
  assert.match(css, /\.people-directory-page\s*\{[\s\S]*max-width: 880px/);
});

test('mobile threads return to the people directory and preserve message tools', () => {
  assert.match(messages, /aria-label="Back to people"/);
  assert.match(messages, /aria-label="Start audio call"/);
  assert.match(messages, /data-chat-attach aria-label="Attach a photo, PDF, or video"/);
  assert.match(messages, /id="chat-media-input"/);
  assert.match(messages, /data-chat-emoji-toggle[\s\S]*aria-expanded="false"/);
  assert.match(messages, /id="chat-text-input"[\s\S]*enterkeyhint="send"/);
  assert.match(app, /const isMobileChatThreadOpen = isChatLayout && Boolean\(selectedRoom && ui\.mobileChatThreadOpen\)/);
  assert.match(app, /const activeNowRoomId = ui\.view === 'messages' && ui\.mobileChatThreadOpen \? selectedRoom\?\.id/);
  assert.match(app, /people-directory-heading h1/);
});

test('dark chat styling and mobile thread layout stay scoped and usable', () => {
  assert.match(css, /\.main-stage\.is-messages-view\s*\{[\s\S]*--chat-bg:\s*#090A0D/);
  assert.match(css, /\.main-stage\.is-chat-layout #chat-room-list-items \.room-btn\.is-active\s*\{[\s\S]*box-shadow:[^}]*rgba\(255, 197, 26, 0\.12\)/);
  assert.match(css, /\.main-stage\.is-thread-open \.stage-topbar,[\s\S]*\.main-stage\.is-thread-open \.mobile-search-drawer \{ display: none !important; \}/);
  assert.doesNotMatch(css, /\.app-shell:has\(\.main-stage\.is-thread-open\)[^{]*\{[^}]*mobile-tabbar[^}]*display:\s*none/);
  assert.match(css, /\.main-stage\.is-thread-open \.stage-body\s*\{[^}]*padding: 0 0 calc\(4\.8rem \+ env\(safe-area-inset-bottom\)\)/s);
  assert.match(css, /#send-msg-form \.chat-field-shell \.chat-attach-inside \{ position: absolute; \}/);
  assert.match(css, /\.workspace-shell:has\(\.main-stage\.is-messages-view\) > \.context-rail \{ display: none; \}/);
});

test('conversation thread retains the established Android chat presentation', () => {
  assert.match(app, /const timeStr = formatChatTime\(m\.created_at\)/);
  assert.match(app, /const badgeLabel = initials\(meta\?\.title \|\| r\.name/);
  assert.match(css, /\.main-stage\.is-thread-open \.chat-room-header\s*\{[^}]*min-height: calc\(76px \+ env\(safe-area-inset-top\)\)/s);
  assert.match(css, /\.main-stage\.is-thread-open \.chat-room-avatar \.avatar-badge[\s\S]*background: #F7C945/);
  assert.match(css, /\.main-stage\.is-thread-open \.msg-body\s*\{[^}]*font-size: 1rem;[^}]*line-height: 1\.45/s);
  assert.match(css, /\.main-stage\.is-thread-open \.chat-text-field \{ height: 52px; \}/);
  assert.match(css, /\.main-stage\.is-thread-open \.chat-send-btn\s*\{[^}]*width: 50px;[^}]*height: 50px;/s);
});

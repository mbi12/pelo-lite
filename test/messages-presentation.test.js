import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
const emblem = readFileSync(new URL('../public/js/emblem.js', import.meta.url), 'utf8');
const messageStageStart = app.indexOf('function buildMessagesStage');
const composeRendererStart = app.indexOf('function renderMessagesComposeButton');
const messages = app.slice(messageStageStart, composeRendererStart);
const composeRenderer = app.slice(composeRendererStart, app.indexOf('/* ==========================================================================', composeRendererStart + 1));

test('Messages keeps searchable, countable All / Unread / Groups conversation filters', () => {
  assert.match(messages, /placeholder="Search conversations…"[\s\S]*aria-label="Search conversations"/);
  assert.match(messages, /data-room-filter="all" aria-pressed=/);
  assert.match(messages, /data-room-filter="unread" aria-pressed=/);
  assert.match(messages, /data-room-filter="groups" aria-pressed=/);
  assert.match(messages, /class="room-chip-count"/);
  assert.match(app, /aria-pressed="\$\{isSelected \? 'true' : 'false'\}"/);
});

test('New Chat is a custom chat-plus floating action in the lower-right corner', () => {
  const composeStart = composeRenderer.indexOf('class="messages-compose-btn');
  const composeEnd = composeRenderer.indexOf('</button>', composeStart);
  const composeButton = composeRenderer.slice(composeStart, composeEnd);
  assert.ok(composeStart >= 0 && composeEnd > composeStart);
  assert.match(composeButton, /ICONS\.newChat/);
  assert.doesNotMatch(composeButton, /ICONS\.edit/);
  assert.match(composeButton, /aria-expanded="\$\{composeIsOpen \? 'true' : 'false'\}"/);
  assert.match(composeButton, /Start a new chat/);
  assert.match(emblem, /newChat:\s*`[\s\S]*messages-new-chat-icon/);
  assert.match(css, /\.main-stage\.is-messages-view \.messages-compose-btn:not\(:disabled\):not\(\[aria-disabled='true'\]\)\s*\{[^}]*position: fixed;[^}]*right: max\(0\.7rem, env\(safe-area-inset-right\)\)[^}]*z-index: 90;/s);
  assert.doesNotMatch(css, /\.messages-compose-btn\.is-open\s*\{\s*display:\s*none/);
  assert.match(composeButton, /class="messages-compose-label">\$\{composeIsOpen \? 'Close' : 'New chat'\}/);
  assert.match(css, /\.main-stage\.is-messages-view \.messages-compose-btn:not\(:disabled\):not\(\[aria-disabled='true'\]\)\s*\{[^}]*min-width: 112px;[^}]*min-height: 48px;/s);
  assert.match(css, /\.messages-compose-glyph\s*\{[^}]*width: 32px;[^}]*height: 32px;/s);
  assert.match(css, /\.main-stage\.is-messages-view \.messages-compose-btn:not\(:disabled\):not\(\[aria-disabled='true'\]\)\s*\{[^}]*bottom: calc\(5\.25rem \+ env\(safe-area-inset-bottom\)\)/s);
});

test('New Chat remains visible when mobile thread-open hides the Messages heading', () => {
  const stageStart = app.indexOf('<div class="main-stage ');
  const stageEnd = app.indexOf('<!-- ZONE 3: CALM DESKTOP WIDGET RAIL -->', stageStart);
  const mainStage = app.slice(stageStart, stageEnd);
  assert.ok(stageStart >= 0 && stageEnd > stageStart);
  assert.match(css, /\.main-stage\.is-thread-open \.stage-body > \.messages-page-heading\s*\{\s*display:\s*none;\s*\}/);
  assert.match(mainStage, /<\/main>\s*\$\{isMessagesView && user\.role !== 'visitor' \? renderMessagesComposeButton\(user\) : ''\}/);
  assert.doesNotMatch(messages, /class="messages-compose-btn/);
});

test('new direct chats show a searchable list of active people the current role may message', () => {
  assert.match(messages, /People you can message/);
  assert.match(messages, /class="direct-recipient-option" data-direct-recipient/);
  assert.match(messages, /type="radio" name="target_user_id" value=/);
  assert.match(messages, /direct-recipient-meta">\$\{esc\(roleLabel\)\}/);
  assert.match(messages, /direct-recipient-presence \$\{presence\.isOnline \? 'is-online' : ''\}/);
  assert.match(messages, /aria-label="Select \$\{esc\(displayName\)\}, \$\{esc\(roleLabel\)\}, \$\{esc\(presence\.label\)\}"/);
  assert.match(messages, /placeholder="Search people by name, role, or subject…"/);
  assert.doesNotMatch(messages, /<select class="field-input" name="target_user_id"/);
  assert.match(messages, /const activeProfiles = \(vaultState\.profiles \|\| \[\]\)\.filter\(\s*\(p\) => p\.id !== user\.id && p\.role !== 'visitor' && p\.status === 'active'\s*\);/);
  assert.match(messages, /const directRecipients = staffMember\s*\?\s*activeProfiles\s*:\s*activeProfiles\.filter\(\(p\) => p\.role === 'teacher' \|\| p\.role === 'admissions' \|\| p\.role === 'admin'\);/);
  assert.match(app, /document\.getElementById\('direct-recipient-search'\)\?\.addEventListener\('input'/);
  assert.match(css, /\.direct-recipient-list\s*\{[\s\S]*overflow: auto/);
});

test('mobile chat thread has a compact back/header path and preserves message tools', () => {
  assert.match(messages, /aria-label="Back to conversations"/);
  assert.match(messages, /aria-label="Start audio call"/);
  assert.match(messages, /data-chat-attach aria-label="Attach a photo, PDF, or video"/);
  assert.match(messages, /id="chat-media-input"/);
  assert.match(messages, /data-chat-emoji-toggle[\s\S]*aria-expanded="false"/);
  assert.match(messages, /id="chat-text-input"[\s\S]*enterkeyhint="send"/);
  assert.match(app, /const isMobileChatThreadOpen = isChatLayout && visibleRooms\.length > 0 && ui\.mobileChatThreadOpen/);
  assert.match(app, /if \(ui\.mobileChatThreadOpen && ui\.view === 'messages'\)[\s\S]*messages-page-heading h1/);
  assert.doesNotMatch(messages, /rooms\.length <= 1 \? 'is-mobile-thread-open'/);
});

test('dark and gold styling stays scoped to Messages and uses an immersive mobile thread', () => {
  assert.match(css, /\.main-stage\.is-messages-view\s*\{[\s\S]*--chat-bg:\s*#090A0D/);
  assert.match(css, /\.main-stage\.is-chat-layout #chat-room-list-items \.room-btn\.is-active\s*\{[\s\S]*box-shadow:[^}]*rgba\(255, 197, 26, 0\.12\)/);
  assert.match(css, /\.main-stage\.is-thread-open \.stage-topbar,[\s\S]*\.main-stage\.is-thread-open \.mobile-search-drawer \{ display: none !important; \}/);
  assert.doesNotMatch(css, /\.app-shell:has\(\.main-stage\.is-thread-open\)[^{]*\{[^}]*mobile-tabbar[^}]*display:\s*none/);
  assert.match(css, /\.main-stage\.is-thread-open \.stage-body\s*\{[^}]*padding: 0 0 calc\(4\.8rem \+ env\(safe-area-inset-bottom\)\)/s);
  assert.match(css, /#send-msg-form \.chat-field-shell \.chat-attach-inside \{ position: absolute; \}/);
  assert.match(css, /\.workspace-shell:has\(\.main-stage\.is-messages-view\) > \.context-rail \{ display: none; \}/);
});

test('conversation thread follows the supplied Android chat reference', () => {
  assert.match(app, /const timeStr = formatChatTime\(m\.created_at\)/);
  assert.match(app, /const badgeLabel = initials\(meta\?\.title \|\| r\.name/);
  assert.match(css, /\.main-stage\.is-thread-open \.chat-room-header\s*\{[^}]*min-height: calc\(76px \+ env\(safe-area-inset-top\)\)/s);
  assert.match(css, /\.main-stage\.is-thread-open \.chat-room-avatar \.avatar-badge[\s\S]*background: #F7C945/);
  assert.match(css, /\.main-stage\.is-thread-open \.msg-body\s*\{[^}]*font-size: 1rem;[^}]*line-height: 1\.45/s);
  assert.match(css, /\.main-stage\.is-thread-open \.chat-text-field \{ height: 52px; \}/);
  assert.match(css, /\.main-stage\.is-thread-open \.chat-send-btn\s*\{[^}]*width: 50px;[^}]*height: 50px;/s);
});

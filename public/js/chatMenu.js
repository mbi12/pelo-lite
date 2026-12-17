export const CHAT_THEMES = Object.freeze([
  { id: 'classic', label: 'Classic', color: '#F7C945' },
  { id: 'ocean', label: 'Ocean', color: '#7AB8F5' },
  { id: 'rose', label: 'Rose', color: '#F0A0B4' },
  { id: 'forest', label: 'Forest', color: '#8DCE9B' }
]);

const THEME_IDS = new Set(CHAT_THEMES.map((theme) => theme.id));
const isRecord = (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const DEFAULT_PREFERENCES = Object.freeze({
  saved: false,
  shortcut: false,
  theme: 'classic',
  clearedAt: '',
  clearedMessageIds: []
});

export function safeChatTheme(value) {
  return THEME_IDS.has(value) ? value : 'classic';
}

export function getChatRoomPreferences(personalState, userId, roomId) {
  const users = isRecord(personalState?.chatPreferencesByUser) ? personalState.chatPreferencesByUser : null;
  const rooms = users && isRecord(users[userId]) ? users[userId] : null;
  const stored = rooms && isRecord(rooms[roomId]) ? rooms[roomId] : {};
  return {
    ...DEFAULT_PREFERENCES,
    ...stored,
    saved: stored.saved === true,
    shortcut: stored.shortcut === true,
    theme: safeChatTheme(stored.theme),
    clearedAt: typeof stored.clearedAt === 'string' ? stored.clearedAt : '',
    clearedMessageIds: Array.isArray(stored.clearedMessageIds)
      ? [...new Set(stored.clearedMessageIds.map((id) => String(id)).filter(Boolean))]
      : []
  };
}

export function updateChatRoomPreferences(personalState, userId, roomId, patch = {}) {
  if (!isRecord(personalState.chatPreferencesByUser)) {
    personalState.chatPreferencesByUser = Object.create(null);
  }
  if (!isRecord(personalState.chatPreferencesByUser[userId])) {
    personalState.chatPreferencesByUser[userId] = Object.create(null);
  }
  const current = getChatRoomPreferences(personalState, userId, roomId);
  const next = {
    ...current,
    ...patch,
    saved: patch.saved === undefined ? current.saved : patch.saved === true,
    shortcut: patch.shortcut === undefined ? current.shortcut : patch.shortcut === true,
    theme: patch.theme === undefined ? current.theme : safeChatTheme(patch.theme),
    clearedAt: patch.clearedAt === undefined ? current.clearedAt : String(patch.clearedAt || ''),
    clearedMessageIds: patch.clearedMessageIds === undefined
      ? current.clearedMessageIds
      : Array.isArray(patch.clearedMessageIds)
        ? [...new Set(patch.clearedMessageIds.map((id) => String(id)).filter(Boolean))]
        : []
  };
  personalState.chatPreferencesByUser[userId][roomId] = next;
  return next;
}

export function filterClearedChatMessages(messages = [], preferences = {}) {
  const clearedIds = new Set(
    (Array.isArray(preferences.clearedMessageIds) ? preferences.clearedMessageIds : []).map(String)
  );
  const clearedAt = Date.parse(preferences.clearedAt || '');
  return messages.filter((message) => {
    if (clearedIds.has(String(message?.id || ''))) return false;
    if (!Number.isNaN(clearedAt)) {
      const createdAt = Date.parse(message?.created_at || '');
      if (!Number.isNaN(createdAt) && createdAt <= clearedAt) return false;
    }
    return true;
  });
}

export function buildChatExportText(roomTitle, messages = [], exportedAt = new Date()) {
  const cleanLine = (value) => String(value ?? '').replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').trim();
  const exportedTime = exportedAt instanceof Date ? exportedAt.toISOString() : String(exportedAt || '');
  const lines = [
    `Conversation: ${cleanLine(roomTitle) || 'Chat'}`,
    `Exported: ${exportedTime}`,
    `Messages: ${messages.length}`,
    ''
  ];
  for (const message of messages) {
    const timestamp = Date.parse(message?.created_at || '');
    const when = Number.isNaN(timestamp) ? 'Unknown time' : new Date(timestamp).toISOString();
    const sender = cleanLine(message?.sender_name) || 'Unknown sender';
    const body = String(message?.body || '').trim();
    const attachments = (Array.isArray(message?.attachments) ? message.attachments : [])
      .map((attachment) => cleanLine(attachment?.name || 'Attachment'))
      .filter(Boolean);
    const content = [body, ...attachments.map((name) => `[Attachment: ${name}]`)].filter(Boolean).join('\n');
    lines.push(`[${when}] ${sender}:`, content || '[Empty message]', '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

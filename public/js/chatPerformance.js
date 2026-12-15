// Cache only markup created by this renderer, not DOM state such as read ticks.
// Weak keys let old chat screens be collected after navigation.
const renderedMarkup = new WeakMap();
export function updateRenderedMarkup(element, markup) {
  if (renderedMarkup.get(element) === markup) return false;
  element.innerHTML = markup;
  renderedMarkup.set(element, markup);
  return true;
}

// Messages are already ordered as displayed; preserve the former last-in-array
// behavior without scanning the full history separately for every room.
export function latestMessagesByRoom(messages) {
  const latest = new Map();
  for (const message of messages) {
    if (message && message.room_id) latest.set(message.room_id, message);
  }
  return latest;
}

// Only animate messages newly inserted into the same visible conversation.
// Existing history must not replay its entrance on every sync or edit.
export function captureChatMessageIds(root) {
  if (!root) return null;
  return new Set([...root.querySelectorAll('[data-message-id]')].map(el => el.dataset.messageId));
}

export function animateNewChatMessages(root, previousIds) {
  if (!root || !previousIds) return;
  const bounds = root.getBoundingClientRect();
  const fresh = [...root.querySelectorAll('.msg-bubble[data-message-id]')]
    .filter(el => !previousIds.has(el.dataset.messageId)).slice(-10);
  for (const el of fresh) {
    const rect = el.getBoundingClientRect();
    if (rect.bottom <= bounds.top || rect.top >= bounds.bottom) continue;
    el.classList.add('is-new-message');
    el.addEventListener('animationend', () => el.classList.remove('is-new-message'), { once: true });
  }
}

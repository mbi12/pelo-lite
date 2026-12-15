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

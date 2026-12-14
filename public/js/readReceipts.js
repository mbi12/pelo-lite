import { apiFetch } from './nativeRuntime.js';

// Never infer that a message was read just because it was downloaded or pushed.
export function createReadReceiptController({ getContext }) {
  let observer, timer, pending = new Set(), sent = new Set(), key = '', read = new Set(), delivered = new Set(), saved = new Set(), fetching = false;
  let lastFetch = 0;
  function isCurrent(context) {
    const now = getContext();
    return !!context && !document.hidden && now?.userId === context.userId && now?.roomId === context.roomId && now?.root?.isConnected && now.root.getClientRects().length > 0;
  }
  function paint(context) {
    if (!isCurrent(context)) return;
    context.root.querySelectorAll('[data-receipt-for]').forEach(el => {
      const id = el.dataset.receiptFor;
      const state = read.has(id) ? 'read' : delivered.has(id) ? 'delivered' : saved.has(id) ? 'sent' : 'pending';
      el.textContent = state === 'read' || state === 'delivered' ? '✓✓' : state === 'sent' ? '✓' : '◷';
      const labels = { pending: 'Waiting to send or confirm', sent: 'Sent', delivered: 'Delivered to a participant', read: 'Read by a participant' };
      el.setAttribute('aria-label', labels[state]);
      el.title = labels[state];
      el.classList.toggle('is-read', state === 'read');
    });
  }
  async function flush(context) {
    if (!isCurrent(context)) { pending.clear(); return; }
    const ids = [...pending].filter(id => !sent.has(id)).slice(0, 50);
    ids.forEach(id => pending.delete(id));
    if (!ids.length) return;
    try {
      const res = await apiFetch('/api/message-reads', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: context.roomId, ids }), signal: AbortSignal.timeout(10000) });
      if (res.ok && isCurrent(context)) ids.forEach(id => sent.add(id));
    } catch { /* Retry on the next scan; do not invent receipts while offline. */ }
    if (pending.size && isCurrent(context)) timer = setTimeout(() => { void flush(context); }, 500);
  }
  function scan() {
    observer?.disconnect();
    clearTimeout(timer);
    const context = getContext();
    if (!isCurrent(context)) return;
    const nextKey = `${context.userId}:${context.roomId}`;
    if (key !== nextKey) { key = nextKey; sent = new Set(); read = new Set(); delivered = new Set(); saved = new Set(); pending.clear(); lastFetch = 0; }
    paint(context);
    if (!('IntersectionObserver' in window)) return;
    observer = new IntersectionObserver(entries => {
      if (!isCurrent(context)) return;
      for (const entry of entries) {
        const id = entry.target.dataset.incomingMessage;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5 && id && !sent.has(id)) pending.add(id);
        else if (id) pending.delete(id);
      }
      clearTimeout(timer);
      if (pending.size) timer = setTimeout(() => { void flush(context); }, 500);
    }, { root: context.root, threshold: [0, 0.5] });
    context.root.querySelectorAll('[data-incoming-message]').forEach(el => observer.observe(el));
  }
  async function poll() {
    const context = getContext();
    if (!isCurrent(context) || fetching || Date.now() - lastFetch < 5000) return;
    lastFetch = Date.now(); fetching = true;
    try {
      const box = context.root.getBoundingClientRect();
      const visible = [...context.root.querySelectorAll('[data-receipt-for]')].filter(el => {
        const rect = el.getBoundingClientRect();
        return rect.bottom >= box.top && rect.top <= box.bottom;
      }).slice(0, 100).map(el => el.dataset.receiptFor);
      if (!visible.length) return;
      const response = await apiFetch(`/api/message-reads?room=${encodeURIComponent(context.roomId)}&ids=${encodeURIComponent(visible.join(','))}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!response.ok) return;
      const result = await response.json();
      if (!isCurrent(context)) return;
      for (const id of result.saved || []) saved.add(id);
      for (const id of result.delivered || []) delivered.add(id);
      for (const id of result.read || []) read.add(id);
      paint(context);
    } catch { /* Retry later. */ }
    finally { fetching = false; }
  }
  return { scan, poll };
}

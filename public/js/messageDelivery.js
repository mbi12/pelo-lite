import { apiFetch } from './nativeRuntime.js';

// A sync response is only acknowledged after the recipient actually receives it.
export function createDeliveryAcknowledger() {
  let user = '', acknowledged = new Set(), running = false;
  return async function acknowledge(userId, messages) {
    if (!userId || !Array.isArray(messages) || running) return;
    if (user !== userId) {
      user = userId;
      try {
        const stored = JSON.parse(localStorage.getItem(`itutor_delivery_ack:${userId}`) || '[]');
        acknowledged = new Set(Array.isArray(stored) ? stored.filter(x => typeof x === 'string').slice(-2000) : []);
      } catch { acknowledged = new Set(); }
    }
    const account = userId;
    const message = [...messages].reverse().find(m => m.sender_id !== userId && m.id && m.room_id && !acknowledged.has(m.id));
    if (!message) return;
    const ids = messages.filter(m => m.room_id === message.room_id && m.sender_id !== userId && m.id && !acknowledged.has(m.id))
      .slice(-50).map(m => m.id);
    running = true;
    try {
      const res = await apiFetch('/api/message-deliveries', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: message.room_id, ids }), signal: AbortSignal.timeout(10000) });
      if (res.ok && user === account) {
        ids.forEach(id => acknowledged.add(id));
        const recent = [...acknowledged].slice(-2000);
        acknowledged = new Set(recent);
        try { localStorage.setItem(`itutor_delivery_ack:${account}`, JSON.stringify(recent)); } catch { /* Optional cache. */ }
      }
    } catch { /* Retry after a later successful sync. */ }
    finally { running = false; }
  };
}

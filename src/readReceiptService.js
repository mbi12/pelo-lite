import { canAccessRoom } from './authorization.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,200}$/.test(value);
const q = encodeURIComponent;

// All queries use the server-only role. A caller can mark only messages in a
// room it can access, and can only learn receipt states for messages it sent.
export function createReadReceiptService({ db }) {
  async function roomFor(actor, roomId) {
    if (!actor || actor.status !== 'active' || actor.role === 'visitor') throw fail(401, 'Sign in again.');
    if (!validId(roomId)) throw fail(400, 'Invalid conversation.');
    const [room] = await db(`itutor_v2_rooms?id=eq.${q(roomId)}&select=id,room_type,subject,participant_ids&limit=1`);
    if (!canAccessRoom(actor, room)) throw fail(403, 'Conversation unavailable.');
    return room;
  }
  async function mark(actor, roomId, ids) {
    await roomFor(actor, roomId);
    if (!Array.isArray(ids) || ids.length > 50 || ids.some(id => !validId(id))) throw fail(400, 'Invalid messages.');
    ids = [...new Set(ids)];
    if (!ids.length) return;
    const rows = await db(`itutor_v2_messages?room_id=eq.${q(roomId)}&id=in.(${ids.map(q).join(',')})&select=id,sender_id`);
    const entries = rows.filter(m => m.sender_id !== actor.id).map(m => ({ message_id: m.id, room_id: roomId, reader_id: actor.id }));
    if (entries.length) await db('itutor_message_reads?on_conflict=message_id,reader_id', {
      method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: entries
    });
  }
  async function status(actor, roomId) {
    await roomFor(actor, roomId);
    const own = await db(`itutor_v2_messages?room_id=eq.${q(roomId)}&sender_id=eq.${q(actor.id)}&select=id&order=created_at.desc&limit=100`);
    const ids = own.map(m => m.id).filter(validId);
    const reads = ids.length ? await db(`itutor_message_reads?message_id=in.(${ids.map(q).join(',')})&reader_id=neq.${q(actor.id)}&select=message_id`) : [];
    return { read: [...new Set(reads.map(r => r.message_id).filter(id => ids.includes(id)))] };
  }
  return { mark, status };
}

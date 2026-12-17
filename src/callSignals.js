import { randomUUID } from 'node:crypto';
import { authError } from './authService.js';
import { canAccessRoom } from './authorization.js';
import { sbFetch, getBackendMode, readLocalDb, writeLocalDb } from './syncBackend.js';

const CALL_SIGNAL_KINDS = new Set(['offer', 'answer', 'ice', 'hangup', 'decline', 'cancel']);
const MAX_CALL_PAYLOAD = 64 * 1024;
const CALL_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const SNAPSHOT_WINDOW_MS = 60_000;
const PEEK_MAX_WINDOW_MS = 30_000;
const PRUNE_AFTER_MS = 600_000;
const LOCAL_CAP = 500;

function iso(ms) {
  return new Date(ms).toISOString();
}

function recentRow(created) {
  const t = Date.parse(created || '');
  return Number.isFinite(t) && Date.now() - t < PRUNE_AFTER_MS;
}

export function validateCallSignal(actor, body, room) {
  if (!room || room.room_type !== 'direct') {
    throw authError(403, 'Audio calls are only available in direct chats.');
  }
  if (!canAccessRoom(actor, room)) {
    throw authError(403, 'You cannot call in this chat.');
  }
  const callId = String(body.call_id || '');
  const roomId = String(body.room_id || '');
  const toUser = String(body.to_user || '');
  const kind = String(body.kind || '');
  const payload = typeof body.payload === 'string' ? body.payload : '';
  if (!CALL_ID_RE.test(callId)) throw authError(400, 'Invalid call id.');
  if (roomId !== room.id) throw authError(400, 'Room mismatch.');
  if (!toUser || toUser === actor.id) throw authError(400, 'Invalid recipient.');
  if (!(room.participant_ids || []).includes(toUser)) {
    throw authError(403, 'Recipient is not in this chat.');
  }
  if (!CALL_SIGNAL_KINDS.has(kind)) throw authError(400, 'Invalid call signal.');
  if (payload.length > MAX_CALL_PAYLOAD) throw authError(413, 'Call signal too large.');
  return { call_id: callId, room_id: roomId, from_user: actor.id, to_user: toUser, kind, payload };
}

export async function getCallRoom(roomId) {
  if (!roomId) return null;
  const mode = await getBackendMode();
  if (mode === 'supabase') {
    const rows = await sbFetch(`itutor_v2_rooms?id=eq.${encodeURIComponent(roomId)}&select=*&limit=1`);
    return rows?.[0] || null;
  }
  const db = readLocalDb();
  return (db.rooms || []).find((room) => room.id === roomId) || null;
}

export async function saveCallSignal(signal) {
  const row = { id: randomUUID(), ...signal, created_at: iso(Date.now()) };
  const mode = await getBackendMode();
  if (mode === 'supabase') {
    await sbFetch('itutor_call_signals', { method: 'POST', body: row, prefer: 'return=minimal' });
    const cutoff = iso(Date.now() - PRUNE_AFTER_MS);
    try {
      await sbFetch(`itutor_call_signals?created_at=lt.${encodeURIComponent(cutoff)}`, { method: 'DELETE', prefer: 'return=minimal' });
    } catch { /* pruning is best-effort */ }
    return row;
  }
  const db = readLocalDb();
  const all = (Array.isArray(db.callSignals) ? db.callSignals : []).filter((s) => recentRow(s.created_at));
  all.push(row);
  db.callSignals = all.slice(-LOCAL_CAP);
  writeLocalDb(db);
  return row;
}

// Signals addressed to `actorId` for the snapshot (shared loader — must stay cheap).
export async function recentCallSignals() {
  const cutoff = iso(Date.now() - SNAPSHOT_WINDOW_MS);
  const mode = await getBackendMode();
  if (mode === 'supabase') {
    try {
      return await sbFetch(`itutor_call_signals?created_at=gt.${encodeURIComponent(cutoff)}&order=created_at.asc&limit=100`);
    } catch {
      return [];
    }
  }
  const db = readLocalDb();
  return (Array.isArray(db.callSignals) ? db.callSignals : [])
    .filter((s) => recentRow(s.created_at) && Date.parse(s.created_at) >= Date.now() - SNAPSHOT_WINDOW_MS);
}

// Fast poll for one recipient: everything addressed to them after `afterIso`.
export async function peekCallSignals(actorId, afterIso) {
  if (!actorId) return [];
  let since = Date.now() - PEEK_MAX_WINDOW_MS;
  const parsed = afterIso ? Date.parse(afterIso) : NaN;
  if (Number.isFinite(parsed)) since = Math.max(since, parsed);
  const sinceIso = iso(since);
  const mode = await getBackendMode();
  if (mode === 'supabase') {
    try {
      return await sbFetch(
        `itutor_call_signals?to_user=eq.${encodeURIComponent(actorId)}&created_at=gt.${encodeURIComponent(sinceIso)}`
        + '&order=created_at.asc&limit=50',
      );
    } catch {
      return [];
    }
  }
  const db = readLocalDb();
  const t = Date.parse(sinceIso);
  return (Array.isArray(db.callSignals) ? db.callSignals : [])
    .filter((s) => s.to_user === actorId && Date.parse(s.created_at || '') > t)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    .slice(-50);
}

// Recipient-scoped view embedded in the sync snapshot (runs per actor).
export function filterCallSignalsForActor(snapshot, actorId) {
  const signals = Array.isArray(snapshot?.callSignals) ? snapshot.callSignals : [];
  if (!actorId) return [];
  return signals.filter((s) => s && s.to_user === actorId);
}

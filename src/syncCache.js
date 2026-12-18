import { createHash } from 'node:crypto';

// Shared snapshot cache for GET /api/sync. Rebuilding the full snapshot costs
// 13 backend table reads plus a JSON hash, so a poll storm from thousands of
// clients must not each pay for it. A short TTL bounds staleness; writes
// invalidate or prime explicitly so read-after-write stays correct.
//
// - getSyncSnapshot: single-flight, TTL-bounded snapshot loads.
// - getFilteredSync: per-actor filtered payload + ETag memoized on the
//   snapshot object itself (WeakMap), so entries die with their snapshot.
// - The ETag deliberately excludes volatile fields (syncedAt, per-profile
//   last_seen_at): presence heartbeats ride the unconditional heartbeat
//   response instead of forcing every poller into a full payload.

const TTL_DEFAULT_MS = 1000;

let generation = 0;
let cached = null; // { at, snapshot }
let inflight = null;

const filteredBySnapshot = new WeakMap();

function ttlMs() {
  const raw = process.env.ITUTOR_SYNC_CACHE_TTL_MS;
  if (raw === undefined || raw === '') return TTL_DEFAULT_MS;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : TTL_DEFAULT_MS;
}

export function invalidateSyncSnapshot() {
  generation += 1;
  cached = null;
  inflight = null;
}

export function primeSyncSnapshot(snapshot) {
  if (!snapshot) return;
  generation += 1;
  cached = { at: Date.now(), snapshot };
}

export async function getSyncSnapshot(loader) {
  const ttl = ttlMs();
  if (ttl <= 0) return loader();

  const now = Date.now();
  if (cached && now - cached.at < ttl) return cached.snapshot;
  if (inflight) return inflight;

  const seenGeneration = generation;
  inflight = (async () => {
    try {
      const snapshot = await loader();
      // A write that landed while we were loading owns the cache slot.
      if (seenGeneration === generation) cached = { at: Date.now(), snapshot };
      return snapshot;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

function etagFor(payload) {
  const { syncedAt: _syncedAt, profiles = [], directoryProfiles = [], ...rest } = payload;
  const withoutPresence = (profile) => {
    if (!profile || typeof profile !== 'object') return profile;
    const { last_seen_at: _lastSeen, ...stable } = profile;
    return stable;
  };
  const hashable = {
    ...rest,
    profiles: profiles.map(withoutPresence),
    directoryProfiles: directoryProfiles.map(withoutPresence)
  };
  return `W/"${createHash('sha1').update(JSON.stringify(hashable)).digest('base64url')}"`;
}

export function getFilteredSync(snapshot, actor, filterFn) {
  let memo = filteredBySnapshot.get(snapshot);
  if (!memo) {
    memo = new Map();
    filteredBySnapshot.set(snapshot, memo);
  }
  const key = actor?.id || 'anon';
  let entry = memo.get(key);
  if (!entry) {
    const payload = filterFn(snapshot, actor);
    entry = { etag: etagFor(payload), payload };
    if (memo.size > 5000) memo.clear();
    memo.set(key, entry);
  }
  return entry;
}

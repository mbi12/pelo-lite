// Per-key token bucket for GET /api/sync. A single runaway client (or a
// misbehaving tab loop) must not be able to consume the whole sync budget;
// legitimate usage polls every 5-15s with the occasional reconnect burst, so
// the default bucket is orders of magnitude above that.
//
// In-memory and per-instance: on serverless each instance enforces its own
// share, which is exactly the protection needed against a hot key.

const buckets = new Map();
const SWEEP_LIMIT = 50000;
const IDLE_MS = 120000;

function envNumber(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function checkSyncRate(key, now = Date.now()) {
  if (process.env.ITUTOR_SYNC_RATE_LIMIT === '0') return { allowed: true };

  const burst = envNumber('ITUTOR_SYNC_RATE_BURST', 60);
  const refill = envNumber('ITUTOR_SYNC_RATE_REFILL', 20);

  let bucket = buckets.get(key);
  if (!bucket) {
    if (buckets.size >= SWEEP_LIMIT) {
      for (const [k, b] of buckets) {
        if (now - b.touched > IDLE_MS) buckets.delete(k);
      }
      if (buckets.size >= SWEEP_LIMIT) buckets.clear();
    }
    bucket = { tokens: burst, at: now, touched: now };
    buckets.set(key, bucket);
  }

  bucket.tokens = Math.min(burst, bucket.tokens + ((now - bucket.at) / 1000) * refill);
  bucket.at = now;
  bucket.touched = now;

  if (bucket.tokens < 1) return { allowed: false, retryAfterMs: 1000 };
  bucket.tokens -= 1;
  return { allowed: true };
}

// Test hook: drop all state between cases.
export function resetSyncRate() {
  buckets.clear();
}

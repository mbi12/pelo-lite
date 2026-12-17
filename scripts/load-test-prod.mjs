#!/usr/bin/env node
// Distributed load test for GET /api/sync.
//
// Each invocation simulates ONE client IP (a small pool of paced pollers
// behind it), because the server keys its rate limiter by client IP. A
// workflow matrix runs many of these across GitHub-hosted runners so the
// aggregate demand models hundreds of real users without any single key
// exceeding its legitimate bucket.
//
// Usage:
//   node scripts/load-test-prod.mjs --base https://example.vercel.app \
//     --seconds 45 --users 4 --shard 7 --total 40
//
// Prints one machine-readable line: LOADRESULT {json}
// Appends a markdown row to $GITHUB_STEP_SUMMARY when that env var is set.

const flags = Object.fromEntries(
  process.argv.slice(2).reduce((acc, item, i, arr) => {
    if (item.startsWith('--') && arr[i + 1] !== undefined) acc.push([item.slice(2), arr[i + 1]]);
    return acc;
  }, [])
);

const clamp = (value, min, max, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

// Aggregate mode: sum result-*.json files (written by shard jobs via --out)
// so a follow-up job can publish one total the parent can read back.
if (flags.aggregate) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const dir = String(flags.aggregate);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  const rows = files.map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))).filter((r) => !r.skipped);
  const sum = (k) => rows.reduce((acc, r) => acc + (r[k] || 0), 0);
  const seconds = rows.length ? Math.max(...rows.map((r) => r.seconds || 0)) : 0;
  const p95s = rows.map((r) => r.p95 || 0).sort((a, b) => a - b);
  const total = {
    label: 'TOTAL',
    shards: rows.length,
    seconds: Number(seconds.toFixed(1)),
    ok_rps: Number(sum('ok_rps').toFixed(1)),
    total_rps: Number(sum('total_rps').toFixed(1)),
    '200': sum('200'), '304': sum('304'), '429': sum('429'),
    other: sum('other'), errors: sum('errors'),
    shard_p95_median: p95s.length ? p95s[Math.floor(p95s.length / 2)] : 0,
    shard_p95_worst: p95s.length ? p95s[p95s.length - 1] : 0,
    samples: rows.filter((r) => r.otherSample).map((r) => r.otherSample).slice(0, 3)
  };
  console.log(`LOADRESULT_TOTAL ${JSON.stringify(total)}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      `\n## Load test total\n\n**${total.ok_rps} handled req/s** across ${total.shards} IPs ` +
      `(p95 median ${total.shard_p95_median}ms, worst shard ${total.shard_p95_worst}ms) — ` +
      `200: ${total['200']}, 304: ${total['304']}, 429: ${total['429']}, errors: ${total.other + total.errors}.\n`);
  }
  if (process.env.GITHUB_ACTIONS) {
    console.log(`::notice title=LOADRESULT_TOTAL::${JSON.stringify(total)}`);
  }
  process.exit(0);
}

const base = String(flags.base || 'https://i-tutor-alpha.vercel.app').replace(/\/$/, '');
const seconds = clamp(flags.seconds, 5, 120, 45);
const users = clamp(flags.users, 1, 20, 4);
const shard = clamp(flags.shard, 1, 40, 1);
const total = clamp(flags.total, 1, 40, 40);
const label = flags.label || `shard-${shard}`;

if (shard > total) {
  console.log(`LOADRESULT ${JSON.stringify({ label, skipped: true })}`);
  process.exit(0);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0);

async function worker(endAt) {
  const stats = { '200': 0, '304': 0, '429': 0, other: 0, errors: 0 };
  const latencies = [];
  let etag = '';
  let otherSample = '';

  while (Date.now() < endAt) {
    const started = process.hrtime.bigint();
    try {
      const res = await fetch(`${base}/api/sync`, {
        headers: etag ? { 'If-None-Match': etag, accept: 'gzip' } : { accept: 'gzip' },
        signal: AbortSignal.timeout(10000)
      });
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      if (res.status === 200) {
        stats['200'] += 1;
        latencies.push(ms);
        const fresh = res.headers.get('etag');
        if (fresh) etag = fresh;
        await res.arrayBuffer();
      } else if (res.status === 304) {
        stats['304'] += 1;
        latencies.push(ms);
      } else if (res.status === 429) {
        stats['429'] += 1;
      } else {
        stats.other += 1;
        if (!otherSample) otherSample = `${res.status} ${(await res.text()).slice(0, 120)}`;
      }
    } catch (err) {
      stats.errors += 1;
      if (!otherSample) otherSample = `throw ${String(err?.message || err).slice(0, 120)}`;
    }
    // ~6.7 polls/s per simulated user (interval 150ms + jitter), pacing like
    // a real client instead of a tight loop, so 429s stay meaningful.
    await sleep(150 + Math.floor(Math.random() * 60));
  }
  return { stats, latencies, otherSample };
}

const endAt = Date.now() + seconds * 1000;
const startedAt = Date.now();
const results = await Promise.all(Array.from({ length: users }, () => worker(endAt)));
const elapsedS = Math.max(0.001, (Date.now() - startedAt) / 1000);

const totals = { '200': 0, '304': 0, '429': 0, other: 0, errors: 0 };
const latencies = [];
let otherSample = '';
for (const r of results) {
  for (const k of Object.keys(totals)) totals[k] += r.stats[k];
  latencies.push(...r.latencies);
  if (!otherSample && r.otherSample) otherSample = r.otherSample;
}
latencies.sort((a, b) => a - b);

const handled = totals['200'] + totals['304'];
const summary = {
  label,
  shard,
  total,
  seconds: Number(elapsedS.toFixed(1)),
  users,
  ok_rps: Number((handled / elapsedS).toFixed(1)),
  total_rps: Number(((handled + totals['429'] + totals.other + totals.errors) / elapsedS).toFixed(1)),
  p50: Number(pct(latencies, 0.5).toFixed(1)),
  p95: Number(pct(latencies, 0.95).toFixed(1)),
  p99: Number(pct(latencies, 0.99).toFixed(1)),
  ...totals,
  otherSample: otherSample || undefined
};

if (flags.out) {
  const fs = await import('node:fs');
  fs.writeFileSync(String(flags.out), JSON.stringify(summary));
}
console.log(`LOADRESULT ${JSON.stringify(summary)}`);
if (process.env.GITHUB_ACTIONS) {
  console.log(`::notice title=LOADRESULT ${label}::${JSON.stringify(summary)}`);
}
console.log(
  `[${label}] ok=${summary.ok_rps}/s total=${summary.total_rps}/s p50=${summary.p50}ms p95=${summary.p95}ms ` +
  `200=${totals['200']} 304=${totals['304']} 429=${totals['429']} other=${totals.other} errors=${totals.errors}` +
  (otherSample ? ` sample="${otherSample}"` : '')
);

if (process.env.GITHUB_STEP_SUMMARY) {
  const fs = await import('node:fs');
  fs.appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `\n| ${label} | ${summary.ok_rps} | ${summary.p50} | ${summary.p95} | ${totals['200']} | ${totals['304']} | ${totals['429']} | ${totals.other + totals.errors} |\n`
  );
}

import express from 'express';
import { createPushService } from './src/pushService.js';
import { createNativePushService } from './src/nativePushService.js';
import { createAttendanceService } from './src/attendanceService.js';
import { createReadReceiptService } from './src/readReceiptService.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  sbFetch,
  getBackendMode,
  getFullSnapshot,
  applyOutboxActions,
  touchUserPresence,
  createSignedUploadTarget,
  uploadBinaryMedia,
  readLocalUploadedMedia
} from './src/syncBackend.js';
import {
  authenticateRequest,
  readBearerToken,
  login,
  logout,
  registerApplication,
  setAccountPassword,
  authError
} from './src/authService.js';
import { authorizeActions, filterSnapshotForActor } from './src/authorization.js';
import { getSyncSnapshot, getFilteredSync, invalidateSyncSnapshot, primeSyncSnapshot } from './src/syncCache.js';
import { checkSyncRate } from './src/rateLimit.js';
import { validateCallSignal, saveCallSignal, peekCallSignals, getCallRoom } from './src/callSignals.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const loginAttempts = new Map();
function loginRateKey(req, identifier = '') {
  return `${req.ip || req.socket?.remoteAddress || 'unknown'}:${String(identifier).trim().toLowerCase()}`;
}
function checkLoginRate(req, identifier = '') {
  const now = Date.now();
  const key = loginRateKey(req, identifier);
  const recent = (loginAttempts.get(key) || []).filter((stamp) => now - stamp < 15 * 60 * 1000);
  if (recent.length >= 8) throw authError(429, 'Too many sign-in attempts. Please wait 15 minutes and try again.');
  recent.push(now);
  loginAttempts.set(key, recent);
}
function clearLoginRate(req, identifier = '') {
  loginAttempts.delete(loginRateKey(req, identifier));
}
function requestMeta(req) {
  return { ip: req.ip || req.socket?.remoteAddress || '', userAgent: req.headers['user-agent'] || '' };
}
function sendError(res, err, fallback, fallbackStatus = 500) {
  const status = Number(err?.status || fallbackStatus);
  res.status(status).json({ error: err?.status ? err.message : fallback });
}

export function createApp() {
  const app = express();
  const push = createPushService({ db: sbFetch });
  const nativePush = createNativePushService({ db: sbFetch });
  const attendance = createAttendanceService({ db: sbFetch });
  const receipts = createReadReceiptService({ db: sbFetch });
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    const origin = String(req.headers.origin || '');
    const canonicalOrigin = (() => {
      try { return process.env.PUSH_APP_ORIGIN ? new URL(process.env.PUSH_APP_ORIGIN).origin : ''; } catch { return ''; }
    })();
    const allowed = !origin || origin === canonicalOrigin || ['http://localhost', 'https://localhost', 'capacitor://localhost'].includes(origin) ||
      (process.env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
    if (allowed && origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-File-Name');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'OPTIONS') return allowed ? res.sendStatus(204) : res.sendStatus(403);
    next();
  });

  const requireAuth = async (req, res, next) => {
    try {
      req.auth = await authenticateRequest(req);
      if (!req.auth) return res.status(401).json({ error: 'Your secure session has expired. Please sign in again.' });
      next();
    } catch (err) {
      sendError(res, err, 'Could not verify this session.', 503);
    }
  };

  app.post('/api/upload', requireAuth, express.raw({ type: '*/*', limit: '50mb' }), async (req, res) => {
    try {
      const fileName = String(req.query.name || req.headers['x-file-name'] || 'upload.bin');
      const contentType = String(req.headers['content-type'] || 'application/octet-stream');
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
      const result = await uploadBinaryMedia({ fileName, contentType, buffer });
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Media upload failed');
    }
  });

  app.get('/api/media/:name', (req, res) => {
    const found = readLocalUploadedMedia(req.params.name);
    if (!found) return res.status(404).send('Media not found');
    res.setHeader('Content-Type', found.contentType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.send(found.buffer);
  });

  app.use(express.json({ limit: '6mb' }));

  app.post('/api/auth/login', async (req, res) => {
    const identifier = String(req.body?.identifier || '');
    try {
      checkLoginRate(req, identifier);
      const result = await login(identifier, req.body?.password, requestMeta(req));
      clearLoginRate(req, identifier);
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Sign-in is temporarily unavailable.', 503);
    }
  });

  app.post('/api/auth/register', async (req, res) => {
    try {
      checkLoginRate(req, req.body?.email || req.body?.phone || 'register');
      const profile = await registerApplication(req.body || {});
      invalidateSyncSnapshot();
      clearLoginRate(req, req.body?.email || req.body?.phone || 'register');
      res.status(201).json({ ok: true, profile });
    } catch (err) {
      sendError(res, err, 'Application could not be submitted.', 503);
    }
  });

  app.get('/api/auth/session', requireAuth, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ profile: req.auth });
  });

  app.post('/api/auth/logout', async (req, res) => {
    try {
      await logout(readBearerToken(req));
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Could not close this session.', 503);
    }
  });

  app.post('/api/auth/password', requireAuth, async (req, res) => {
    try {
      const replacement = await setAccountPassword(req.auth, req.auth.id, req.body?.newPassword, {
        currentPassword: req.body?.currentPassword
      });
      invalidateSyncSnapshot();
      res.json({ ok: true, ...replacement });
    } catch (err) {
      sendError(res, err, 'Password could not be changed.', 503);
    }
  });

  app.post('/api/auth/admin/password', requireAuth, async (req, res) => {
    try {
      if (!['admin', 'admissions'].includes(req.auth.role)) throw authError(403, 'Only Admissions or Admin can reset passwords.');
      await setAccountPassword(req.auth, String(req.body?.userId || ''), req.body?.newPassword, {
        newProfile: req.body?.profile || null
      });
      invalidateSyncSnapshot();
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Password could not be reset.', 503);
    }
  });

  app.post('/api/enquiries', async (req, res) => {
    try {
      const body = req.body || {};
      const fullName = String(body.full_name || '').trim();
      const contact = String(body.contact_detail || '').trim();
      if (!fullName || !contact) throw authError(400, 'Name and contact details are required.');
      await applyOutboxActions([{
        type: 'SUBMIT_ENQUIRY',
        payload: {
          id: `enq-${Date.now()}`,
          full_name: fullName.slice(0, 160),
          contact_detail: contact.slice(0, 200),
          student_grade: String(body.student_grade || '').slice(0, 100),
          selected_plan: String(body.selected_plan || '').slice(0, 200),
          message: String(body.message || '').slice(0, 2000),
          status: 'pending', role_requested: 'student', subjects: '', created_at: new Date().toISOString()
        }
      }]);
      invalidateSyncSnapshot();
      res.status(201).json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Enquiry could not be sent.', 503);
    }
  });

  app.get('/api/push/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(push.publicConfig());
  });

  app.get('/api/native-push/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ enabled: nativePush.configured() });
  });

  // Read/delivery receipts persist only in the Supabase backend. In local mode
  // there is no receipts store: acknowledge writes and report empty status so
  // clients neither retry-loop nor invent receipt badges.
  async function localReceiptsOnly(req, res) {
    if ((await getBackendMode()) === 'local') {
      res.json(req.method === 'GET' ? { saved: [], delivered: [], read: [] } : { ok: true, local: true });
      return true;
    }
    return false;
  }

  app.get('/api/message-reads', requireAuth, async (req, res) => {
    if (await localReceiptsOnly(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await receipts.status(req.auth, req.query.room, typeof req.query.ids === 'string' ? (req.query.ids ? req.query.ids.split(',') : []) : undefined));
    } catch (err) { sendError(res, err, 'Read receipts unavailable.', 503); }
  });

  app.post('/api/message-reads', requireAuth, async (req, res) => {
    if (await localReceiptsOnly(req, res)) return;
    try {
      await receipts.mark(req.auth, req.body?.room, req.body?.ids);
      res.json({ ok: true });
    } catch (err) { sendError(res, err, 'Could not record read receipts.', 503); }
  });

  app.post('/api/message-deliveries', requireAuth, async (req, res) => {
    if (await localReceiptsOnly(req, res)) return;
    try {
      await receipts.mark(req.auth, req.body?.room, req.body?.ids, 'delivered');
      res.json({ ok: true });
    } catch (err) { sendError(res, err, 'Could not record delivery.', 503); }
  });

  // ── WebRTC call signaling (1:1 audio calls) ──────────────────────────────
  app.post('/api/calls/signals', requireAuth, async (req, res) => {
    try {
      const rl = checkSyncRate(`call:${req.auth.id}`, Date.now(), { burst: 60, refill: 10 });
      if (!rl.allowed) {
        res.setHeader('Retry-After', '1');
        return sendError(res, { status: 429, message: 'Slow down.' }, 'Slow down.', 429);
      }
      const body = req.body || {};
      const room = await getCallRoom(String(body.room_id || ''));
      const signal = validateCallSignal(req.auth, body, room);
      const saved = await saveCallSignal(signal);
      invalidateSyncSnapshot();
      if (saved.kind === 'offer') {
        const pushPayload = {
          toUserId: saved.to_user,
          fromName: req.auth.name || 'i-tutor',
          roomId: saved.room_id,
          callId: saved.call_id,
        };
        try { await push.notifyCallOffer(pushPayload); } catch { /* best-effort */ }
        try { await nativePush.notifyCallOffer(pushPayload); } catch { /* best-effort */ }
      }
      res.status(201).json({ ok: true, id: saved.id });
    } catch (err) {
      sendError(res, err, 'Could not send call signal.', 500);
    }
  });

  app.get('/api/calls/peek', requireAuth, async (req, res) => {
    try {
      const rl = checkSyncRate(`call-peek:${req.auth.id}`, Date.now(), { burst: 90, refill: 12 });
      if (!rl.allowed) {
        res.setHeader('Retry-After', '1');
        return sendError(res, { status: 429, message: 'Slow down.' }, 'Slow down.', 429);
      }
      const after = typeof req.query.after === 'string' ? req.query.after : '';
      const signals = await peekCallSignals(req.auth.id, after);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ signals });
    } catch (err) {
      sendError(res, err, 'Could not fetch call signals.', 500);
    }
  });

  app.post('/api/native-push/subscribe', requireAuth, async (req, res) => {
    try {
      await nativePush.subscribe({ ...req.body, profile: req.auth, requestOrigin: req.headers.origin });
      res.json({ ok: true });
    } catch (err) { sendError(res, err, 'Could not register this device.', 503); }
  });

  app.post('/api/native-push/unsubscribe', async (req, res) => {
    try { await nativePush.unsubscribe(req.body || {}); res.json({ ok: true }); }
    catch (err) { sendError(res, err, 'Could not remove this device.', 503); }
  });

  app.post('/api/push/subscribe', requireAuth, async (req, res) => {
    try {
      await push.subscribe({ ...req.body, profile: req.auth, userId: req.auth.id, requestOrigin: req.headers.origin });
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Could not register this device. Please retry.', 503);
    }
  });

  app.post('/api/push/unsubscribe', async (req, res) => {
    try {
      await push.unsubscribe(req.body || {});
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Could not remove server subscription.', 503);
    }
  });

  app.post('/api/upload-sign', requireAuth, async (req, res) => {
    try {
      const fileName = String(req.body?.fileName || 'upload.bin');
      const contentType = String(req.body?.contentType || 'application/octet-stream');
      const target = await createSignedUploadTarget({ fileName, contentType });
      res.json(target);
    } catch (err) {
      sendError(res, err, 'Sign upload failed');
    }
  });

  app.get('/api/health', async (_req, res) => {
    try {
      const snap = await getFullSnapshot();
      res.json({ ok: true, backend: snap.backend, syncedAt: snap.syncedAt });
    } catch (err) {
      sendError(res, err, 'Health check failed', 503);
    }
  });

  app.post('/api/presence', requireAuth, async (req, res) => {
    try {
      await touchUserPresence(req.auth.id, { markOffline: Boolean(req.body?.offline), force: true });
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Presence update failed');
    }
  });

  // QR attendance is intentionally separate from the offline sync outbox. A
  // learner receives success only after the atomic database check-in returns.
  app.use('/api/attendance', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') res.on('finish', () => invalidateSyncSnapshot());
    next();
  });

  app.get('/api/attendance/status', requireAuth, async (req, res) => {
    try {
      const result = await attendance.getStatus(req.auth);
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Attendance status is temporarily unavailable.', 503);
    }
  });

  app.post('/api/attendance/sessions', requireAuth, async (req, res) => {
    try {
      const result = await attendance.createSession(req.auth, req.body || {});
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json(result);
    } catch (err) {
      sendError(res, err, 'Could not start attendance.', 503);
    }
  });

  app.post('/api/attendance/sessions/:id/challenge', requireAuth, async (req, res) => {
    try {
      const result = await attendance.rotateChallenge(req.auth, req.params.id);
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Could not refresh the attendance QR.', 503);
    }
  });

  app.post('/api/attendance/sessions/:id/close', requireAuth, async (req, res) => {
    try {
      const result = await attendance.closeSession(req.auth, req.params.id);
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Could not close attendance.', 503);
    }
  });

  app.post('/api/attendance/scan', requireAuth, async (req, res) => {
    try {
      const result = await attendance.scan(req.auth, req.body?.qrValue || req.body?.token || '', requestMeta(req));
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json(result);
    } catch (err) {
      sendError(res, err, 'Attendance scan could not be saved.', 503);
    }
  });

  app.post('/api/attendance/checkins/:id/decision', requireAuth, async (req, res) => {
    try {
      const result = await attendance.decide(req.auth, req.params.id, req.body || {});
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Could not verify physical attendance.', 503);
    }
  });

  app.get('/api/sync', async (req, res) => {
    try {
      const bearerToken = readBearerToken(req);
      const actor = await authenticateRequest(req);
      if (bearerToken && !actor) throw authError(401, 'Your secure session expired. Please sign in again.');
      // Per-key token bucket so one runaway poller cannot consume the whole
      // sync budget; the client already treats a 429 like a transient outage.
      const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      const rateKey = actor ? `u:${actor.id}` : `ip:${forwarded || req.ip || 'unknown'}`;
      if (!checkSyncRate(rateKey).allowed) {
        res.setHeader('Retry-After', '1');
        return sendError(res, { status: 429, message: 'Too many sync requests.' }, 'Too many sync requests.', 429);
      }
      const heartbeat = req.query.heartbeat === '1';
      if (actor && heartbeat) await touchUserPresence(actor.id, { force: false });
      // Building the snapshot costs 13 backend reads plus a JSON hash; share
      // it across pollers for a short window and memoize each actor's
      // filtered payload + ETag on the snapshot itself.
      const snapshot = await getSyncSnapshot(() => getFullSnapshot());
      const { etag, payload } = getFilteredSync(snapshot, actor, filterSnapshotForActor);
      res.setHeader('Cache-Control', 'no-store');
      // Conditional GET: an unchanged snapshot answers 304 instead of
      // re-sending the payload. Heartbeat ticks stay unconditional because
      // they refresh presence (the ETag excludes presence-only drift).
      if (!heartbeat) {
        res.setHeader('ETag', etag);
        if (req.headers['if-none-match'] === etag) {
          res.status(304).end();
          return;
        }
      }
      res.json(payload);
    } catch (err) {
      sendError(res, err, 'Sync fetch failed', 503);
    }
  });

  app.post('/api/sync', requireAuth, async (req, res) => {
    try {
      const actions = Array.isArray(req.body?.actions) ? req.body.actions : [];
      const before = await getFullSnapshot();
      const authorizedActions = authorizeActions(req.auth, actions, before);
      await touchUserPresence(req.auth.id, { force: true });
      const snapshot = await applyOutboxActions(authorizedActions);
      primeSyncSnapshot(snapshot);
      try {
        await push.notifyMessages(authorizedActions, snapshot);
      } catch {
        // A push-provider outage must not turn a saved message into a failed send.
        console.warn('Push notification dispatch unavailable.');
      }
      try { await nativePush.notifyMessages(authorizedActions, snapshot); }
      catch { console.warn('Native push notification dispatch unavailable.'); }
      res.json(filterSnapshotForActor(snapshot, req.auth));
    } catch (err) {
      sendError(res, err, 'Sync push failed', 500);
    }
  });

  const publicDir = path.join(__dirname, 'public');
  app.use(express.static(publicDir, {
    extensions: ['html'],
    setHeaders(res, filePath) {
      const name = path.basename(filePath);
      const isHtml = name.endsWith('.html');
      const isServiceWorker = name === 'sw.js';
      if (isServiceWorker || isHtml) {
        // The shell and the service worker must always revalidate so a new
        // deploy reaches clients promptly.
        res.setHeader('Cache-Control', 'no-cache');
        return;
      }
      // CSS/JS ship with a ?v=N query string that is bumped on release; images
      // and vendor files are effectively immutable, so cache them for a year.
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  }));

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  return app;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  const port = Number(process.env.PORT) || 3000;
  const app = createApp();
  app.listen(port, '0.0.0.0', () => {
    console.log(`i-tutor offline-sync server listening on http://0.0.0.0:${port}`);
  });
}

export default createApp();

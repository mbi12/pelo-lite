import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';

const QR_PREFIX = 'itutor-attendance:';
const QR_VERSION = 1;
const CHALLENGE_TTL_SECONDS = 15;
const STAFF_ROLES = new Set(['teacher', 'admissions', 'admin']);
const MANAGER_ROLES = new Set(['admissions', 'admin']);
const ATTENDANCE_TYPES = new Set(['school', 'itutor']);

const fail = (status, message, code = '') => Object.assign(new Error(message), { status, code });
const text = (value, max = 200) => String(value ?? '').trim().slice(0, max);
const hash = (value) => createHash('sha256').update(String(value || '')).digest('hex');
const encode = (value) => encodeURIComponent(String(value));

function equalValue(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && timingSafeEqual(a, b);
}

function secretFromEnv(env) {
  const secret = String(env.ATTENDANCE_QR_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || '');
  return secret.length >= 32 ? secret : '';
}

function normalizeSubject(value) {
  return text(value, 120).toLowerCase();
}

function teacherCanHost(actor, subject) {
  if (actor?.role !== 'teacher') return STAFF_ROLES.has(actor?.role);
  const wanted = normalizeSubject(subject);
  const subjects = Array.isArray(actor.subjects) ? actor.subjects.map(normalizeSubject) : [];
  return Boolean(wanted && subjects.some((item) => item === 'all subjects' || item === wanted));
}

function cleanQrToken(value) {
  const raw = String(value || '').trim();
  if (raw.startsWith(QR_PREFIX)) return raw.slice(QR_PREFIX.length).trim();
  if (raw.startsWith('ita1.')) return raw;
  try {
    const url = new URL(raw);
    return String(url.searchParams.get('attendance') || url.searchParams.get('code') || '').trim();
  } catch {
    return raw;
  }
}

export function createAttendanceToken({ sessionId, challengeId, attendanceType, expiresAt }, secret) {
  if (!secret || String(secret).length < 32) throw fail(503, 'QR attendance is not configured.', 'NOT_CONFIGURED');
  const claims = {
    v: QR_VERSION,
    s: text(sessionId, 100),
    c: text(challengeId, 100),
    k: text(attendanceType, 20),
    e: Math.floor(Number(expiresAt) / 1000)
  };
  if (!claims.s || !claims.c || !ATTENDANCE_TYPES.has(claims.k) || !Number.isSafeInteger(claims.e)) {
    throw fail(500, 'Could not create this QR challenge.', 'TOKEN_CLAIMS_INVALID');
  }
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = createHmac('sha256', secret).update(`ita1.${payload}`).digest('base64url');
  return `ita1.${payload}.${signature}`;
}

export function verifyAttendanceToken(value, secret, nowMs = Date.now()) {
  const token = cleanQrToken(value);
  if (!secret || String(secret).length < 32) throw fail(503, 'QR attendance is not configured.', 'NOT_CONFIGURED');
  if (!token || token.length > 1200) throw fail(400, 'This is not an i-tutor attendance QR.', 'QR_INVALID');
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'ita1' || !/^[A-Za-z0-9_-]+$/.test(parts[1]) || !/^[A-Za-z0-9_-]+$/.test(parts[2])) {
    throw fail(400, 'This is not an i-tutor attendance QR.', 'QR_INVALID');
  }
  const expected = createHmac('sha256', secret).update(`ita1.${parts[1]}`).digest('base64url');
  if (!equalValue(parts[2], expected)) throw fail(400, 'This QR code was changed or is not authentic.', 'QR_SIGNATURE_INVALID');

  let claims;
  try {
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw fail(400, 'This QR code is damaged.', 'QR_INVALID');
  }
  if (
    claims?.v !== QR_VERSION || typeof claims.s !== 'string' || !claims.s || claims.s.length > 100 ||
    typeof claims.c !== 'string' || !claims.c || claims.c.length > 100 ||
    !ATTENDANCE_TYPES.has(claims.k) || !Number.isSafeInteger(claims.e)
  ) {
    throw fail(400, 'This QR code is damaged.', 'QR_INVALID');
  }
  const parsed = { token, claims, tokenHash: hash(token) };
  if (claims.e * 1000 <= Number(nowMs)) {
    const error = fail(410, 'This QR code has expired. Scan the new code on the staff screen.', 'QR_EXPIRED');
    error.parsed = parsed;
    throw error;
  }
  // A server will never issue a challenge this far into the future. This also
  // bounds damage if a signing secret is ever misconfigured or reused.
  if (claims.e * 1000 > Number(nowMs) + 60_000) {
    const error = fail(400, 'This QR code has an invalid time window.', 'QR_INVALID');
    error.parsed = parsed;
    throw error;
  }
  return parsed;
}

function rpcError(err) {
  const source = String(err?.message || '');
  const mappings = [
    ['ATTENDANCE_ALREADY_CHECKED_IN', 409, 'You already checked in for this attendance session.', 'ALREADY_CHECKED_IN'],
    ['ATTENDANCE_QR_SUPERSEDED', 409, 'That QR code has already changed. Scan the current code.', 'QR_SUPERSEDED'],
    ['ATTENDANCE_QR_EXPIRED', 410, 'That QR code expired. Scan the current code.', 'QR_EXPIRED'],
    ['ATTENDANCE_QR_INVALID', 400, 'That attendance QR is not valid.', 'QR_INVALID'],
    ['ATTENDANCE_SESSION_CLOSED', 409, 'This attendance session is already closed.', 'SESSION_CLOSED'],
    ['ATTENDANCE_SESSION_NOT_FOUND', 404, 'Attendance session not found.', 'SESSION_NOT_FOUND'],
    ['ATTENDANCE_CHECKIN_NOT_FOUND', 404, 'Learner check-in not found.', 'CHECKIN_NOT_FOUND'],
    ['ATTENDANCE_HOST_REQUIRED', 403, 'Only this session host can do that.', 'HOST_REQUIRED'],
    ['ATTENDANCE_STAFF_REQUIRED', 403, 'Only authorised staff can do that.', 'STAFF_REQUIRED'],
    ['ATTENDANCE_LEARNER_REQUIRED', 403, 'Only an active learner account can scan attendance.', 'LEARNER_REQUIRED'],
    ['ATTENDANCE_DECISION_INVALID', 400, 'Choose Confirm present or Reject.', 'DECISION_INVALID']
  ];
  const found = mappings.find(([marker]) => source.includes(marker));
  return found ? fail(found[1], found[2], found[3]) : fail(503, 'Attendance could not be saved. Please retry.', 'ATTENDANCE_UNAVAILABLE');
}

function publicSession(session, checkins = []) {
  return {
    id: session.id,
    attendance_type: session.attendance_type,
    title: session.title,
    subject: session.subject || '',
    class_name: session.class_name || '',
    location_hint: session.location_hint || '',
    host_id: session.host_id,
    host_name: session.host_name,
    status: session.status,
    challenge_version: Number(session.challenge_version || 0),
    scheduled_for: session.scheduled_for || null,
    opened_at: session.opened_at,
    closed_at: session.closed_at || null,
    created_at: session.created_at,
    checkins: checkins.map((item) => ({
      id: item.id,
      session_id: item.session_id,
      learner_id: item.learner_id,
      learner_name: item.learner_name,
      status: item.status,
      scanned_at: item.scanned_at,
      decided_at: item.decided_at || null,
      decided_by_name: item.decided_by_name || '',
      verification_note: item.verification_note || ''
    }))
  };
}

function inFilter(values) {
  return values.map((value) => encode(value)).join(',');
}

export function createAttendanceService({ db, env = process.env, now = () => Date.now(), uuid = randomUUID } = {}) {
  if (typeof db !== 'function') throw new TypeError('Attendance service requires a database adapter.');
  const scanWindows = new Map();
  const secret = () => secretFromEnv(env);
  const configured = () => Boolean(secret());

  function ensureActive(actor) {
    if (!actor || actor.status !== 'active') throw fail(401, 'Sign in again to use attendance.', 'AUTH_REQUIRED');
  }

  function ensureStaff(actor) {
    ensureActive(actor);
    if (!STAFF_ROLES.has(actor.role)) throw fail(403, 'Only authorised staff can host attendance.', 'STAFF_REQUIRED');
  }

  function rateLimitScan(actor, meta = {}) {
    const stamp = now();
    const key = `${actor.id}:${hash(meta.ip || '').slice(0, 16)}`;
    const recent = (scanWindows.get(key) || []).filter((value) => stamp - value < 60_000);
    if (recent.length >= 15) throw fail(429, 'Too many QR scans. Wait one minute and try again.', 'SCAN_RATE_LIMIT');
    recent.push(stamp);
    scanWindows.set(key, recent);
    if (scanWindows.size > 2000) {
      for (const [entryKey, values] of scanWindows) {
        if (!values.some((value) => stamp - value < 60_000)) scanWindows.delete(entryKey);
      }
    }
  }

  async function logRejectedScan(actor, parsed, reason) {
    try {
      await db('itutor_attendance_events', {
        method: 'POST', prefer: 'return=minimal',
        body: {
          id: `ate-${uuid()}`,
          session_id: parsed?.claims?.s || null,
          challenge_id: parsed?.claims?.c || null,
          actor_id: actor?.id || null,
          event_type: 'scan_rejected',
          reason: text(reason, 200),
          details: { code: text(reason, 80) }
        }
      });
    } catch {
      // Security logging must never turn a safe rejection into an accepted scan.
    }
  }

  async function rotateChallenge(actor, sessionId) {
    ensureStaff(actor);
    if (!configured()) throw fail(503, 'QR attendance is not configured on this server.', 'NOT_CONFIGURED');
    const cleanSessionId = text(sessionId, 100);
    if (!cleanSessionId) throw fail(400, 'Attendance session is required.', 'SESSION_REQUIRED');

    const expiresAtMs = now() + CHALLENGE_TTL_SECONDS * 1000;
    const challengeId = `atc-${uuid()}`;
    const token = createAttendanceToken({
      sessionId: cleanSessionId,
      challengeId,
      attendanceType: 'itutor', // Correct type is reconstructed from the returned session below.
      expiresAt: expiresAtMs
    }, secret());

    // The attendance type is part of the signature. Read the trusted session
    // before rotating, then generate the final candidate token.
    const rows = await db(`itutor_attendance_sessions?id=eq.${encode(cleanSessionId)}&select=*&limit=1`);
    const session = rows?.[0];
    if (!session) throw fail(404, 'Attendance session not found.', 'SESSION_NOT_FOUND');
    if (session.host_id !== actor.id) throw fail(403, 'Only this session host can display its QR.', 'HOST_REQUIRED');
    const finalToken = session.attendance_type === 'itutor'
      ? token
      : createAttendanceToken({
          sessionId: cleanSessionId,
          challengeId,
          attendanceType: session.attendance_type,
          expiresAt: expiresAtMs
        }, secret());

    let challenge;
    try {
      const result = await db('rpc/itutor_rotate_attendance_challenge', {
        method: 'POST',
        body: {
          p_session_id: cleanSessionId,
          p_actor_id: actor.id,
          p_challenge_id: challengeId,
          p_token_hash: hash(finalToken),
          p_expires_at: new Date(Math.floor(expiresAtMs / 1000) * 1000).toISOString()
        }
      });
      challenge = Array.isArray(result) ? result[0] : result;
    } catch (err) {
      throw rpcError(err);
    }
    if (!challenge) throw fail(503, 'Could not rotate this attendance QR.', 'ATTENDANCE_UNAVAILABLE');

    const selectedToken = createAttendanceToken({
      sessionId: challenge.session_id,
      challengeId: challenge.id,
      attendanceType: session.attendance_type,
      expiresAt: Date.parse(challenge.expires_at)
    }, secret());
    const selectedHash = hash(selectedToken);
    // A hash mismatch means a concurrent or malformed response; never display a
    // token that the database would not accept.
    const selectedRows = await db(`itutor_attendance_challenges?id=eq.${encode(challenge.id)}&select=token_hash&limit=1`);
    if (!selectedRows?.[0] || !equalValue(selectedRows[0].token_hash, selectedHash)) {
      throw fail(503, 'Could not verify the new attendance QR. Please retry.', 'CHALLENGE_HASH_MISMATCH');
    }

    const qrValue = `${QR_PREFIX}${selectedToken}`;
    const imageDataUrl = await QRCode.toDataURL(qrValue, {
      errorCorrectionLevel: 'M', margin: 2, width: 420,
      color: { dark: '#1e1f1d', light: '#ffffff' }
    });
    return {
      session: publicSession(session),
      challenge: {
        id: challenge.id,
        version: Number(challenge.version),
        expiresAt: challenge.expires_at,
        ttlSeconds: CHALLENGE_TTL_SECONDS,
        qrValue,
        imageDataUrl
      }
    };
  }

  async function createSession(actor, input = {}) {
    ensureStaff(actor);
    if (!configured()) throw fail(503, 'QR attendance is not configured on this server.', 'NOT_CONFIGURED');
    const attendanceType = text(input.attendanceType || input.attendance_type, 20);
    const title = text(input.title, 160);
    const subject = text(input.subject, 120);
    const className = text(input.className || input.class_name, 120);
    const locationHint = text(input.locationHint || input.location_hint, 160);
    if (!ATTENDANCE_TYPES.has(attendanceType)) throw fail(400, 'Choose School attendance or i-tutor lesson.', 'TYPE_REQUIRED');
    if (!title) throw fail(400, 'Enter a name for this attendance session.', 'TITLE_REQUIRED');
    if (actor.role === 'teacher' && !teacherCanHost(actor, subject)) {
      throw fail(403, 'Teachers can host attendance only for their assigned subjects.', 'SUBJECT_FORBIDDEN');
    }

    const session = {
      id: `ats-${uuid()}`,
      attendance_type: attendanceType,
      title,
      subject,
      class_name: className,
      location_hint: locationHint,
      host_id: actor.id,
      host_name: text(actor.name, 160) || 'Staff',
      status: 'open',
      opened_at: new Date(now()).toISOString(),
      updated_at: new Date(now()).toISOString()
    };
    const rows = await db('itutor_attendance_sessions', {
      method: 'POST', prefer: 'return=representation', body: session
    });
    const saved = rows?.[0] || session;
    await db('itutor_attendance_events', {
      method: 'POST', prefer: 'return=minimal',
      body: {
        id: `ate-${uuid()}`,
        session_id: saved.id,
        actor_id: actor.id,
        event_type: 'session_opened',
        details: { attendance_type: attendanceType, title }
      }
    });
    const rotated = await rotateChallenge(actor, saved.id);
    return { session: publicSession(saved), challenge: rotated.challenge };
  }

  async function scan(actor, value, meta = {}) {
    ensureActive(actor);
    if (actor.role !== 'student') throw fail(403, 'Only a signed-in learner can scan attendance.', 'LEARNER_REQUIRED');
    rateLimitScan(actor, meta);
    let parsed;
    try {
      parsed = verifyAttendanceToken(value, secret(), now());
    } catch (err) {
      await logRejectedScan(actor, err.parsed || null, err.code || 'QR_INVALID');
      throw err;
    }

    let checkin;
    try {
      const result = await db('rpc/itutor_record_attendance_checkin', {
        method: 'POST',
        body: {
          p_checkin_id: `ati-${uuid()}`,
          p_session_id: parsed.claims.s,
          p_challenge_id: parsed.claims.c,
          p_token_hash: parsed.tokenHash,
          // Identity is always taken from the authenticated session, never the request body.
          p_learner_id: actor.id,
          p_ip_hash: meta.ip ? hash(meta.ip) : '',
          p_user_agent_hash: meta.userAgent ? hash(meta.userAgent) : ''
        }
      });
      checkin = Array.isArray(result) ? result[0] : result;
      if (!checkin) throw new Error('ATTENDANCE_CHECKIN_EMPTY');
    } catch (err) {
      const mapped = err?.status ? err : rpcError(err);
      await logRejectedScan(actor, parsed, mapped.code || 'SCAN_REJECTED');
      throw mapped;
    }

    // The atomic RPC above is the point at which the scan is safely stored.
    // A later display lookup must not make the client retry an already-saved scan.
    let session = null;
    try {
      const sessions = await db(`itutor_attendance_sessions?id=eq.${encode(parsed.claims.s)}&select=*&limit=1`);
      session = sessions?.[0] || null;
    } catch { /* The saved check-in is still valid. */ }
    const fallbackSession = session || {
      id: parsed.claims.s, attendance_type: parsed.claims.k, title: 'Attendance',
      subject: '', class_name: '', location_hint: '', host_id: '', host_name: '',
      status: 'open', challenge_version: 0, opened_at: new Date(now()).toISOString(),
      created_at: new Date(now()).toISOString()
    };
    return {
      ok: true,
      message: 'Scan saved. A staff member must now confirm that you are physically present.',
      checkin: publicSession(fallbackSession, [checkin]).checkins[0],
      session: publicSession(fallbackSession)
    };
  }

  async function getStatus(actor) {
    ensureActive(actor);
    if (actor.role === 'visitor') throw fail(403, 'Sign in to view attendance.', 'AUTH_REQUIRED');

    let sessions = [];
    let checkins = [];
    if (STAFF_ROLES.has(actor.role)) {
      const hostFilter = actor.role === 'teacher' ? `&host_id=eq.${encode(actor.id)}` : '';
      sessions = await db(`itutor_attendance_sessions?select=*&order=created_at.desc&limit=40${hostFilter}`) || [];
      const ids = sessions.map((item) => item.id);
      if (ids.length) {
        checkins = await db(`itutor_attendance_checkins?session_id=in.(${inFilter(ids)})&select=*&order=scanned_at.desc&limit=300`) || [];
      }
    } else {
      const learnerId = actor.role === 'parent' ? text(actor.linked_student_id, 100) : actor.id;
      if (actor.role === 'parent' && !learnerId) {
        return { serverTime: new Date(now()).toISOString(), learnerId: '', sessions: [] };
      }
      if (actor.role !== 'parent' && actor.role !== 'student') throw fail(403, 'This account cannot view attendance.', 'ATTENDANCE_FORBIDDEN');
      checkins = await db(`itutor_attendance_checkins?learner_id=eq.${encode(learnerId)}&select=*&order=scanned_at.desc&limit=100`) || [];
      const ids = [...new Set(checkins.map((item) => item.session_id))];
      if (ids.length) {
        sessions = await db(`itutor_attendance_sessions?id=in.(${inFilter(ids)})&select=*&order=created_at.desc`) || [];
      }
    }

    const result = sessions.map((session) => publicSession(
      session,
      checkins.filter((item) => item.session_id === session.id)
    ));
    return {
      serverTime: new Date(now()).toISOString(),
      learnerId: actor.role === 'parent' ? text(actor.linked_student_id, 100) : actor.role === 'student' ? actor.id : null,
      sessions: result
    };
  }

  async function decide(actor, checkinId, input = {}) {
    ensureStaff(actor);
    const decision = text(input.decision, 20);
    if (!['confirmed', 'rejected'].includes(decision)) throw fail(400, 'Choose Confirm present or Reject.', 'DECISION_INVALID');
    try {
      const result = await db('rpc/itutor_decide_attendance_checkin', {
        method: 'POST',
        body: {
          p_checkin_id: text(checkinId, 100),
          p_actor_id: actor.id,
          p_decision: decision,
          p_note: text(input.note, 500)
        }
      });
      const checkin = Array.isArray(result) ? result[0] : result;
      return { ok: true, checkin };
    } catch (err) {
      throw rpcError(err);
    }
  }

  async function closeSession(actor, sessionId) {
    ensureStaff(actor);
    try {
      const result = await db('rpc/itutor_close_attendance_session', {
        method: 'POST', body: { p_session_id: text(sessionId, 100), p_actor_id: actor.id }
      });
      const session = Array.isArray(result) ? result[0] : result;
      return { ok: true, session: publicSession(session) };
    } catch (err) {
      throw rpcError(err);
    }
  }

  return {
    configured,
    createSession,
    rotateChallenge,
    scan,
    getStatus,
    decide,
    closeSession
  };
}

export const ATTENDANCE_QR_PREFIX = QR_PREFIX;
export const ATTENDANCE_CHALLENGE_TTL_SECONDS = CHALLENGE_TTL_SECONDS;

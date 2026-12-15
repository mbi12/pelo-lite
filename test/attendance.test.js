import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  createAttendanceService,
  createAttendanceToken,
  verifyAttendanceToken,
  ATTENDANCE_QR_PREFIX
} from '../src/attendanceService.js';
import { authorizeActions } from '../src/authorization.js';

const secret = 'attendance-test-secret-that-is-longer-than-thirty-two-characters';
const now = Date.parse('2026-12-14T12:00:00.000Z');
const env = { ATTENDANCE_QR_SECRET: secret };
const student = { id: 'student-1', name: 'Learner One', role: 'student', status: 'active' };
const teacher = { id: 'teacher-1', name: 'Teacher One', role: 'teacher', status: 'active', subjects: ['Mathematics'] };

function signedToken(overrides = {}) {
  return createAttendanceToken({
    sessionId: 'ats-session-1',
    challengeId: 'atc-challenge-1',
    attendanceType: 'itutor',
    expiresAt: now + 15_000,
    ...overrides
  }, secret);
}

test('attendance tokens are signed, short-lived and reject tampering or expiry', () => {
  const token = signedToken();
  const verified = verifyAttendanceToken(`${ATTENDANCE_QR_PREFIX}${token}`, secret, now);
  assert.equal(verified.claims.s, 'ats-session-1');
  assert.equal(verified.claims.k, 'itutor');
  assert.match(verified.tokenHash, /^[a-f0-9]{64}$/);

  const parts = token.split('.');
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  claims.s = 'ats-copied-and-changed';
  const tampered = `ita1.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.${parts[2]}`;
  assert.throws(() => verifyAttendanceToken(tampered, secret, now), { status: 400, code: 'QR_SIGNATURE_INVALID' });
  assert.throws(() => verifyAttendanceToken(token, secret, now + 15_000), { status: 410, code: 'QR_EXPIRED' });
});

test('only staff can create sessions and teachers remain limited to assigned subjects', async () => {
  let calls = 0;
  const service = createAttendanceService({ db: async () => { calls += 1; }, env, now: () => now });
  await assert.rejects(
    service.createSession(student, { attendanceType: 'school', title: 'Morning school', subject: 'Mathematics' }),
    { status: 403, code: 'STAFF_REQUIRED' }
  );
  await assert.rejects(
    service.createSession(teacher, { attendanceType: 'school', title: 'English class', subject: 'English' }),
    { status: 403, code: 'SUBJECT_FORBIDDEN' }
  );
  assert.equal(calls, 0);
});

test('normal-school sessions create a database row and a verifiable rotating QR', async () => {
  let savedSession;
  let selectedTokenHash = '';
  let sequence = 0;
  const db = async (path, options = {}) => {
    if (path === 'itutor_attendance_sessions' && options.method === 'POST') {
      savedSession = {
        ...options.body,
        challenge_version: 0,
        current_challenge_id: null,
        created_at: new Date(now).toISOString()
      };
      return [savedSession];
    }
    if (path === 'itutor_attendance_events') return null;
    if (path.startsWith('itutor_attendance_sessions?id=eq.')) return [savedSession];
    if (path === 'rpc/itutor_rotate_attendance_challenge') {
      selectedTokenHash = options.body.p_token_hash;
      return [{
        id: options.body.p_challenge_id,
        session_id: options.body.p_session_id,
        version: 1,
        issued_at: new Date(now).toISOString(),
        expires_at: options.body.p_expires_at
      }];
    }
    if (path.startsWith('itutor_attendance_challenges?id=eq.')) return [{ token_hash: selectedTokenHash }];
    throw new Error(`Unexpected path: ${path}`);
  };
  const service = createAttendanceService({
    db, env, now: () => now,
    uuid: () => `uuid-${++sequence}`
  });
  const result = await service.createSession(teacher, {
    attendanceType: 'school', title: 'Form 4 morning register', subject: 'Mathematics', className: 'Form 4A'
  });

  assert.equal(result.session.attendance_type, 'school');
  assert.equal(result.challenge.version, 1);
  assert.match(result.challenge.imageDataUrl, /^data:image\/png;base64,/);
  const verified = verifyAttendanceToken(result.challenge.qrValue, secret, now);
  assert.equal(verified.claims.k, 'school');
  assert.equal(verified.tokenHash, selectedTokenHash);
});

test('scan identity comes only from the signed-in learner and replay is rejected', async () => {
  const token = signedToken();
  let recordBody;
  let attempt = 0;
  const db = async (path, options = {}) => {
    if (path === 'rpc/itutor_record_attendance_checkin') {
      attempt += 1;
      recordBody = options.body;
      if (attempt > 1) throw new Error('ATTENDANCE_ALREADY_CHECKED_IN');
      return [{
        id: options.body.p_checkin_id,
        session_id: options.body.p_session_id,
        learner_id: options.body.p_learner_id,
        learner_name: 'Learner One',
        status: 'pending',
        scanned_at: new Date(now).toISOString()
      }];
    }
    if (path.startsWith('itutor_attendance_sessions?id=eq.')) {
      return [{
        id: 'ats-session-1', attendance_type: 'itutor', title: 'Math lesson', subject: 'Mathematics',
        class_name: '', location_hint: '', host_id: 'teacher-1', host_name: 'Teacher One', status: 'open',
        challenge_version: 1, opened_at: new Date(now).toISOString(), created_at: new Date(now).toISOString()
      }];
    }
    if (path === 'itutor_attendance_events') return null;
    throw new Error(`Unexpected path: ${path}`);
  };
  const service = createAttendanceService({ db, env, now: () => now, uuid: () => `id-${attempt + 1}` });
  const result = await service.scan(student, token, { ip: '192.0.2.5', userAgent: 'test' });
  assert.equal(result.checkin.status, 'pending');
  assert.equal(recordBody.p_learner_id, 'student-1');
  assert.equal(recordBody.p_session_id, 'ats-session-1');
  assert.match(recordBody.p_ip_hash, /^[a-f0-9]{64}$/);

  await assert.rejects(service.scan(student, token), { status: 409, code: 'ALREADY_CHECKED_IN' });
});

test('superseded QR errors are safe and parent status is scoped to the linked learner', async () => {
  const token = signedToken();
  const rejecting = createAttendanceService({
    db: async (path) => {
      if (path === 'rpc/itutor_record_attendance_checkin') throw new Error('ATTENDANCE_QR_SUPERSEDED');
      if (path === 'itutor_attendance_events') return null;
      throw new Error(`Unexpected path: ${path}`);
    },
    env,
    now: () => now,
    uuid: () => 'event-1'
  });
  await assert.rejects(rejecting.scan(student, token), { status: 409, code: 'QR_SUPERSEDED' });

  const paths = [];
  const parentService = createAttendanceService({
    db: async (path) => {
      paths.push(path);
      if (path.includes('itutor_attendance_checkins?learner_id=eq.student-1')) {
        return [{ id: 'ati-1', session_id: 'ats-session-1', learner_id: 'student-1', learner_name: 'Learner One', status: 'confirmed', scanned_at: new Date(now).toISOString() }];
      }
      if (path.includes('itutor_attendance_sessions?id=in.')) {
        return [{ id: 'ats-session-1', attendance_type: 'school', title: 'School day', subject: '', class_name: '', location_hint: '', host_id: 'teacher-1', host_name: 'Teacher One', status: 'closed', challenge_version: 2, opened_at: new Date(now).toISOString(), created_at: new Date(now).toISOString() }];
      }
      throw new Error(`Unexpected path: ${path}`);
    },
    env,
    now: () => now
  });
  const status = await parentService.getStatus({ id: 'parent-1', role: 'parent', status: 'active', linked_student_id: 'student-1' });
  assert.equal(status.learnerId, 'student-1');
  assert.equal(status.sessions[0].checkins[0].learner_id, 'student-1');
  assert.ok(paths.every((path) => !path.includes('student-2')));
});

test('database migration enforces one learner check-in and retains an append-only audit trail', async () => {
  const migration = await readFile(new URL('../supabase/migrations/20261214064600_secure_qr_attendance.sql', import.meta.url), 'utf8');
  assert.match(migration, /unique \(session_id, learner_id\)/i);
  assert.match(migration, /ATTENDANCE_QR_SUPERSEDED/);
  assert.match(migration, /ATTENDANCE_QR_EXPIRED/);
  assert.match(migration, /create table if not exists public\.itutor_attendance_events/i);
  assert.match(migration, /'scan_accepted'/);
  assert.match(migration, /'scan_rejected'/);
  assert.match(migration, /'presence_confirmed'/);
  assert.match(migration, /revoke all on table public\.itutor_attendance_checkins from anon, authenticated/i);
  const auditLock = await readFile(new URL('../supabase/migrations/20261214064816_lock_qr_attendance_audit.sql', import.meta.url), 'utf8');
  assert.match(auditLock, /revoke update, delete, truncate .* from service_role/i);
  assert.match(auditLock, /grant select, insert .* to service_role/i);
  const leastPrivilege = await readFile(new URL('../supabase/migrations/20261214064912_least_privilege_qr_attendance.sql', import.meta.url), 'utf8');
  assert.match(leastPrivilege, /revoke all on table public\.itutor_attendance_checkins from service_role/i);
  assert.match(leastPrivilege, /grant select on table public\.itutor_attendance_checkins to service_role/i);
});

test('QR-mirrored legacy attendance cannot be silently edited through generic sync', () => {
  const snapshot = {
    attendance: [{ id: 'qr-ati-1', source: 'qr', subject: 'Mathematics' }],
    profiles: [], assignments: [], submissions: [], notes: [], quizzes: [], flashcards: []
  };
  assert.throws(
    () => authorizeActions(teacher, [{ type: 'UPSERT_ATTENDANCE', payload: { id: 'qr-ati-1', status: 'absent', subject: 'Mathematics' } }], snapshot),
    { status: 403 }
  );
  assert.throws(
    () => authorizeActions(teacher, [{ type: 'DELETE_ATTENDANCE', payload: { id: 'qr-ati-1' } }], snapshot),
    { status: 403 }
  );
});

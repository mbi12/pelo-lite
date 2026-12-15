import bcrypt from 'bcryptjs';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  sbFetch,
  getBackendMode,
  findProfilesForLogin,
  getProfileById,
  setProfilePasswordHash,
  upsertProfileSecure
} from './syncBackend.js';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const localSessions = new Map();

export const authError = (status, message) => Object.assign(new Error(message), { status });
export const hashToken = (value) => createHash('sha256').update(String(value || '')).digest('hex');

function equalSecrets(left, right) {
  const leftHash = Buffer.from(hashToken(left));
  const rightHash = Buffer.from(hashToken(right));
  return timingSafeEqual(leftHash, rightHash);
}

export function sanitizeProfile(profile, { includePrivate = true } = {}) {
  if (!profile) return null;
  const safe = { ...profile };
  delete safe.pin;
  delete safe.pin_hash;
  delete safe.password_changed_at;
  if (!includePrivate) {
    delete safe.email;
    delete safe.phone;
    delete safe.notes;
    delete safe.subject_notes;
    delete safe.linked_student_id;
    delete safe.selected_plan;
    delete safe.must_change_password;
  }
  return safe;
}

export function validateNewPassword(password) {
  const value = String(password || '');
  if (value.length < 8) throw authError(400, 'Use at least 8 characters for your password.');
  if (value.length > 128) throw authError(400, 'Password is too long.');
  if (/^(password|12345678|qwerty123|11111111)$/i.test(value)) {
    throw authError(400, 'Choose a less common password.');
  }
  return value;
}

async function verifyProfilePassword(profile, password) {
  const localBootstrap = process.env.ITUTOR_LOCAL_ADMIN_PASSWORD;
  if (localBootstrap && profile?.role === 'admin' && equalSecrets(localBootstrap, password)) return true;
  if (profile?.pin_hash) return bcrypt.compare(String(password || ''), profile.pin_hash);
  if (typeof profile?.pin === 'string' && profile.pin && profile.pin !== '__secured__') {
    return equalSecrets(profile.pin, password);
  }
  return false;
}

async function createSession(profile, request = {}) {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const record = {
    token_hash: tokenHash,
    user_id: profile.id,
    expires_at: expiresAt,
    user_agent: String(request.userAgent || '').slice(0, 240),
    ip_hash: request.ip ? hashToken(request.ip) : ''
  };
  const mode = await getBackendMode();
  if (mode === 'supabase') {
    await sbFetch('itutor_v2_sessions', {
      method: 'POST',
      prefer: 'return=minimal',
      body: record
    });
  } else {
    localSessions.set(tokenHash, { ...record, revoked_at: null });
  }
  return { token, expiresAt };
}

async function revokeTokenHash(tokenHash) {
  const mode = await getBackendMode();
  if (mode === 'supabase') {
    await sbFetch(`itutor_v2_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: { revoked_at: new Date().toISOString() }
    });
  } else if (localSessions.has(tokenHash)) {
    localSessions.get(tokenHash).revoked_at = new Date().toISOString();
  }
}

export async function revokeUserSessions(userId) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return;
  const mode = await getBackendMode();
  if (mode === 'supabase') {
    await sbFetch(`itutor_v2_sessions?user_id=eq.${encodeURIComponent(cleanId)}&revoked_at=is.null`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: { revoked_at: new Date().toISOString() }
    });
  } else {
    for (const record of localSessions.values()) {
      if (record.user_id === cleanId) record.revoked_at = new Date().toISOString();
    }
  }
}

export async function authenticateToken(token) {
  const raw = String(token || '').trim();
  if (!raw || raw.length > 256) return null;
  const tokenHash = hashToken(raw);
  const mode = await getBackendMode();
  let session;
  if (mode === 'supabase') {
    const rows = await sbFetch(
      `itutor_v2_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}&select=user_id,expires_at,revoked_at&limit=1`
    );
    session = rows?.[0];
  } else {
    session = localSessions.get(tokenHash);
  }
  if (!session || session.revoked_at || Date.parse(session.expires_at) <= Date.now()) return null;
  const profile = await getProfileById(session.user_id);
  if (!profile || profile.status !== 'active') return null;
  return sanitizeProfile(profile);
}

export function readBearerToken(req) {
  const header = String(req.headers.authorization || '');
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

export async function authenticateRequest(req) {
  return authenticateToken(readBearerToken(req));
}

export async function login(identifier, password, request = {}) {
  const cleanIdentifier = String(identifier || '').trim();
  const cleanPassword = String(password || '');
  if (!cleanIdentifier || !cleanPassword || cleanPassword.length > 128) {
    throw authError(401, 'Incorrect account details.');
  }
  const candidates = await findProfilesForLogin(cleanIdentifier);
  let profile = null;
  for (const candidate of candidates) {
    if (await verifyProfilePassword(candidate, cleanPassword)) {
      profile = candidate;
      break;
    }
  }
  if (!profile) throw authError(401, 'Incorrect account details.');
  if (profile.status === 'pending') throw authError(403, 'Your application is still awaiting Admissions approval.');
  if (profile.status !== 'active') throw authError(403, `This account is currently ${profile.status}. Please contact Admissions.`);

  if (!profile.pin_hash) {
    const upgradedHash = await bcrypt.hash(cleanPassword, 12);
    await setProfilePasswordHash(profile.id, upgradedHash, { mustChangePassword: cleanPassword.length < 8 });
    profile = (await getProfileById(profile.id)) || profile;
  }

  const session = await createSession(profile, request);
  return { ...session, profile: sanitizeProfile(profile) };
}

export async function logout(token) {
  const raw = String(token || '').trim();
  if (!raw) return;
  await revokeTokenHash(hashToken(raw));
}

export async function registerApplication(input) {
  const password = validateNewPassword(input.password);
  const name = String(input.name || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const phone = String(input.phone || '').trim();
  const role = ['student', 'parent', 'teacher'].includes(input.role) ? input.role : 'student';
  if (!name || !email || !phone) throw authError(400, 'Name, email and phone number are required.');
  const existing = await findProfilesForLogin(email);
  if (existing.length) throw authError(409, 'An account with this email already exists. Please sign in or contact Admissions.');

  const profile = {
    id: `acc-${Date.now()}-${randomBytes(3).toString('hex')}`,
    name,
    role,
    subtitle: String(input.subtitle || `${input.grade || ''} · ${role}`).trim(),
    grade: String(input.grade || '').trim(),
    email,
    phone,
    status: 'pending',
    subjects: Array.isArray(input.subjects) ? input.subjects.map(String).filter(Boolean).slice(0, 20) : [],
    selected_plan: String(input.selected_plan || '').trim(),
    // Parent-child links are assigned only after Admissions verifies the relationship.
    linked_student_id: '',
    notes: String(input.notes || 'Applied via in-app registration.').trim().slice(0, 1000),
    avatar: '',
    subject_notes: {},
    must_change_password: false
  };
  const passwordHash = await bcrypt.hash(password, 12);
  const saved = await upsertProfileSecure(profile, passwordHash);
  return sanitizeProfile(saved || profile);
}

export async function setAccountPassword(actor, userId, password, { currentPassword = '', newProfile = null } = {}) {
  const cleanPassword = validateNewPassword(password);
  let target = await getProfileById(userId);
  const isPrivileged = ['admin', 'admissions'].includes(actor?.role);
  if (
    actor?.role === 'admissions' &&
    ['admin', 'admissions'].includes(target?.role || newProfile?.role)
  ) {
    throw authError(403, 'Only an administrator can manage privileged staff passwords.');
  }
  if (!target && isPrivileged && newProfile && String(newProfile.id || '') === String(userId || '')) {
    target = {
      ...newProfile,
      id: String(userId || '').trim(),
      name: String(newProfile.name || '').trim(),
      role: ['student', 'parent', 'teacher', 'admissions', 'admin'].includes(newProfile.role) ? newProfile.role : 'student',
      status: ['active', 'pending', 'suspended', 'declined'].includes(newProfile.status) ? newProfile.status : 'active',
      subjects: Array.isArray(newProfile.subjects) ? newProfile.subjects : [],
      must_change_password: true
    };
    if (!target.id || !target.name) throw authError(400, 'Account details are incomplete.');
    const passwordHash = await bcrypt.hash(cleanPassword, 12);
    await upsertProfileSecure(target, passwordHash);
    return null;
  }
  if (!target) throw authError(404, 'Account not found.');
  const isSelf = actor?.id === target.id;
  if (!isPrivileged && !isSelf) throw authError(403, 'You cannot change this account password.');
  if (isSelf && !(await verifyProfilePassword(target, currentPassword))) {
    throw authError(401, 'Current password is incorrect.');
  }
  const passwordHash = await bcrypt.hash(cleanPassword, 12);
  await setProfilePasswordHash(target.id, passwordHash, { mustChangePassword: !isSelf });
  await revokeUserSessions(target.id);
  return isSelf ? createSession((await getProfileById(target.id)) || target) : null;
}

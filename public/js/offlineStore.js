import { apiFetch, resolveApiUrl, getAuthToken, setAuthToken } from './nativeRuntime.js';
import { createDefaultSnapshot, SUBJECT_LIST } from './defaultSeed.js';

const VAULT_KEY = 'itutor_offline_vault_v9';
const PERSONAL_KEY = 'itutor_personal_study_v4';
const OUTBOX_KEY = 'itutor_offline_outbox_v9';
const OUTBOX_OWNER_KEY = 'itutor_offline_outbox_owner_v1';
const SESSION_KEY = 'itutor_session_v4';

const IDB_NAME = 'itutor_media_idb_v1';
const IDB_STORE = 'blobs';

export { SUBJECT_LIST };

function normalizeQuiz(q) {
  const ci = Number(q.correct_index ?? q.correctIndex ?? 0);
  return { ...q, correct_index: ci, correctIndex: ci };
}

function sanitizeDirectoryProfiles(profiles = []) {
  return (Array.isArray(profiles) ? profiles : [])
    .filter((profile) => profile && profile.status === 'active' && profile.role !== 'visitor' && String(profile.id || '').trim())
    .map((profile) => ({
      id: String(profile.id),
      name: String(profile.name || 'Unnamed account'),
      role: String(profile.role || 'student'),
      status: 'active',
      avatar: typeof profile.avatar === 'string' ? profile.avatar : '',
      ...(profile.last_seen_at ? { last_seen_at: String(profile.last_seen_at) } : {})
    }));
}

function upsertInArray(arr, item, prepend = false) {
  const idx = arr.findIndex((x) => x.id === item.id);
  if (idx >= 0) {
    arr[idx] = { ...arr[idx], ...item };
  } else if (prepend) {
    arr.unshift(item);
  } else {
    arr.push(item);
  }
}

/* ==========================================================================
   INDEXEDDB OFFLINE MEDIA VAULT (PHOTOS, PDFS & VIDEOS UP TO 50MB+)
   ========================================================================== */

function openMediaDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLocalMediaBlob(id, blob, meta = {}) {
  try {
    const db = await openMediaDb();
    if (!db) return false;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({
        id,
        blob,
        mime: meta.mime || blob.type || 'application/octet-stream',
        name: meta.name || 'attachment',
        sourceUrl: meta.sourceUrl || '',
        declaredSize: Number(meta.declaredSize || blob.size || 0),
        savedAt: Date.now()
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

export async function getLocalMediaBlob(id) {
  try {
    const db = await openMediaDb();
    if (!db || !id) return null;
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export function detectAttachmentKind(name = '', mime = '') {
  const m = String(mime || '').toLowerCase();
  const n = String(name || '').toLowerCase();
  if (m === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  if (m.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogg|ogv)$/i.test(n)) return 'video';
  if (m.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|svg|bmp|heic)$/i.test(n)) return 'image';
  return 'file';
}

export function formatBytes(bytes = 0) {
  const n = Number(bytes || 0);
  if (!n || n < 1024) return `${Math.max(1, n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

async function createImageThumbDataUrl(file) {
  try {
    if (typeof document === 'undefined' || !file.type.startsWith('image/')) return '';
    if (file.type === 'image/svg+xml' && file.size < 32000) {
      return await new Promise((res) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result || ''));
        r.onerror = () => res('');
        r.readAsDataURL(file);
      });
    }
    const bitmapUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = bitmapUrl;
      });
      const maxDim = 260;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.68);
    } finally {
      URL.revokeObjectURL(bitmapUrl);
    }
  } catch {
    return '';
  }
}

async function uploadBlobToCloud(blob, fileName, contentType) {
  // 1. Try direct signed upload to Supabase Storage (supports up to 50MB Videos, PDFs & Photos on Vercel!)
  const signRes = await apiFetch('/api/upload-sign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, contentType })
  });

  if (signRes.ok) {
    const target = await signRes.json();
    if (target.mode === 'supabase' && target.signedUrl && target.publicUrl) {
      const putRes = await apiFetch(target.signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': contentType, 'x-upsert': 'true' },
        body: blob
      });
      if (putRes.ok) {
        return target.publicUrl;
      }
    }
  }

  // 2. Fallback to direct /api/upload endpoint
  const upRes = await apiFetch(`/api/upload?name=${encodeURIComponent(fileName)}`, {
    method: 'POST',
    headers: {
      'Content-Type': contentType,
      'X-File-Name': encodeURIComponent(fileName)
    },
    body: blob
  });
  if (!upRes.ok) throw new Error(`Upload HTTP ${upRes.status}`);
  const data = await upRes.json();
  return data.url || '';
}

export async function uploadAndCacheMediaFile(file, { simulateOffline = false } = {}) {
  const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const mime = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream');
  const kind = detectAttachmentKind(file.name, mime);

  await saveLocalMediaBlob(id, file, { mime, name: file.name });
  const thumbUrl = kind === 'image' ? await createImageThumbDataUrl(file) : '';

  const offline = simulateOffline || (typeof navigator !== 'undefined' && navigator.onLine === false);
  if (!offline) {
    try {
      const cloudUrl = await uploadBlobToCloud(file, file.name, mime);
      if (cloudUrl) {
        return {
          id,
          name: file.name,
          kind,
          mime,
          size: file.size || 0,
          url: cloudUrl,
          thumbUrl,
          pendingUpload: false
        };
      }
    } catch {
      // Queue for auto-upload when connection stabilizes
    }
  }

  return {
    id,
    name: file.name,
    kind,
    mime,
    size: file.size || 0,
    url: thumbUrl || '',
    thumbUrl,
    pendingUpload: true
  };
}

export function isCachedAttachmentCurrent(att, cached) {
  if (!cached?.blob) return false;

  const expectedSize = Number(att?.size || 0);
  const cachedSize = Number(cached.blob.size || cached.declaredSize || 0);
  if (expectedSize > 0 && cachedSize > 0 && expectedSize !== cachedSize) return false;

  const expectedUrl = String(att?.url || '');
  const cachedUrl = String(cached.sourceUrl || '');
  if (expectedUrl && cachedUrl && expectedUrl !== cachedUrl) return false;

  return true;
}

export async function resolveAttachmentSource(att) {
  if (!att) return null;
  const kind = att.kind || detectAttachmentKind(att.name, att.mime);

  // 1. Check local IndexedDB first, but reject a stale blob when an attachment
  // was replaced while retaining its logical flyer/message identity.
  const cached = await getLocalMediaBlob(att.id);
  if (isCachedAttachmentCurrent(att, cached)) {
    const objectUrl = URL.createObjectURL(cached.blob);
    const arrayBuffer = kind === 'pdf' ? await cached.blob.arrayBuffer() : null;
    return {
      objectUrl,
      arrayBuffer,
      revokeAfterClose: true,
      kind,
      mime: cached.mime || att.mime || '',
      name: att.name || 'Attachment'
    };
  }

  // 2. Fetch from URL (/samples/..., Supabase Storage URL, /api/media/..., or data: URL) and cache in IndexedDB
  if (att.url) {
    try {
      const res = await apiFetch(att.url);
      if (res.ok) {
        const blob = await res.blob();
        if (att.id) {
          await saveLocalMediaBlob(att.id, blob, {
            mime: att.mime || blob.type,
            name: att.name,
            sourceUrl: att.url,
            declaredSize: att.size || blob.size
          });
        }
        const objectUrl = URL.createObjectURL(blob);
        const arrayBuffer = kind === 'pdf' ? await blob.arrayBuffer() : null;
        return {
          objectUrl,
          arrayBuffer,
          revokeAfterClose: true,
          kind,
          mime: att.mime || blob.type || '',
          name: att.name || 'Attachment'
        };
      }
    } catch {
      // Fallback to direct URL if CORS/fetch restricted
    }
    return {
      objectUrl: resolveApiUrl(att.url),
      arrayBuffer: null,
      revokeAfterClose: false,
      kind,
      mime: att.mime || '',
      name: att.name || 'Attachment'
    };
  }

  return null;
}

/* ==========================================================================
   VAULT, PERSONAL STATE & SYNC ENGINE
   ========================================================================== */

function createDefaultPersonalState() {
  return {
    dailyGoalTarget: 4,
    dailyCompleted: 2,
    streakDays: 5,
    focusMinutesToday: 25,
    subjectConfidence: {
      Mathematics: 78,
      'Physical Sciences': 72,
      Accounting: 85,
      'Life Sciences': 80,
      English: 76
    },
    masteredCardIds: ['fc-1', 'fc-4', 'fc-5', 'fc-6'],
    bookmarkedNoteIds: ['note-trig', 'note-newton'],
    assignmentDrafts: {},
    chatPreferencesByUser: {},
    scratchpad: 'sin(2x) = 2 sin x cos x\ncos(2x) = 1 - 2sin²x\nRemember to convert cm³ ÷ 1000 = dm³!',
    tasks: [
      { id: 'tk-1', title: 'Complete Trig Remote Worksheet 4', subject: 'Mathematics', done: false },
      { id: 'tk-2', title: 'Flip unmastered Mechanics Flashcards', subject: 'Physical Sciences', done: false },
      { id: 'tk-3', title: 'Review Year-End Adjustments Note', subject: 'Accounting', done: true },
      { id: 'tk-4', title: '25m Offline Focus Sprint', subject: 'Mathematics', done: true }
    ],
    exams: [
      { id: 'ex-1', title: 'Mathematics Paper 2', subject: 'Mathematics', daysAway: 12 },
      { id: 'ex-2', title: 'Physical Sciences Paper 1', subject: 'Physical Sciences', daysAway: 16 },
      { id: 'ex-3', title: 'Accounting Final', subject: 'Accounting', daysAway: 21 }
    ]
  };
}

export function loadVault() {
  const seed = createDefaultSnapshot();
  try {
    const raw = localStorage.getItem(VAULT_KEY);
    if (!raw) {
      const fresh = {
        ...seed,
        directoryProfiles: sanitizeDirectoryProfiles(seed.profiles),
        lastDownloadedAt: new Date().toISOString()
      };
      saveVault(fresh);
      return fresh;
    }
    const parsed = JSON.parse(raw);
    const profiles = Array.isArray(parsed.profiles) ? parsed.profiles : seed.profiles;
    return {
      ...seed,
      ...parsed,
      profiles,
      directoryProfiles: sanitizeDirectoryProfiles(
        Array.isArray(parsed.directoryProfiles) ? parsed.directoryProfiles : profiles
      ),
      notes: Array.isArray(parsed.notes) ? parsed.notes : seed.notes,
      quizzes: (Array.isArray(parsed.quizzes) ? parsed.quizzes : seed.quizzes).map(normalizeQuiz),
      flashcards: Array.isArray(parsed.flashcards) ? parsed.flashcards : seed.flashcards,
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : seed.attendance,
      tuitionInfo: {
        ...seed.tuitionInfo,
        ...(parsed.tuitionInfo || {})
      }
    };
  } catch {
    return { ...seed, lastDownloadedAt: new Date().toISOString() };
  }
}

export function saveVault(vault) {
  try {
    localStorage.setItem(VAULT_KEY, JSON.stringify(vault));
  } catch {
    // Ignore quota errors (binary blobs live in IndexedDB)
  }
}

export async function clearPrivateWorkspace(vault = loadVault(), { preserveOutbox = false } = {}) {
  lastSyncEtag = '';
  lastSyncEtagUid = null;
  const seed = createDefaultSnapshot();
  const publicVault = {
    profiles: [], directoryProfiles: [], timetables: [], assignments: [], submissions: [], attendance: [], notes: [], quizzes: [],
    flashcards: [], rooms: [], messages: [], broadcasts: [], enquiries: [],
    tuitionInfo: { ...seed.tuitionInfo, ...(vault.tuitionInfo || {}) },
    lastDownloadedAt: vault.lastDownloadedAt || new Date().toISOString()
  };
  saveVault(publicVault);
  savePersonal(createDefaultPersonalState());
  if (!preserveOutbox) saveOutbox([]);
  if (!preserveOutbox) {
    try {
      if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase(IDB_NAME);
    } catch { /* Private media cleanup is best effort. */ }
  }
  return publicVault;
}

export function loadPersonal() {
  const def = createDefaultPersonalState();
  try {
    const raw = localStorage.getItem(PERSONAL_KEY);
    if (!raw) {
      savePersonal(def);
      return def;
    }
    const parsed = JSON.parse(raw);
    return {
      ...def,
      ...parsed,
      subjectConfidence: { ...def.subjectConfidence, ...(parsed.subjectConfidence || {}) },
      masteredCardIds: Array.isArray(parsed.masteredCardIds) ? parsed.masteredCardIds : def.masteredCardIds,
      assignmentDrafts: parsed.assignmentDrafts || {},
      chatPreferencesByUser:
        parsed.chatPreferencesByUser && typeof parsed.chatPreferencesByUser === 'object' && !Array.isArray(parsed.chatPreferencesByUser)
          ? parsed.chatPreferencesByUser
          : {}
    };
  } catch {
    return def;
  }
}

export function savePersonal(personal) {
  try {
    localStorage.setItem(PERSONAL_KEY, JSON.stringify(personal));
  } catch {
    // Ignore
  }
}

// Used by explicit restore: unlike savePersonal, report quota/storage failures.
export function savePersonalChecked(personal) {
  const serialized = JSON.stringify(personal);
  localStorage.setItem(PERSONAL_KEY, serialized);
}

export function getOverallConfidence(personal) {
  const vals = Object.values(personal.subjectConfidence || {});
  if (!vals.length) return 78;
  return Math.round(vals.reduce((a, b) => a + Number(b || 0), 0) / vals.length);
}

export function getWeakestSubject(personal) {
  let weakest = 'Physical Sciences';
  let min = 101;
  for (const [sub, val] of Object.entries(personal.subjectConfidence || {})) {
    if (Number(val) < min) {
      min = Number(val);
      weakest = sub;
    }
  }
  return { subject: weakest, score: min };
}

export function loadOutbox() {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveOutbox(queue) {
  try {
    const next = Array.isArray(queue) ? queue : [];
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(next));
    if (!next.length) {
      localStorage.removeItem(OUTBOX_OWNER_KEY);
    } else if (!localStorage.getItem(OUTBOX_OWNER_KEY)) {
      const ownerId = String(loadSession().currentUserId || '');
      if (ownerId && ownerId !== 'visitor') localStorage.setItem(OUTBOX_OWNER_KEY, ownerId);
    }
  } catch {
    // Ignore
  }
}

export function prepareOutboxForUser(userId) {
  const queue = loadOutbox();
  if (!queue.length) return 0;
  const cleanUserId = String(userId || '').trim();
  let ownerId = '';
  try { ownerId = localStorage.getItem(OUTBOX_OWNER_KEY) || ''; } catch { /* Ignore blocked storage. */ }
  if (!cleanUserId || ownerId !== cleanUserId) {
    const discarded = queue.length;
    saveOutbox([]);
    try {
      if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase(IDB_NAME);
    } catch { /* Unowned private media cleanup is best effort. */ }
    return discarded;
  }
  return 0;
}

export function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) {
      return {
        currentUserId: null,
        theme: 'system',
        simulateOffline: false
      };
    }
    return JSON.parse(raw);
  } catch {
    return {
      currentUserId: null,
      theme: 'system',
      simulateOffline: false
    };
  }
}

export function saveSession(session) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore
  }
}

async function readApiResult(response, fallbackMessage) {
  let data = {};
  try { data = await response.json(); } catch { /* The server may be temporarily unavailable. */ }
  if (!response.ok) throw new Error(data.error || fallbackMessage);
  return data;
}

export async function loginAccount(identifier, password) {
  const response = await apiFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
    cache: 'no-store'
  });
  const result = await readApiResult(response, 'Could not sign in. Please try again.');
  setAuthToken(result.token);
  return result;
}

export async function submitPublicEnquiry(enquiry) {
  const response = await apiFetch('/api/enquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(enquiry),
    cache: 'no-store'
  });
  return readApiResult(response, 'Could not send this enquiry. Please try again.');
}

export async function registerAccountApplication(application) {
  const response = await apiFetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(application),
    cache: 'no-store'
  });
  return readApiResult(response, 'Could not submit this application. Please try again.');
}

export async function changeAccountPassword(currentPassword, newPassword) {
  const response = await apiFetch('/api/auth/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
    cache: 'no-store'
  });
  const result = await readApiResult(response, 'Could not change the password.');
  if (result.token) setAuthToken(result.token);
  return result;
}

export async function resetAccountPassword(userId, newPassword, profile = null) {
  const response = await apiFetch('/api/auth/admin/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, newPassword, ...(profile ? { profile } : {}) }),
    cache: 'no-store'
  });
  return readApiResult(response, 'Could not reset the password.');
}

export async function logoutAccount() {
  if (getAuthToken()) {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', cache: 'no-store' });
    } catch { /* Local sign-out must still work without a connection. */ }
  }
  setAuthToken('');
}

export function hasSecureSession() {
  return Boolean(getAuthToken());
}

export function applyActionToVault(vault, action) {
  const p = action.payload || {};

  switch (action.type) {
    case 'UPSERT_ACCOUNT':
      vault.profiles = vault.profiles || [];
      upsertInArray(vault.profiles, p, false);
      break;
    case 'DELETE_ACCOUNT':
      vault.profiles = (vault.profiles || []).filter((u) => u.id !== p.id);
      break;
    case 'ADD_TIMETABLE':
    case 'UPSERT_TIMETABLE':
      vault.timetables = vault.timetables || [];
      upsertInArray(vault.timetables, p, false);
      break;
    case 'DELETE_TIMETABLE':
      vault.timetables = (vault.timetables || []).filter((t) => t.id !== p.id);
      break;
    case 'CREATE_ASSIGNMENT':
    case 'UPSERT_ASSIGNMENT':
      vault.assignments = vault.assignments || [];
      upsertInArray(vault.assignments, p, true);
      break;
    case 'DELETE_ASSIGNMENT':
      vault.assignments = (vault.assignments || []).filter((a) => a.id !== p.id);
      vault.submissions = (vault.submissions || []).filter((s) => s.assignment_id !== p.id);
      break;
    case 'SUBMIT_ASSIGNMENT':
    case 'UPSERT_SUBMISSION': {
      vault.submissions = vault.submissions || [];
      const idx = vault.submissions.findIndex(
        (s) => s.id === p.id || (s.assignment_id === p.assignment_id && s.student_id === p.student_id)
      );
      if (idx >= 0) vault.submissions[idx] = { ...vault.submissions[idx], ...p };
      else vault.submissions.unshift(p);
      break;
    }
    case 'GRADE_SUBMISSION': {
      const sub = (vault.submissions || []).find((s) => s.id === p.id);
      if (sub) {
        sub.status = 'graded';
        sub.marks_awarded = Number(p.marks_awarded ?? 0);
        sub.teacher_feedback = p.teacher_feedback || '';
      }
      break;
    }
    case 'DELETE_SUBMISSION':
      vault.submissions = (vault.submissions || []).filter((s) => s.id !== p.id);
      break;
    case 'LOG_ATTENDANCE':
    case 'UPSERT_ATTENDANCE':
      vault.attendance = vault.attendance || [];
      upsertInArray(vault.attendance, p, true);
      break;
    case 'DELETE_ATTENDANCE':
      vault.attendance = (vault.attendance || []).filter((a) => a.id !== p.id);
      break;
    case 'ADD_STUDY_NOTE':
    case 'UPSERT_STUDY_NOTE':
      vault.notes = vault.notes || [];
      upsertInArray(vault.notes, p, true);
      break;
    case 'DELETE_STUDY_NOTE':
      vault.notes = (vault.notes || []).filter((n) => n.id !== p.id);
      break;
    case 'UPSERT_QUIZ':
      vault.quizzes = vault.quizzes || [];
      upsertInArray(vault.quizzes, normalizeQuiz(p), false);
      break;
    case 'DELETE_QUIZ':
      vault.quizzes = (vault.quizzes || []).filter((q) => q.id !== p.id);
      break;
    case 'UPSERT_FLASHCARD':
      vault.flashcards = vault.flashcards || [];
      upsertInArray(vault.flashcards, p, false);
      break;
    case 'DELETE_FLASHCARD':
      vault.flashcards = (vault.flashcards || []).filter((f) => f.id !== p.id);
      break;
    case 'CREATE_STUDY_GROUP':
    case 'UPSERT_ROOM':
      vault.rooms = vault.rooms || [];
      upsertInArray(vault.rooms, p, true);
      break;
    case 'DELETE_ROOM':
      vault.rooms = (vault.rooms || []).filter((r) => r.id !== p.id);
      vault.messages = (vault.messages || []).filter((m) => m.room_id !== p.id);
      break;
    case 'MUTE_ROOM':
    case 'LEAVE_ROOM': {
      const room = (vault.rooms || []).find((item) => item.id === p.id);
      if (!room) break;
      const field = action.type === 'MUTE_ROOM' ? 'muted_user_ids' : 'left_user_ids';
      const userId = String(p.user_id || '');
      const ids = new Set(Array.isArray(room[field]) ? room[field].map(String) : []);
      if (userId) {
        if (action.type === 'MUTE_ROOM') {
          if (p.muted) ids.add(userId);
          else ids.delete(userId);
          room.muted_for_actor = Boolean(p.muted);
        } else {
          ids.add(userId);
          room.left_for_actor = true;
        }
      }
      room[field] = [...ids];
      break;
    }
    case 'SEND_MESSAGE':
    case 'UPSERT_MESSAGE': {
      vault.messages = vault.messages || [];
      upsertInArray(vault.messages, p, false);
      if (action.type === 'SEND_MESSAGE' && p.sender_id) {
        const senderProf = (vault.profiles || []).find((u) => u.id === p.sender_id);
        if (senderProf) senderProf.last_seen_at = p.created_at || new Date().toISOString();
      }
      break;
    }
    case 'DELETE_MESSAGE':
      vault.messages = (vault.messages || []).filter((m) => m.id !== p.id);
      break;
    case 'SEND_BROADCAST':
    case 'UPSERT_BROADCAST':
      vault.broadcasts = vault.broadcasts || [];
      upsertInArray(vault.broadcasts, p, true);
      break;
    case 'DELETE_BROADCAST':
      vault.broadcasts = (vault.broadcasts || []).filter((b) => b.id !== p.id);
      break;
    case 'SUBMIT_ENQUIRY':
    case 'UPSERT_ENQUIRY':
      vault.enquiries = vault.enquiries || [];
      upsertInArray(vault.enquiries, p, true);
      break;
    case 'DELETE_ENQUIRY':
      vault.enquiries = (vault.enquiries || []).filter((e) => e.id !== p.id);
      break;
    case 'UPDATE_TUITION_INFO':
      vault.tuitionInfo = {
        ...vault.tuitionInfo,
        ...(p.headline !== undefined ? { headline: p.headline } : {}),
        ...(p.intro !== undefined ? { intro: p.intro } : {}),
        ...(p.registration_fee !== undefined ? { registration_fee: p.registration_fee } : {}),
        ...(p.promo_banner !== undefined ? { promo_banner: p.promo_banner } : {}),
        ...(p.plans !== undefined ? { plans: p.plans } : {}),
        ...(p.flyers !== undefined ? { flyers: p.flyers } : {}),
        ...(p.custom_subjects !== undefined ? { custom_subjects: p.custom_subjects } : {}),
        ...(p.contacts !== undefined ? { contacts: p.contacts } : {})
      };
      break;
    default:
      break;
  }
}

export function dispatchOfflineAction(vault, action) {
  applyActionToVault(vault, action);
  saveVault(vault);

  const outbox = loadOutbox();
  const qid = `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  outbox.push({ ...action, _qid: qid, queuedAt: new Date().toISOString() });
  saveOutbox(outbox);
}

async function flushQueuedBlobsInOutbox(outbox) {
  let changed = false;
  for (const act of outbox) {
    const attachmentTargets = [];
    if (Array.isArray(act?.payload?.attachments)) {
      attachmentTargets.push(...act.payload.attachments);
    }
    if (Array.isArray(act?.payload?.flyers)) {
      for (const fl of act.payload.flyers) {
        if (fl?.attachment) attachmentTargets.push(fl.attachment);
      }
    }
    if (act?.payload?.avatarAttachment?.pendingUpload) {
      const avAtt = act.payload.avatarAttachment;
      const cached = await getLocalMediaBlob(avAtt.id);
      if (cached?.blob) {
        try {
          const cloudUrl = await uploadBlobToCloud(cached.blob, avAtt.name || cached.name, avAtt.mime || cached.mime);
          if (cloudUrl) {
            act.payload.avatar = cloudUrl;
            avAtt.url = cloudUrl;
            avAtt.pendingUpload = false;
            changed = true;
          }
        } catch {
          // Retry next sync
        }
      }
    }
    for (const att of attachmentTargets) {
      if (!att.pendingUpload) continue;
      const cached = await getLocalMediaBlob(att.id);
      if (!cached?.blob) continue;
      try {
        const cloudUrl = await uploadBlobToCloud(cached.blob, att.name || cached.name, att.mime || cached.mime);
        if (cloudUrl) {
          att.url = cloudUrl;
          att.pendingUpload = false;
          changed = true;
        }
      } catch {
        // Retry next sync
      }
    }
  }
  if (changed) saveOutbox(outbox);
}

let activeSyncPromise = null;
let lastPresenceHeartbeatAt = 0;
let lastPresenceHeartbeatUid = null;
let lastSyncEtag = '';
let lastSyncEtagUid = null;

export async function reportPresenceOffline(userId) {
  const cleanId = String(userId || '').trim();
  if (!cleanId || cleanId === 'visitor') return;
  lastPresenceHeartbeatAt = 0;
  lastPresenceHeartbeatUid = null;
  try {
    await apiFetch('/api/presence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offline: true }),
      keepalive: true
    });
  } catch {
    // Ignore network failure while going offline
  }
}

async function runSingleSyncPass({ simulateOffline = false, forcePresence = false } = {}) {
  if (simulateOffline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return { status: 'offline', vault: loadVault(), pendingCount: loadOutbox().length };
  }

  const session = loadSession();
  const isVisible = typeof document === 'undefined' || !document.hidden;
  const activeUid =
    isVisible && session?.currentUserId && session.currentUserId !== 'visitor'
      ? String(session.currentUserId).trim()
      : '';
  if (activeUid && !getAuthToken()) {
    return { status: 'unauthorized', vault: loadVault(), pendingCount: loadOutbox().length };
  }

  const outboxBatch = loadOutbox();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    if (outboxBatch.length > 0) {
      await flushQueuedBlobsInOutbox(outboxBatch);
    }

    let res;
    if (outboxBatch.length > 0) {
      if (activeUid) {
        lastPresenceHeartbeatAt = Date.now();
        lastPresenceHeartbeatUid = activeUid;
      }
      res = await apiFetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actions: outboxBatch }),
        cache: 'no-store',
        signal: controller.signal
      });
    } else {
      const shouldSendHeartbeat =
        Boolean(activeUid) &&
        (forcePresence ||
          lastPresenceHeartbeatUid !== activeUid ||
          Date.now() - lastPresenceHeartbeatAt >= 20000);
      if (shouldSendHeartbeat) {
        lastPresenceHeartbeatAt = Date.now();
        lastPresenceHeartbeatUid = activeUid;
      }
      const syncUrl = shouldSendHeartbeat ? '/api/sync?heartbeat=1' : '/api/sync';
      const useEtag = !shouldSendHeartbeat && lastSyncEtag && lastSyncEtagUid === activeUid;
      res = await apiFetch(syncUrl, {
        method: 'GET',
        cache: 'no-store',
        headers: useEtag ? { 'If-None-Match': lastSyncEtag } : undefined,
        signal: controller.signal
      });
    }

    if (res.status === 401) {
      setAuthToken('');
      const expiredSession = loadSession();
      expiredSession.currentUserId = null;
      saveSession(expiredSession);
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('itutor:session-expired'));
      return { status: 'unauthorized', vault: loadVault(), pendingCount: loadOutbox().length };
    }
    if (res.status === 403) {
      const sentQids = new Set(outboxBatch.map((item) => item._qid).filter(Boolean));
      const remaining = loadOutbox().filter((item) => !sentQids.has(item._qid));
      saveOutbox(remaining);
      return { status: 'forbidden', vault: loadVault(), pendingCount: remaining.length };
    }
    if (res.status === 304) {
      // Nothing changed on the server since the last poll. Keep the local vault
      // as-is; the caller already holds the same data.
      return { status: 'synced', vault: loadVault(), pendingCount: loadOutbox().length, unchanged: true };
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const remoteSnap = await res.json();
    if (typeof window !== 'undefined' && Array.isArray(remoteSnap.callSignals) && remoteSnap.callSignals.length) {
      window.dispatchEvent(new CustomEvent('itutor:call-signals', { detail: remoteSnap.callSignals }));
    }
    if (outboxBatch.length === 0) {
      const etag = res.headers?.get?.('ETag') || '';
      lastSyncEtag = etag;
      lastSyncEtagUid = activeUid;
    } else {
      lastSyncEtag = '';
      lastSyncEtagUid = null;
    }

    let remainingOutbox = loadOutbox();
    if (outboxBatch.length > 0) {
      const sentQids = new Set(outboxBatch.map((item) => item._qid).filter(Boolean));
      remainingOutbox = remainingOutbox.filter((item) => item._qid && !sentQids.has(item._qid));
      saveOutbox(remainingOutbox);
    }

    const seed = createDefaultSnapshot();
    // Read-baselines are device-local (roomReads never syncs to the server).
    // Rebuilds must carry them forward or every sync pass would re-baseline
    // every room to "now" and unread badges would vanish.
    const priorVault = loadVault();
    const priorReads =
      priorVault.roomReads && typeof priorVault.roomReads === 'object' ? priorVault.roomReads : {};
    const remoteReads =
      remoteSnap.roomReads && typeof remoteSnap.roomReads === 'object' ? remoteSnap.roomReads : {};
    const updatedVault = {
      roomReads: { ...priorReads, ...remoteReads },
      profiles: Array.isArray(remoteSnap.profiles) ? remoteSnap.profiles : [],
      directoryProfiles: sanitizeDirectoryProfiles(
        Array.isArray(remoteSnap.directoryProfiles) ? remoteSnap.directoryProfiles : remoteSnap.profiles
      ),
      timetables: remoteSnap.timetables || [],
      assignments: remoteSnap.assignments || [],
      submissions: remoteSnap.submissions || [],
      attendance: remoteSnap.attendance || [],
      notes: Array.isArray(remoteSnap.notes) ? remoteSnap.notes : seed.notes,
      quizzes: (Array.isArray(remoteSnap.quizzes) ? remoteSnap.quizzes : seed.quizzes).map(normalizeQuiz),
      flashcards: Array.isArray(remoteSnap.flashcards) ? remoteSnap.flashcards : seed.flashcards,
      rooms: remoteSnap.rooms || [],
      messages: remoteSnap.messages || [],
      broadcasts: remoteSnap.broadcasts || [],
      tuitionInfo: {
        ...seed.tuitionInfo,
        ...(remoteSnap.tuitionInfo || {})
      },
      enquiries: remoteSnap.enquiries || [],
      lastDownloadedAt: remoteSnap.syncedAt || new Date().toISOString()
    };

    // Preserve any actions typed/sent while the network call was in flight!
    for (const pendingAct of remainingOutbox) {
      applyActionToVault(updatedVault, pendingAct);
    }

    saveVault(updatedVault);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('itutor:synced', { detail: updatedVault }));
    }

    if (remainingOutbox.length > 0) {
      return { status: 'pending', vault: updatedVault, pendingCount: remainingOutbox.length };
    }

    return { status: 'synced', vault: updatedVault, pendingCount: 0 };
  } catch {
    return { status: 'offline', vault: loadVault(), pendingCount: loadOutbox().length };
  } finally {
    clearTimeout(timeout);
  }
}

// Coalesce concurrent callers instead of building a queue of redundant polls.
// Actions added during a request are flushed before the shared runner resolves.
export function syncWithServer(opts = {}) {
  if (activeSyncPromise) return activeSyncPromise;
  activeSyncPromise = (async () => {
    try {
      let result;
      do {
        result = await runSingleSyncPass(opts);
      } while (result.status === 'pending');
      return result;
    } finally {
      activeSyncPromise = null;
    }
  })();
  return activeSyncPromise;
}

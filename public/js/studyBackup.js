// Deliberately limited to personal study data; cloud records, credentials,
// pending sync actions and cached attachments are never restored from a file.
const FIELDS = ['dailyGoalTarget', 'dailyCompleted', 'streakDays', 'focusMinutesToday', 'subjectConfidence', 'masteredCardIds', 'bookmarkedNoteIds', 'assignmentDrafts', 'scratchpad', 'tasks', 'exams'];
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = value => typeof value === 'string' && value.length <= 200000;
const validId = id => isText(id) && id.length > 0 && id.length < 256 && !['__proto__', 'constructor', 'prototype'].includes(id);
const stringList = value => Array.isArray(value) && value.length <= 10000 && value.every(validId);
const numericMap = value => isObject(value) && Object.keys(value).length <= 1000 && Object.entries(value).every(([k, v]) => validId(k) && typeof v === 'number' && Number.isFinite(v));
const stringMap = value => isObject(value) && Object.keys(value).length <= 5000 && Object.entries(value).every(([k, v]) => validId(k) && isText(v));
function validatePersonal(p) {
  if (!isObject(p) || !['dailyGoalTarget','dailyCompleted','streakDays','focusMinutesToday'].every(k => typeof p[k] === 'number' && Number.isFinite(p[k]))) return false;
  if (!numericMap(p.subjectConfidence) || !stringList(p.masteredCardIds) || !stringList(p.bookmarkedNoteIds) || !stringMap(p.assignmentDrafts) || !isText(p.scratchpad)) return false;
  if (!Array.isArray(p.tasks) || p.tasks.length > 5000 || !p.tasks.every(t => isObject(t) && validId(t.id) && isText(t.title) && isText(t.subject) && typeof t.done === 'boolean')) return false;
  if (!Array.isArray(p.exams) || p.exams.length > 5000 || !p.exams.every(e => isObject(e) && validId(e.id) && isText(e.title) && isText(e.subject) && typeof e.daysAway === 'number' && Number.isFinite(e.daysAway))) return false;
  return true;
}
function sanitizePersonal(personal) {
  const result = Object.fromEntries(FIELDS.map(key => [key, personal[key]]));
  // Strip unknown fields from nested records too, so untrusted files cannot
  // add properties to application state or leak unrelated fields on export.
  result.subjectConfidence = Object.fromEntries(Object.entries(personal.subjectConfidence));
  result.assignmentDrafts = Object.fromEntries(Object.entries(personal.assignmentDrafts));
  result.masteredCardIds = [...personal.masteredCardIds];
  result.bookmarkedNoteIds = [...personal.bookmarkedNoteIds];
  result.tasks = personal.tasks.map(({ id, title, subject, done }) => ({ id, title, subject, done }));
  result.exams = personal.exams.map(({ id, title, subject, daysAway }) => ({ id, title, subject, daysAway }));
  return result;
}
export function makeStudyBackup(accountId, personal) {
  if (!validId(accountId) || accountId === 'visitor') throw new Error('Sign in before creating a study backup.');
  if (!validatePersonal(personal)) throw new Error('Could not prepare study data for backup.');
  const cleaned = sanitizePersonal(personal);
  const text = JSON.stringify({ format: 'i-tutor-study-backup', version: 1, accountId, createdAt: new Date().toISOString(), personal: cleaned }, null, 2);
  if (new TextEncoder().encode(text).length > 2 * 1024 * 1024) throw new Error('Study backup exceeds 2 MB.');
  return text;
}
export function readStudyBackup(text, accountId) {
  if (typeof text !== 'string' || text.length > 2 * 1024 * 1024) throw new Error('Backup file is too large or invalid.');
  let backup;
  try { backup = JSON.parse(text); } catch { throw new Error('This is not a valid i-tutor study backup.'); }
  if (!isObject(backup) || backup.format !== 'i-tutor-study-backup' || backup.version !== 1 || !validatePersonal(backup.personal)) throw new Error('This is not a supported i-tutor study backup.');
  if (!validId(accountId) || accountId === 'visitor' || backup.accountId !== accountId) throw new Error('Sign in to the same account that created this backup.');
  return sanitizePersonal(backup.personal);
}

export async function saveStudyBackupFile(text, native) {
  if (native) {
    const { registerPlugin } = await import('@capacitor/core');
    const plugin = registerPlugin('StudyBackup');
    return plugin.save({ content: text });
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'i-tutor-study-backup.json';
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  // Browsers do not report whether the user actually saved the file.
  return { started: true };
}

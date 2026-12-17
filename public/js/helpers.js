// Pure, dependency-free helpers extracted from app.js (maintenance split).
// Unit-tested in test/helpers.test.js — keep these free of DOM/state access.

export function esc(str = '') {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function generateTemporaryPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return `It!${Array.from(bytes, (value) => alphabet[value % alphabet.length]).join('')}`;
}

export function initials(name = 'IT') {
  return String(name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

export function formatClock(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatMessageTime(isoStr) {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

// Conversation bubbles use the compact 24-hour clock shown in the mobile chat UI.
export function formatChatTime(isoStr) {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).format(d);
  } catch {
    return '';
  }
}

export function getGreetingName(user) {
  const raw = String(user?.name || '').trim();
  if (!raw) return 'Learner';
  if (/^i-tutor\s+/i.test(raw)) {
    return raw.replace(/^i-tutor\s+/i, '').trim() || 'Admin';
  }
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && /^(mr|mrs|ms|miss|dr|prof)\.?$/i.test(parts[0])) {
    return `${parts[0]} ${parts[1]}`;
  }
  return parts[0];
}

export function formatRoleLabel(role = '') {
  const map = {
    all: 'All Roles',
    student: 'Student',
    parent: 'Parent',
    teacher: 'Teacher',
    admissions: 'Admissions',
    admin: 'Admin'
  };
  return map[role] || String(role).toUpperCase();
}

export function normalizeSubjectLabel(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  if (low === 'maths' || low === 'math') return 'Mathematics';
  return s;
}

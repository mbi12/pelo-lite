import { isNativeApp, initializeNativeApp } from './nativeRuntime.js';
import { esc, generateTemporaryPassword, initials, formatClock, formatMessageTime, formatChatTime, getGreetingName, formatRoleLabel, normalizeSubjectLabel } from './helpers.js';

// Maintenance (v157): surface uncaught errors/rejections instead of failing silently.
let lastErrorToastAt = 0;
const surfaceError = (what) => {
  console.error('[itutor]', what);
  const now = Date.now();
  if (now - lastErrorToastAt < 2500) return;
  lastErrorToastAt = now;
  try { showToast('Something went wrong. Please try again.'); } catch { /* toast not ready */ }
};
window.addEventListener('error', (e) => surfaceError(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => surfaceError(e.reason));
import { installButtonFeedback } from './buttonFeedback.js';
import { installLiquidGlassPointer } from './liquidGlass.js';
import { enhanceLiquidTabbar, notifyLiquidTabbar } from './liquidDock.js';
import { groupNavigation } from './navigationLayout.js';
import { createReadReceiptController } from './readReceipts.js';
import { createDeliveryAcknowledger } from './messageDelivery.js';
import { createAudioCallController, getCallState, getCallDebug } from './audioCall.js';
import { latestMessagesByRoom, updateRenderedMarkup, captureChatMessageIds, animateNewChatMessages } from './chatPerformance.js';
import { checkForAndroidUpdate, installAndroidUpdate } from './appUpdates.js';
import { createAndroidUpdateController } from './appUpdateController.js';
import { buildMarkingQueue, upcomingTeacherHomework } from './teacherDashboard.js';
import { makeStudyBackup, readStudyBackup, saveStudyBackupFile } from './studyBackup.js';
import { getAlertSettings, saveAlertSettings, createMessageTracker, unlockNotificationAudio, playNotificationSound, showBrowserMessageAlert, getPushDevice, enableClosedAppNotifications, disableClosedAppNotifications, refreshNativeNotifications } from './notifications.js';
import { renderEmblemSVG, renderSunriseGaugeSVG, ICONS } from './emblem.js';
import {
  SUBJECT_LIST,
  loadVault,
  saveVault,
  loadPersonal,
  savePersonal,
  savePersonalChecked,
  getOverallConfidence,
  getWeakestSubject,
  loadOutbox,
  loadSession,
  saveSession,
  clearPrivateWorkspace,
  prepareOutboxForUser,
  loginAccount,
  submitPublicEnquiry,
  registerAccountApplication,
  changeAccountPassword,
  resetAccountPassword,
  logoutAccount,
  hasSecureSession,
  dispatchOfflineAction,
  syncWithServer,
  reportPresenceOffline,
  uploadAndCacheMediaFile
} from './offlineStore.js';
import { openInAppMediaViewer, renderAttachmentGalleryHTML } from './mediaViewer.js';
import { CHAT_THEMES, buildChatExportText, filterClearedChatMessages, getChatRoomPreferences, updateChatRoomPreferences } from './chatMenu.js';
import { getBotswanaContactNumbers } from './contactUtils.js';
import { buildProgressSummary, buildProgressReportText, buildHomeworkCalendar } from './progressUtils.js';
import { attendanceApi, startAttendanceCamera, stopAttendanceCamera, decodeAttendanceImage } from './attendanceClient.js';
import { installLiquidHoverLens, notifyLiquidHoverLens, CONTAINER_SELECTOR } from './liquidHoverLens.js';

installButtonFeedback();
installLiquidGlassPointer();
installLiquidHoverLens();

// A short brand transition keeps startup welcoming without holding up the workspace.
const SPLASH_DURATION_MS = 1450;
const SPLASH_EXIT_MS = 280;

// WhatsApp glyph from Simple Icons (CC0-1.0). Keeping it inline makes the
// branded action recognizable while remaining available in the offline APK.
const WHATSAPP_ICON = `
  <svg class="contact-brand-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path fill="currentColor" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"></path>
  </svg>
`;

const VISITOR_PROFILE = {
  id: 'visitor',
  name: 'Visitor (Not Joined Yet)',
  role: 'visitor',
  subtitle: 'Browsing Public Tuition Packages & Contacts',
  grade: 'Public Preview',
  status: 'active'
};

const ui = {
  showAuthPortal: false,
  authTab: 'signin', // signin | join
  authError: '',
  authSuccess: '',
  demoAccountsOpen: false,
  view: 'tuition', // tuition (default on app open!) | overview | progress | admissions | timetable | assignments | toolkit | messages | broadcasts | account
  progressStudentId: '',
  searchQuery: '',
  roleFilter: 'all',

  // Admissions & Account editors
  editingAccountId: null,
  showNewAccountForm: false,
  editingEnquiryId: null,
  temporaryCredential: null,
  directorySearch: '',
  showAddSubjectModal: false,
  accountPanels: { profile: false, notifications: false, backup: false, security: null },
  joinDraft: null,
  accFormDraft: null,

  // Timetable & Exam editors
  timetableDay: 'All',
  showSlotCreator: false,
  editingTimetableId: null,
  showExamCreator: false,
  editingExamId: null,

  // Homework / Assignments editors & media staging
  expandedAssignmentId: null,
  showAssignCreator: false,
  editingAssignmentId: null,
  stagedAssignAttachments: [],
  stagedSubmissionAttachments: {}, // { [assignId]: Attachment[] }
  uploadingTarget: '', // 'assign' | 'chat' | `sub:${id}` | ''

  // Study Toolkit tabs & editors
  toolkitTab: 'notes', // notes | quiz | flashcards | focus
  subjectFilter: 'All',
  showNoteModal: false,
  editingNoteId: null,
  quizState: { subject: 'All', index: 0, picked: null, correctCount: 0, finished: false },
  showQuizModal: false,
  editingQuizId: null,
  cardState: { index: 0, flipped: false },
  showCardModal: false,
  editingCardId: null,

  // Messenger editors & media staging
  selectedRoomId: null,
  mobileChatThreadOpen: false,
  roomFilter: 'all', // 'all' | 'unread' | 'groups'
  roomSearch: '',
  newChatKind: 'direct', // 'direct' | 'group'
  showGroupCreator: false,
  editingRoomId: null,
  editingMessageId: null,
  stagedChatAttachments: [],
  chatDraftText: '',

  // Broadcasts & Attendance editors
  broadcastSubtab: 'announcements', // announcements | attendance
  showBroadcastCreator: false,
  editingBroadcastId: null,
  showAttendanceCreator: false,
  editingAttendanceId: null,
  qrAttendance: {
    accountId: '',
    status: null,
    loading: false,
    error: '',
    activeSessionId: '',
    challenge: null,
    scannerOpen: false,
    scannerBusy: false,
    scanMessage: '',
    scanError: '',
    lastScan: null
  },

  // Flyers, Tuition & Package editors
  feeCalcMonthly: 750,
  feeCalcOptionIdx: 6,
  feeCalcIncludeReg: true,
  showTuitionEditor: false,
  editingPlanId: null,
  showNewPlanForm: false,
  showFlyerForm: false,
  editingFlyerId: null,
  stagedFlyerAttachment: null,

  // Teacher & Admin Subject Studio (Students & Notes organized by Subject)
  studioSubject: '',
  studioGroupFilter: 'All',
  showEnrollStudentBar: false,
  editingStudentNoteId: null,
  showStudioNoteForm: false,
  editingStudioNoteId: null,
  stagedNoteAttachments: [],

  // Editable Profile Icon staging (per account)
  stagedMyAvatar: null,
  stagedMyAvatarAttachment: null,
  stagedAccAvatar: null,
  stagedAccAvatarAttachment: null,

  // Mobile responsive shell state
  mobileDrawerOpen: false,
  mobileSearchOpen: false,
  moreNavigationOpen: { rail: null, drawer: null },
  appOptionsOpen: { rail: false, drawer: false },

  // Live timer & scratchpad
  timerSeconds: 25 * 60,
  timerRunning: false,
  calcOutput: '',
  toast: ''
};

let vaultState = loadVault();
let personalState = loadPersonal();
let sessionState = loadSession();
if (!hasSecureSession()) {
  if (sessionState.currentUserId && sessionState.currentUserId !== 'visitor') {
    sessionState.currentUserId = null;
    saveSession(sessionState);
  }
  void clearPrivateWorkspace(vaultState, { preserveOutbox: loadOutbox().length > 0 });
  vaultState = loadVault();
  personalState = loadPersonal();
}
if (typeof navigator !== 'undefined' && navigator.onLine !== false && sessionState.simulateOffline) {
  sessionState.simulateOffline = false;
  saveSession(sessionState);
}
let timerHandle = null;
let toastHandle = null;
let lastAnimatedKey = '';
let attendanceStatusTimer = null;
let attendanceChallengeTimer = null;
let attendanceCountdownTimer = null;
let attendanceRequestPending = false;
let attendanceChallengePending = false;

const PROFILE_ICON_PRESETS = ['🎓', '📚', '🧮', '🔬', '🌟', '🚀', '👑', '🦁', '🦉', '🏆', '💡', '💛', '🎨', '🌍'];

function isAvatarImageUrl(val = '') {
  const s = String(val || '').trim();
  return (
    s.startsWith('http://') ||
    s.startsWith('https://') ||
    s.startsWith('/') ||
    s.startsWith('blob:') ||
    s.startsWith('data:image/')
  );
}

function renderAvatarHTML(
  profile,
  { size = 38, className = 'account-avatar-gold', overrideAvatar = null, showPresence = false } = {}
) {
  const av = overrideAvatar !== null ? String(overrideAvatar || '') : String(profile?.avatar || '');
  const dim = `width:${size}px;height:${size}px;min-width:${size}px;`;
  let core = '';
  if (isAvatarImageUrl(av)) {
    core = `<span class="${className} is-photo-avatar" style="${dim}"><img src="${esc(av)}" alt="${esc(
      profile?.name || 'Profile'
    )}" class="avatar-img-fill" /></span>`;
  } else if (av) {
    core = `<span class="${className} is-icon-avatar" style="${dim}font-size:${Math.round(
      size * 0.52
    )}px;">${esc(av)}</span>`;
  } else {
    core = `<span class="${className}" style="${dim}font-size:${Math.max(
      11,
      Math.round(size * 0.36)
    )}px;">${esc(initials(profile?.name || 'IT'))}</span>`;
  }
  if (!showPresence || !profile || profile.role === 'visitor') {
    return core;
  }
  const pres = getProfilePresence(profile);
  return `<span class="avatar-presence-wrap" title="${esc(pres.label)}">${core}<span class="presence-dot ${
    pres.isOnline ? 'is-online' : 'is-offline'
  }"></span></span>`;
}

function renderAvatarPickerHTML({ profile, stagedAvatar, scope = 'self' }) {
  const currentAv = stagedAvatar !== null ? stagedAvatar : String(profile?.avatar || '');
  const uploading = ui.uploadingTarget === `avatar:${scope}`;
  return `
    <div class="avatar-editor-box">
      <div class="avatar-editor-top">
        <div style="display:flex;align-items:center;gap:0.75rem;">
          ${renderAvatarHTML(profile || { name: 'Account' }, { size: 52, overrideAvatar: currentAv })}
          <div>
            <strong style="font-size:0.86rem;display:block;">Profile Icon / Photo</strong>
            <span class="row-sub">Pick an icon below or upload a custom photo for this account.</span>
          </div>
        </div>
        <div class="action-cluster">
          <label class="gold-cta-btn upload-picker-label" style="padding:0.42rem 0.78rem;font-size:0.76rem;">
            ${ICONS.photo}
            <span>${uploading ? 'Uploading...' : 'Upload Photo'}</span>
            <input type="file" id="avatar-file-${esc(scope)}" accept="image/*" hidden />
          </label>
          ${
            currentAv
              ? `<button type="button" class="outline-btn" style="padding:0.42rem 0.72rem;font-size:0.75rem;" data-avatar-clear="${esc(
                  scope
                )}">Use Initials</button>`
              : ''
          }
        </div>
      </div>

      <div class="avatar-preset-row" role="group" aria-label="Choose profile icon">
        ${PROFILE_ICON_PRESETS.map(
          (ic) => `
          <button
            type="button"
            class="avatar-preset-btn ${currentAv === ic ? 'is-selected' : ''}"
            data-avatar-pick="${esc(ic)}"
            data-avatar-scope="${esc(scope)}"
            title="Select ${esc(ic)}"
          >${esc(ic)}</button>
        `
        ).join('')}
      </div>
    </div>
  `;
}

const BOTSWANA_SUBJECT_SUGGESTIONS = [
  'Setswana',
  'Biology',
  'Chemistry',
  'Physics',
  'Double Science',
  'Accounting',
  'Commerce',
  'Computer Studies',
  'Agriculture',
  'Social Studies',
  'Geography',
  'History'
];

function getAllKnownSubjects() {
  const map = new Map();
  const pushSubj = (raw) => {
    const clean = normalizeSubjectLabel(raw);
    if (!clean || clean.toLowerCase() === 'all subjects') return;
    const key = clean.toLowerCase();
    if (!map.has(key)) map.set(key, clean);
  };
  for (const s of SUBJECT_LIST) pushSubj(s);
  for (const s of vaultState.tuitionInfo?.custom_subjects || []) pushSubj(s);
  for (const p of vaultState.profiles || []) {
    for (const s of p.subjects || []) pushSubj(s);
  }
  for (const n of vaultState.notes || []) {
    if (n.subject) pushSubj(n.subject);
  }
  return Array.from(map.values());
}

function getEnrollableStudents() {
  return (vaultState.profiles || []).filter(
    (p) => p.role === 'student' && p.status !== 'declined'
  );
}

function renderParentChildPickerHTML({
  selectedChildId = '',
  unlistedChildName = '',
  allowUnlisted = true,
  label = 'Choose Your Child (Student)'
} = {}) {
  const students = getEnrollableStudents();
  const isUnlisted = selectedChildId === '__unlisted__';
  const effectiveSelected =
    selectedChildId || (students.length === 1 ? students[0].id : '');

  return `
    <div class="parent-child-picker-box" data-child-picker-box>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;">
        <span class="row-sub" style="font-weight:800;color:var(--charcoal);">${esc(label)}</span>
        <span class="pill-badge" style="font-size:0.68rem;">Auto-links subjects & homework</span>
      </div>
      ${
        students.length > 2
          ? `<input
              type="search"
              class="field-input"
              data-child-search-input
              placeholder="Search child's name or grade..."
              style="padding:0.48rem 0.72rem;font-size:0.81rem;"
            />`
          : ''
      }
      <input type="hidden" name="linked_student_id" value="${esc(effectiveSelected)}" />
      <div class="child-pick-list" data-child-pick-list>
        ${students
          .map((stu) => {
            const active = effectiveSelected === stu.id;
            const hay = `${stu.name || ''} ${stu.grade || ''} ${(stu.subjects || []).join(' ')}`.toLowerCase();
            return `
              <button
                type="button"
                class="child-pick-card ${active ? 'is-selected' : ''}"
                data-pick-child-id="${esc(stu.id)}"
                data-child-haystack="${esc(hay)}"
              >
                <div class="child-pick-lead">
                  ${renderAvatarHTML(stu, { size: 34 })}
                  <div class="child-pick-meta">
                    <span class="child-pick-name">
                      <span>${esc(stu.name)}</span>
                      <span class="muted-pill" style="font-size:0.68rem;">${esc(stu.grade || 'Student')}</span>
                    </span>
                    <span class="child-pick-sub">${esc(
                      (stu.subjects || []).join(', ') || 'Subjects assigned by tutor'
                    )}</span>
                  </div>
                </div>
                <span class="status-chip ${active ? 'active' : 'pending'}" data-child-pick-badge>
                  ${active ? '✓ Selected' : 'Select'}
                </span>
              </button>
            `;
          })
          .join('')}
        ${
          allowUnlisted
            ? `
          <button
            type="button"
            class="child-pick-card ${isUnlisted ? 'is-selected' : ''}"
            data-pick-child-id="__unlisted__"
            data-child-haystack="not listed yet new child add unlisted"
          >
            <div class="child-pick-lead">
              <div class="child-pick-meta">
                <span class="child-pick-name">+ My child is not listed yet</span>
                <span class="child-pick-sub">Enter your child's name & level so Admissions links you both</span>
              </div>
            </div>
            <span class="status-chip ${isUnlisted ? 'active' : 'pending'}" data-child-pick-badge>
              ${isUnlisted ? '✓ Selected' : 'Select'}
            </span>
          </button>
        `
            : ''
        }
      </div>
      ${
        allowUnlisted
          ? `
        <div data-unlisted-child-wrap style="display:${isUnlisted ? 'block' : 'none'};margin-top:0.2rem;">
          <input
            class="field-input"
            name="child_unlisted_name"
            value="${esc(unlistedChildName)}"
            placeholder="Child's Full Name & Level (e.g. Kabelo Sebele · Std 6)"
          />
        </div>
      `
          : ''
      }
    </div>
  `;
}

function bindParentChildPickerEvents(root = document) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('[data-child-picker-box]').forEach((box) => {
    if (box.dataset.childPickerBound === '1') return;
    box.dataset.childPickerBound = '1';

    const hiddenInput = box.querySelector('input[name="linked_student_id"]');
    const searchInput = box.querySelector('[data-child-search-input]');
    const unlistedWrap = box.querySelector('[data-unlisted-child-wrap]');
    const cards = Array.from(box.querySelectorAll('[data-pick-child-id]'));

    cards.forEach((card) => {
      card.addEventListener('click', () => {
        const pickedId = card.getAttribute('data-pick-child-id') || '';
        if (hiddenInput) hiddenInput.value = pickedId;
        box.classList.remove('is-field-invalid');
        cards.forEach((c) => {
          const isThis = c === card;
          c.classList.toggle('is-selected', isThis);
          const badge = c.querySelector('[data-child-pick-badge]');
          if (badge) {
            badge.className = `status-chip ${isThis ? 'active' : 'pending'}`;
            badge.textContent = isThis ? '✓ Selected' : 'Select';
          }
        });
        if (unlistedWrap) {
          unlistedWrap.style.display = pickedId === '__unlisted__' ? 'block' : 'none';
          if (pickedId === '__unlisted__') {
            unlistedWrap.querySelector('input')?.focus();
          }
        }
      });
    });

    if (searchInput) {
      searchInput.addEventListener('input', () => {
        const q = searchInput.value.trim().toLowerCase();
        cards.forEach((c) => {
          const pid = c.getAttribute('data-pick-child-id');
          if (pid === '__unlisted__') {
            c.style.display = '';
            return;
          }
          const hay = c.getAttribute('data-child-haystack') || '';
          c.style.display = !q || hay.includes(q) ? '' : 'none';
        });
      });
    }
  });
}

function renderSubjectPickerBoxHTML({
  currentSubjects = [],
  inputName = 'subjectsRaw',
  showAddBtn = true,
  label = 'Subjects (tap chips to toggle or type below)'
} = {}) {
  const allKnown = getAllKnownSubjects();
  const activeSet = new Set((currentSubjects || []).map((s) => normalizeSubjectLabel(s)).filter(Boolean));
  return `
    <div class="subject-picker-box" data-subj-picker-box>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;">
        <span class="row-sub" style="font-weight:750;">${esc(label)}</span>
        ${
          showAddBtn
            ? `<button type="button" class="outline-btn add-subject-btn" style="padding:0.28rem 0.62rem;font-size:0.73rem;" data-open-add-subject="1">${ICONS.plus} Add Subject</button>`
            : ''
        }
      </div>
      <div class="subject-picker-chips">
        ${allKnown
          .map(
            (subj) => `
          <button
            type="button"
            class="subj-toggle-chip ${activeSet.has(subj) ? 'is-selected' : ''}"
            data-toggle-subj-chip="${esc(subj)}"
          >${esc(subj)}</button>
        `
          )
          .join('')}
      </div>
      <input
        class="field-input"
        name="${esc(inputName)}"
        value="${esc(Array.from(activeSet).join(', '))}"
        placeholder="Subjects (comma-separated, e.g. Mathematics, Biology)"
      />
    </div>
  `;
}

function renderAddSubjectModalHTML(user) {
  if (!ui.showAddSubjectModal || !isStaff(user)) return '';
  const superEdit = canEditEverything(user);
  const allKnown = getAllKnownSubjects();
  const customList = Array.isArray(vaultState.tuitionInfo?.custom_subjects)
    ? vaultState.tuitionInfo.custom_subjects
    : [];
  const suggestions = BOTSWANA_SUBJECT_SUGGESTIONS.filter((s) => !allKnown.includes(s));
  const activeTeachers = (vaultState.profiles || []).filter(
    (p) => p.role === 'teacher' && p.status === 'active'
  );

  return `
    <div class="subject-modal-backdrop" id="add-subject-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="add-subj-modal-title">
      <div class="subject-modal-card">
        <div class="panel-head">
          <div>
            <span class="pill-badge">Academy Curriculum</span>
            <h2 class="panel-title" id="add-subj-modal-title" style="margin-top:0.2rem;">Add New Subject</h2>
          </div>
          <button type="button" class="outline-btn" id="btn-close-add-subject" style="padding:0.34rem 0.68rem;">Close</button>
        </div>

        <form class="form-stack" id="create-subject-modal-form">
          <div>
            <label class="row-sub" style="display:block;margin-bottom:0.22rem;font-weight:750;">Subject Name</label>
            <input
              class="field-input"
              id="new-subject-name-input"
              name="subject_name"
              placeholder="e.g. Biology, Setswana, Accounting, Computer Studies"
              required
              autocomplete="off"
            />
          </div>

          ${
            suggestions.length > 0
              ? `
            <div>
              <span class="row-sub" style="display:block;margin-bottom:0.28rem;">Quick-pick common subjects:</span>
              <div class="subject-picker-chips">
                ${suggestions
                  .slice(0, 10)
                  .map(
                    (s) =>
                      `<button type="button" class="subj-toggle-chip" data-suggest-subj="${esc(s)}">+ ${esc(s)}</button>`
                  )
                  .join('')}
              </div>
            </div>
          `
              : ''
          }

          ${
            superEdit
              ? `
            <div>
              <label class="row-sub" style="display:block;margin-bottom:0.22rem;font-weight:750;">Assign Teacher (Optional)</label>
              <select class="field-input" name="teacher_id">
                <option value="">No teacher assigned yet</option>
                ${activeTeachers
                  .map((t) => `<option value="${esc(t.id)}">${esc(t.name)} (${esc(t.grade || 'Educator')})</option>`)
                  .join('')}
              </select>
            </div>
          `
              : ''
          }

          <div class="action-cluster" style="justify-content:flex-end;margin-top:0.2rem;">
            <button type="button" class="outline-btn" id="btn-cancel-add-subject">Cancel</button>
            <button type="submit" class="gold-cta-btn">${ICONS.plus} <span>Save Subject</span></button>
          </div>
        </form>

        ${
          superEdit && customList.length > 0
            ? `
          <div style="border-top:1px solid var(--border-warm);padding-top:0.62rem;">
            <span class="row-sub" style="display:block;margin-bottom:0.35rem;font-weight:750;">Added Custom Subjects:</span>
            <div class="teacher-chips-wrap">
              ${customList
                .map(
                  (cs) => `
                <span class="teacher-chip-badge" style="padding-left:0.6rem;">
                  <span>${esc(cs)}</span>
                  <button type="button" class="chip-x-btn" data-delete-custom-subj="${esc(cs)}" title="Remove ${esc(
                    cs
                  )}">×</button>
                </span>
              `
                )
                .join('')}
            </div>
          </div>
        `
            : ''
        }
      </div>
    </div>
  `;
}

function getEditableSubjectsForUser(user) {
  if (canEditEverything(user)) return getAllKnownSubjects();
  if (user?.role === 'teacher') {
    if ((user.subjects || []).some((subject) => String(subject).toLowerCase() === 'all subjects')) {
      return getAllKnownSubjects();
    }
    const mine = (user.subjects || []).filter((s) => s && s !== 'All Subjects');
    return mine.length ? mine : [SUBJECT_LIST[0]];
  }
  return getAllKnownSubjects();
}

/* Quiet single-button ⋯ action menu — replaces cluttered side-by-side Edit/Delete button pairs */
function renderMoreMenu(itemsHtml, label = 'More actions', menuClass = '') {
  return `
    <details class="row-more-menu ${esc(menuClass)}">
      <summary class="row-more-trigger" aria-label="${esc(label)}" title="Options">${ICONS.dots}</summary>
      <div class="row-more-popover">
        ${itemsHtml}
      </div>
    </details>
  `;
}

function renderChatRoomMenuHTML(room, user, prefs) {
  const isGroup = room?.room_type === 'group';
  const isMuted = isRoomMutedForUser(room, user?.id);
  const listLabel = prefs?.saved ? 'Remove from list' : 'Add to list';
  const shortcutLabel = prefs?.shortcut ? 'Remove shortcut' : 'Add shortcut';
  return renderMoreMenu(`
    <button type="button" class="more-menu-item" data-chat-action="toggle-list">${ICONS.bookmark} ${listLabel}</button>
    <button type="button" class="more-menu-item" data-chat-action="info">${ICONS.users} ${isGroup ? 'Group info' : 'Chat info'}</button>
    <button type="button" class="more-menu-item" data-chat-action="media">${ICONS.photo} ${isGroup ? 'Group media' : 'Chat media'}</button>
    <button type="button" class="more-menu-item" data-chat-action="search">${ICONS.search} Search</button>
    <button type="button" class="more-menu-item" data-chat-action="mute">${ICONS.broadcast} ${isMuted ? 'Unmute notifications' : 'Mute notifications'}</button>
    <button type="button" class="more-menu-item" data-chat-action="theme">${ICONS.toolkit} Chat theme</button>
    <details class="chat-more-submenu">
      <summary class="more-menu-item chat-more-submenu-trigger"><span>${ICONS.dots} More</span><span class="chat-more-chevron" aria-hidden="true">›</span></summary>
      <div class="chat-more-submenu-list">
        <button type="button" class="more-menu-item is-danger" data-chat-action="clear">${ICONS.trash} Clear chat</button>
        <button type="button" class="more-menu-item" data-chat-action="export">${ICONS.download} Export chat</button>
        <button type="button" class="more-menu-item" data-chat-action="shortcut">${ICONS.plus} ${shortcutLabel}</button>
        <button type="button" class="more-menu-item" data-chat-action="toggle-list">${ICONS.bookmark} ${listLabel}</button>
        <button type="button" class="more-menu-item is-danger" data-chat-action="report">${ICONS.broadcast} Report</button>
        ${isGroup ? `<button type="button" class="more-menu-item is-danger" data-chat-action="leave">${ICONS.logout} Leave group</button>` : ''}
      </div>
    </details>
    ${canEditEverything(user) ? `
      <div class="chat-menu-divider" role="separator"></div>
      <button type="button" class="more-menu-item" data-edit-room="${esc(room.id)}">${ICONS.edit} Edit Channel</button>
      <button type="button" class="more-menu-item is-danger" data-del-room="${esc(room.id)}">${ICONS.trash} Delete Channel</button>
    ` : ''}
  `, `${isGroup ? 'Group' : 'Chat'} options`, 'chat-room-more-menu');
}

function positionChatRoomMenu(menu) {
  const trigger = menu?.querySelector('.row-more-trigger');
  const popover = menu?.querySelector('.row-more-popover');
  if (!trigger || !popover || !menu.open) return;
  const rect = trigger.getBoundingClientRect();
  const viewportHeight = window.visualViewport?.height || window.innerHeight;
  const viewportWidth = window.visualViewport?.width || window.innerWidth;
  const spaceBelow = Math.max(0, viewportHeight - rect.bottom - 12);
  const spaceAbove = Math.max(0, rect.top - 12);
  const desiredHeight = Math.min(popover.scrollHeight || 420, viewportHeight - 20);
  const openAbove = spaceBelow < Math.min(desiredHeight, 240) && spaceAbove > spaceBelow;
  const available = Math.max(120, openAbove ? spaceAbove : spaceBelow);
  const height = Math.min(desiredHeight, available);
  const width = Math.min(272, viewportWidth - 16);
  popover.style.position = 'fixed';
  popover.style.width = `${width}px`;
  popover.style.maxHeight = `${height}px`;
  popover.style.left = 'auto';
  popover.style.right = `${Math.max(8, viewportWidth - rect.right)}px`;
  popover.style.top = openAbove
    ? `${Math.max(8, rect.top - height - 6)}px`
    : `${Math.min(viewportHeight - height - 8, rect.bottom + 6)}px`;
}

// Explicit labels keep less common actions discoverable without crowding the page.
function renderSecondaryActions(itemsHtml, label = 'More actions') {
  return `<details class="secondary-actions">
    <summary>${esc(label)} <span aria-hidden="true">⌄</span></summary>
    <div class="secondary-actions-list">${itemsHtml}</div>
  </details>`;
}

function renderSubjectOptions() {
  return renderSecondaryActions(`
    <button type="button" class="more-menu-item" data-open-add-subject="1">${ICONS.plus} Add Subject</button>
    <button type="button" class="more-menu-item" data-nav="subjects">${ICONS.toolkit} Manage Subjects</button>
  `, 'Subject options');
}

function getActiveUser() {
  if (ui.showAuthPortal) return null;
  if (!sessionState.currentUserId || sessionState.currentUserId === 'visitor') return VISITOR_PROFILE;
  const found = (vaultState.profiles || []).find((p) => p.id === sessionState.currentUserId);
  if (!found || found.status === 'suspended' || found.status === 'declined') return VISITOR_PROFILE;
  return found;
}

function canEditEverything(user) {
  return Boolean(user && (user.role === 'admissions' || user.role === 'admin'));
}

function isStaff(user) {
  return Boolean(user && (user.role === 'teacher' || user.role === 'admissions' || user.role === 'admin'));
}

function isOfflineActive() {
  return Boolean(sessionState.simulateOffline) || (typeof navigator !== 'undefined' && navigator.onLine === false);
}

function applyTheme() {
  // Dark is the product's primary identity: 'night' and 'system' (unset) both
  // render the premium dark palette; only an explicit 'light' choice flips it.
  const mode = sessionState.theme === 'light' ? 'light' : 'night';
  document.documentElement.setAttribute('data-theme', mode);
  document.documentElement.style.colorScheme = mode;
  const metaColor = document.querySelector('meta[name="theme-color"]');
  if (metaColor) metaColor.setAttribute('content', mode === 'night' ? '#0B0C0F' : '#EFE7DC');
}

function isNightActive() {
  return sessionState.theme !== 'light';
}

function renderToastOnly() {
  const host = document.getElementById('live-toast-host');
  if (!host) return;
  host.innerHTML = ui.toast ? `<div class="toast-banner" role="status">${esc(ui.toast)}</div>` : '';
}

function showToast(msg) {
  ui.toast = msg;
  if (document.getElementById('live-toast-host')) {
    renderToastOnly();
  } else {
    renderApp({ preserveScroll: true });
  }
  if (toastHandle) clearTimeout(toastHandle);
  toastHandle = setTimeout(() => {
    ui.toast = '';
    renderToastOnly();
  }, 3300);
}

function updateTimerReadoutsOnly() {
  const formatted = formatClock(ui.timerSeconds);
  document.querySelectorAll('.js-timer-readout').forEach((el) => {
    el.textContent = formatted;
    el.classList.toggle('is-ticking', ui.timerRunning);
  });
}

function getPendingAdmissionsCount() {
  const pendingAccounts = (vaultState.profiles || []).filter((p) => p.status === 'pending').length;
  const pendingEnquiries = (vaultState.enquiries || []).filter((e) => (e.status || 'pending') === 'pending').length;
  return pendingAccounts + pendingEnquiries;
}

function getUserScopedSubjectSet(user) {
  if (!user || user.role === 'visitor' || canEditEverything(user)) return null;

  let rawSubjects = Array.isArray(user.subjects) ? user.subjects : [];
  if (user.role === 'parent') {
    const child = (vaultState.profiles || []).find((p) => p.id === user.linked_student_id);
    if (child && Array.isArray(child.subjects) && child.subjects.length > 0) {
      rawSubjects = child.subjects;
    }
  }

  const cleaned = rawSubjects.map((s) => String(s || '').trim()).filter(Boolean);
  if (cleaned.some((s) => s.toLowerCase() === 'all subjects')) return null;
  return new Set(cleaned.map((s) => s.toLowerCase()));
}

function matchesUserSubject(user, itemSubject, { allowCompound = false } = {}) {
  const allowed = getUserScopedSubjectSet(user);
  if (allowed === null) return true;

  const subj = String(itemSubject || '').trim().toLowerCase();
  if (!subj || subj === 'all subjects' || subj === 'general' || subj === 'free extra lessons') {
    return true;
  }
  if (allowed.has(subj)) return true;

  if (allowCompound) {
    const parts = subj
      .split(/[&,\/|]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.some((p) => allowed.has(p))) return true;
  }

  return false;
}

function getDefaultLandingView(profile) {
  if (!profile || profile.role === 'visitor') return 'tuition';
  if (canEditEverything(profile)) return 'admissions';
  if (profile.role === 'teacher') return 'subjects';
  return 'overview';
}

function getParentLinkedChild(user) {
  if (!user || user.role !== 'parent') return null;
  const linkedId = String(user.linked_student_id || '').trim();
  if (!linkedId) return null;
  return (vaultState.profiles || []).find((p) => p.id === linkedId && p.role === 'student') || null;
}

function getVisibleAttendance(user) {
  const all = vaultState.attendance || [];
  if (!user || user.role === 'visitor') return [];
  if (isStaff(user)) return all;
  if (user.role === 'parent') {
    const child = getParentLinkedChild(user);
    if (!child) return [];
    return all.filter((a) => a.student_id === child.id);
  }
  return all.filter((a) => a.student_id === user.id);
}

function getVisibleBroadcasts(user) {
  const all = vaultState.broadcasts || [];
  if (!user || isStaff(user)) return all;
  if (user.role === 'parent') {
    return all.filter((b) => b.audience !== 'students');
  }
  if (user.role === 'student') {
    return all.filter((b) => b.audience !== 'parents');
  }
  return all;
}

function getVisibleAssignments(user) {
  return (vaultState.assignments || []).filter((a) => matchesUserSubject(user, a.subject));
}

function getVisibleNotes(user) {
  return (vaultState.notes || []).filter((n) => matchesUserSubject(user, n.subject));
}

function getVisibleQuizzes(user) {
  return (vaultState.quizzes || []).filter((q) => matchesUserSubject(user, q.subject));
}

function getVisibleFlashcards(user) {
  return (vaultState.flashcards || []).filter((c) => matchesUserSubject(user, c.subject));
}

function getVisibleTimetables(user) {
  return (vaultState.timetables || []).filter(
    (t) => t.owner_id === user?.id || matchesUserSubject(user, t.subject, { allowCompound: true })
  );
}

function getVisibleRooms(user, snapshot = vaultState) {
  if (!user || user.role === 'visitor') return [];
  const availableRooms = (snapshot.rooms || []).filter((room) => !isRoomLeftForUser(room, user.id));
  if (canEditEverything(user)) return availableRooms;
  return availableRooms.filter((r) => {
    const isMember = (r.participant_ids || []).includes(user.id);
    if (user.role === 'parent') {
      // Parents only see direct 1:1 teacher & academy channels, never student peer study groups
      return isMember && r.room_type !== 'group';
    }
    if (r.room_type === 'group' && r.subject) {
      // Subject study groups automatically include any student or teacher assigned to that subject
      return matchesUserSubject(user, r.subject);
    }
    return isMember;
  });
}

function getActiveRoom(user) {
  const rooms = getVisibleRooms(user);
  if (!rooms.length) return null;
  return rooms.find((r) => r.id === ui.selectedRoomId) || rooms[0];
}

function getRoomReads() {
  if (!vaultState.roomReads || typeof vaultState.roomReads !== 'object') vaultState.roomReads = {};
  return vaultState.roomReads;
}

function isRoomLeftForUser(room, userId) {
  const id = String(userId || '');
  return Boolean(id && (room?.left_for_actor || (Array.isArray(room?.left_user_ids) && room.left_user_ids.map(String).includes(id))));
}

function isRoomMutedForUser(room, userId) {
  const id = String(userId || '');
  return Boolean(id && (room?.muted_for_actor || (Array.isArray(room?.muted_user_ids) && room.muted_user_ids.map(String).includes(id))));
}

function getChatRoomPrefs(userId, roomId) {
  return getChatRoomPreferences(personalState, userId, roomId);
}

function updateChatRoomPrefs(userId, roomId, patch) {
  const next = updateChatRoomPreferences(personalState, userId, roomId, patch);
  savePersonal(personalState);
  return next;
}

function getChatRoomMessages(roomId, userId, messages = vaultState.messages || []) {
  if (!roomId) return [];
  const prefs = getChatRoomPrefs(userId, roomId);
  const roomMessages = messages.filter((message) => message.room_id === roomId);
  return filterClearedChatMessages(roomMessages, prefs);
}

function ensureRoomBaselines(rooms, user) {
  if (!user || user.role === 'visitor' || !rooms.length) return;
  const reads = getRoomReads();
  const now = new Date().toISOString();
  let changed = false;
  rooms.forEach((r) => {
    if (typeof reads[r.id] !== 'string') { reads[r.id] = now; changed = true; }
  });
  if (changed) {
    vaultState.roomReads = reads;
    saveVault(vaultState);
  }
}

function markRoomRead(roomId) {
  if (!roomId) return;
  const reads = getRoomReads();
  reads[roomId] = new Date().toISOString();
  vaultState.roomReads = reads;
  saveVault(vaultState);
}

function getUnreadMessagesTotal(user, rooms = getVisibleRooms(user), activeId = getActiveRoom(user)?.id || null) {
  if (!user || user.role === 'visitor') return 0;
  const reads = getRoomReads();
  const sinceByRoom = new Map();
  rooms.forEach((r) => {
    if (r.id === activeId) return;
    const since = Date.parse(reads[r.id] || '');
    if (!Number.isNaN(since)) sinceByRoom.set(r.id, since);
  });
  if (!sinceByRoom.size) return 0;
  let total = 0;
  for (const m of vaultState.messages || []) {
    const since = sinceByRoom.get(m.room_id);
    if (since === undefined || m.sender_id === user.id) continue;
    const sentAt = Date.parse(m.created_at || '');
    if (!Number.isNaN(sentAt) && sentAt > since) total += 1;
  }
  return total;
}

function getUnreadRoomCounts(user, rooms) {
  const counts = new Map();
  if (!user || user.role === 'visitor') return counts;
  const reads = getRoomReads();
  const sinceByRoom = new Map();
  for (const room of rooms) {
    const since = Date.parse(reads[room.id] || '');
    if (!Number.isNaN(since)) sinceByRoom.set(room.id, since);
  }
  if (!sinceByRoom.size) return counts;
  for (const m of vaultState.messages || []) {
    const since = sinceByRoom.get(m.room_id);
    if (since === undefined || m.sender_id === user.id) continue;
    const sentAt = Date.parse(m.created_at || '');
    if (!Number.isNaN(sentAt) && sentAt > since) {
      counts.set(m.room_id, (counts.get(m.room_id) || 0) + 1);
    }
  }
  return counts;
}

const ACTIVE_ONLINE_WINDOW_MS = 75 * 1000;

function getProfilePresence(profile, currentUser = getActiveUser()) {
  if (!profile || profile.role === 'visitor') {
    return { isOnline: false, label: 'Offline', shortLabel: 'Offline', lastSeenMs: null };
  }
  if (currentUser && profile.id === currentUser.id) {
    if (!isOfflineActive()) {
      return { isOnline: true, label: 'Active now', shortLabel: 'Active now', lastSeenMs: Date.now() };
    }
    return { isOnline: false, label: 'Offline mode', shortLabel: 'Offline', lastSeenMs: null };
  }

  let seenMs = profile.last_seen_at ? Date.parse(profile.last_seen_at) : NaN;
  const nowMs = Date.now();

  const msgs = vaultState?.messages || [];
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    const m = msgs[i];
    if (m.sender_id === profile.id && m.created_at) {
      const mMs = Date.parse(m.created_at);
      if (!Number.isNaN(mMs) && mMs <= nowMs + 60000) {
        if (Number.isNaN(seenMs) || mMs > seenMs) {
          seenMs = mMs;
        }
        break;
      }
    }
  }

  if (Number.isNaN(seenMs)) {
    return { isOnline: false, label: 'Offline', shortLabel: 'Offline', lastSeenMs: null };
  }

  const diffMs = Math.max(0, nowMs - seenMs);
  if (diffMs <= ACTIVE_ONLINE_WINDOW_MS) {
    return { isOnline: true, label: 'Active now', shortLabel: 'Active now', lastSeenMs: seenMs };
  }
  if (diffMs < 60 * 60 * 1000) {
    const mins = Math.max(1, Math.floor(diffMs / 60000));
    return { isOnline: false, label: `Last seen ${mins}m ago`, shortLabel: `${mins}m ago`, lastSeenMs: seenMs };
  }
  if (diffMs < 24 * 60 * 60 * 1000) {
    const hrs = Math.max(1, Math.floor(diffMs / 3600000));
    return { isOnline: false, label: `Last seen ${hrs}h ago`, shortLabel: `${hrs}h ago`, lastSeenMs: seenMs };
  }
  if (diffMs < 7 * 24 * 60 * 60 * 1000) {
    const days = Math.max(1, Math.floor(diffMs / 86400000));
    return {
      isOnline: false,
      label: days === 1 ? 'Last seen yesterday' : `Last seen ${days}d ago`,
      shortLabel: `${days}d ago`,
      lastSeenMs: seenMs
    };
  }
  const dateLabel = new Date(seenMs).toLocaleDateString([], { day: 'numeric', month: 'short' });
  return { isOnline: false, label: `Last seen ${dateLabel}`, shortLabel: dateLabel, lastSeenMs: seenMs };
}

function renderPresencePillHTML(profile, { compact = false } = {}) {
  const pres = getProfilePresence(profile);
  return `<span class="presence-pill ${pres.isOnline ? 'is-online' : ''}"><span class="presence-pill-dot"></span><span>${esc(
    compact ? pres.shortLabel : pres.label
  )}</span></span>`;
}

function getRoomDisplayMeta(room, currentUser) {
  if (!room) {
    return {
      title: 'Chat',
      subtitle: '',
      peerProfile: null,
      presence: { isOnline: false, label: 'Offline', shortLabel: 'Offline' }
    };
  }

  const allProfiles = vaultState.profiles || [];

  if (room.room_type === 'group') {
    const groupMembers = allProfiles.filter(
      (p) =>
        p.status === 'active' &&
        p.role !== 'visitor' &&
        !isRoomLeftForUser(room, p.id) &&
        ((room.participant_ids || []).includes(p.id) ||
          (room.subject && (p.role === 'student' || p.role === 'teacher') && matchesUserSubject(p, room.subject)))
    );
    const onlinePeers = groupMembers.filter(
      (m) => m.id !== currentUser?.id && getProfilePresence(m, currentUser).isOnline
    );
    const presence =
      onlinePeers.length === 1
        ? {
            isOnline: true,
            label: `${onlinePeers[0].name.split(' ')[0]} active now · ${groupMembers.length} members`,
            shortLabel: '1 active now'
          }
        : onlinePeers.length > 1
        ? {
            isOnline: true,
            label: `${onlinePeers.length} active now · ${groupMembers.length} members`,
            shortLabel: `${onlinePeers.length} active now`
          }
        : {
            isOnline: false,
            label: `${groupMembers.length} members · ${room.subject || 'Study Group'}`,
            shortLabel: `${groupMembers.length} members`
          };

    return {
      title: room.name || 'Study Group',
      subtitle: room.members_label || room.subject || 'Study Group',
      peerProfile: null,
      presence,
      memberCount: groupMembers.length,
      onlineCount: groupMembers.filter((member) => getProfilePresence(member, currentUser).isOnline).length
    };
  }

  const otherIds = (room.participant_ids || []).filter((pid) => pid !== currentUser?.id);
  const nonAdminOthers = otherIds.filter((pid) => pid !== 'admin-itutor' && pid !== 'admin-1');
  const candidateIds = nonAdminOthers.length > 0 ? nonAdminOthers : otherIds;
  const peerProfile =
    candidateIds.length === 1 ? allProfiles.find((p) => p.id === candidateIds[0]) || null : null;

  let title = room.name || 'Direct Chat';
  if (peerProfile && currentUser && title.toLowerCase().startsWith(currentUser.name.toLowerCase())) {
    title = `${peerProfile.name} (${formatRoleLabel(peerProfile.role)})`;
  }

  let presence = { isOnline: false, label: 'Offline', shortLabel: 'Offline' };
  if (peerProfile) {
    presence = getProfilePresence(peerProfile, currentUser);
  } else if (otherIds.length > 0) {
    const otherProfiles = otherIds.map((id) => allProfiles.find((p) => p.id === id)).filter(Boolean);
    const onlinePeers = otherProfiles.filter((p) => getProfilePresence(p, currentUser).isOnline);
    if (onlinePeers.length > 0) {
      presence = {
        isOnline: true,
        label:
          otherProfiles.length === 1
            ? 'Active now'
            : `${onlinePeers[0].name.split(' ')[0]} active now`,
        shortLabel: 'Active now'
      };
    } else {
      let bestPres = null;
      for (const p of otherProfiles) {
        const pr = getProfilePresence(p, currentUser);
        if (pr.lastSeenMs && (!bestPres || pr.lastSeenMs > bestPres.lastSeenMs)) {
          bestPres = pr;
        }
      }
      if (bestPres) presence = bestPres;
    }
  }

  return {
    title,
    subtitle: room.members_label || room.subject || 'Direct Message',
    peerProfile,
    presence
  };
}

const acknowledgeDeliveries = createDeliveryAcknowledger();
const readReceiptController = createReadReceiptController({
  getContext: () => {
    const user = getActiveUser();
    const root = document.getElementById('chat-messages-scroll');
    const roomId = document.getElementById('send-msg-form')?.dataset.roomId;
    if (ui.showAuthPortal || ui.view !== 'messages' || !user || user.role === 'visitor' || !root || !roomId || isOfflineActive()) return null;
    return { userId: user.id, roomId, root };
  }
});

const audioCallController = createAudioCallController({
  onStateChange: () => {
    const t0 = performance.now();
    try { renderApp({ preserveScroll: true }); }
    catch (err) { console.error('[call] renderApp failed', err); }
    const dt = performance.now() - t0;
    if (dt > 400) console.error(`[call] slow render ${Math.round(dt)}ms`);
  },
});

window.addEventListener('itutor:call-signals', (event) => {
  audioCallController.ingest(event.detail);
});

function applyRoomListFilter() {
  const container = document.getElementById('chat-room-list-items');
  if (!container) return;
  const query = (ui.roomSearch || '').trim().toLowerCase();
  const mode = ui.roomFilter || 'all';
  for (const row of container.querySelectorAll('.room-btn')) {
    const name = row.querySelector('.row-title')?.textContent?.toLowerCase() || '';
    const type = row.dataset.roomType || '';
    const matchesQuery = !query || name.includes(query);
    const matchesMode =
      mode === 'all' ||
      (mode === 'unread' && row.classList.contains('is-unread')) ||
      (mode === 'groups' && type === 'group') ||
      (mode === 'saved' && row.dataset.roomSaved === 'true');
    row.hidden = !(matchesQuery && matchesMode);
  }
  for (const chip of document.querySelectorAll('.room-chip')) {
    const isActive = (chip.dataset.roomFilter || 'all') === mode;
    chip.classList.toggle('is-active', isActive);
    chip.setAttribute('aria-pressed', String(isActive));
  }
}

// WhatsApp-style list filtering (search box + All/Unread/Groups chips).
document.addEventListener('click', (event) => {
  const chip = event.target?.closest?.('.room-chip');
  if (chip?.dataset.roomFilter) {
    ui.roomFilter = chip.dataset.roomFilter;
    applyRoomListFilter();
  }
});
document.addEventListener('input', (event) => {
  if (event.target?.id === 'room-search-input') {
    ui.roomSearch = event.target.value;
    applyRoomListFilter();
  }
});

// Emoji picker (inserts into the composer without clobbering the draft).
document.addEventListener('click', (event) => {
  const popover = document.getElementById('chat-emoji-popover');
  const toggle = event.target?.closest?.('[data-chat-emoji-toggle]');
  if (toggle) {
    if (popover) {
      popover.hidden = !popover.hidden;
      toggle.setAttribute('aria-expanded', String(!popover.hidden));
    }
    return;
  }
  const pick = event.target?.closest?.('[data-chat-emoji]');
  if (pick) {
    const input = document.getElementById('chat-text-input');
    if (input) {
      input.value = `${input.value}${pick.dataset.chatEmoji || ''}`;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    }
    if (popover) popover.hidden = true;
    document.querySelector('[data-chat-emoji-toggle]')?.setAttribute('aria-expanded', 'false');
    return;
  }
  if (popover && !popover.hidden && !event.target?.closest?.('#chat-emoji-popover')) {
    popover.hidden = true;
    document.querySelector('[data-chat-emoji-toggle]')?.setAttribute('aria-expanded', 'false');
  }
});

// Debug/testing hook (read-only state access).
window.__itutorAudioCall = {
  getState: getCallState,
  getDebug: getCallDebug,
  controller: audioCallController,
};

// One delegated listener for every call control (overlay is re-rendered often).
document.addEventListener('click', (event) => {
  const btn = event.target?.closest?.('[data-call-action]');
  if (!btn) return;
  event.preventDefault();
  const action = btn.dataset.callAction;
  if (action === 'start') {
    void audioCallController.startCall({
      roomId: btn.dataset.callRoom,
      peerId: btn.dataset.callPeer,
      peerName: btn.dataset.callPeerName,
      myName: getActiveUser()?.name || '',
    }).then((ok) => {
      if (!ok && !audioCallController.getState()) showToast('Microphone access is needed for audio calls.');
    });
  } else if (action === 'answer') void audioCallController.answerCall();
  else if (action === 'decline') void audioCallController.declineCall();
  else if (action === 'hangup') void audioCallController.hangupCall();
  else if (action === 'cancel') void audioCallController.cancelCall();
  else if (action === 'mute') audioCallController.toggleMute();
  else if (action === 'dismiss') audioCallController.dismiss();
});

function syncDrawerScrollLock() {
  document.documentElement.classList.toggle('drawer-scroll-locked', ui.mobileDrawerOpen);
  document.body?.classList.toggle('drawer-scroll-locked', ui.mobileDrawerOpen);
}

// Dock-style spring physics for the side panel: the same integrator the
// bottom bar uses, so opening/closing overshoots and settles like everything else.
const drawerSpringStep = (state, target, response, dampingRatio, dt) => {
  const omega = (2 * Math.PI) / response;
  state.velocity += (omega * omega * (target - state.position) - 2 * dampingRatio * omega * state.velocity) * dt;
  state.position += state.velocity * dt;
};
const DRAWER_SPRING = { response: 0.36, damping: 0.74 };
let drawerAnim = null;

const drawerBuzz = (pattern) => { try { navigator.vibrate?.(pattern); } catch {} };
let drawerArriveTimer = 0;
const drawerPullRubber = (value, min, max) => {
  const give = Math.abs(max - min) * 0.12; // rubber give at the stops
  const falloff = Math.abs(max - min) * 0.16;
  if (value < min) return min - give * (1 - Math.exp(-(min - value) / falloff));
  if (value > max) return max + give * (1 - Math.exp(-(value - max) / falloff));
  return value;
};

function animateDrawer(panel, backdrop, open) {
  if (!panel) return;
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const width = panel.offsetWidth || 1;
  const targetX = open ? 0 : -1.04 * width;
  const targetO = open ? 1 : 0;
  // Pin the CURRENT position first so toggling .is-open can never pop.
  let startX = targetX;
  let startO = targetO;
  try {
    startX = new DOMMatrix(getComputedStyle(panel).transform).m41;
    if (!Number.isFinite(startX)) startX = targetX;
    if (backdrop) startO = Math.min(1, Math.max(0, parseFloat(getComputedStyle(backdrop).opacity) || 0));
  } catch (_) { /* no computed transform — start from target */ }
  panel.style.transform = `translateX(${startX}px)`;
  if (backdrop) backdrop.style.opacity = String(startO);
  backdrop?.classList.toggle('is-open', open);
  panel.classList.toggle('is-open', open);
  if (drawerAnim?.raf) { cancelAnimationFrame(drawerAnim.raf); drawerAnim.raf = 0; }
  if (reduced) {
    panel.style.transform = `translateX(${targetX}px)`;
    if (backdrop) backdrop.style.opacity = String(targetO);
    if (Math.abs(startX - targetX) > 12) drawerBuzz(open ? 11 : 9);
    drawerAnim = null;
    return;
  }
  // Reuse velocity from an in-flight animation so interruptions feel continuous.
  const xState = { position: startX, velocity: Number(panel.dataset.launch || 0) || drawerAnim?.x?.velocity || 0 };
  const oState = { position: startO, velocity: drawerAnim?.o?.velocity || 0 };
  drawerAnim = { x: xState, o: oState, raf: 0 };
  delete panel.dataset.launch;
  if (open && !reduced) {
    panel.classList.add('is-arriving');
    clearTimeout(drawerArriveTimer);
    drawerArriveTimer = setTimeout(() => panel.classList.remove('is-arriving'), 780);
  } else {
    panel.classList.remove('is-arriving');
  }
  const started = performance.now();
  let last = started;
  const step = (now) => {
    // Sub-step at 1/240s: plain rAF deltas numerically eat the overshoot
    // (same reason the liquid lens sub-steps).
    let remaining = Math.min((now - last) / 1000, 0.05);
    last = now;
    while (remaining > 0) {
      const dt = Math.min(remaining, 1 / 240);
      drawerSpringStep(xState, targetX, DRAWER_SPRING.response, DRAWER_SPRING.damping, dt);
      drawerSpringStep(oState, targetO, DRAWER_SPRING.response, DRAWER_SPRING.damping, dt);
      remaining -= dt;
    }
    const stretch = 1 + Math.min(Math.abs(xState.velocity) / 5000, 0.05);
    // Gentle settle-scale: the panel arrives a touch smaller and grows into
    // place (and the reverse on close) — transform-only, no layout.
    const span = Math.abs(targetX - startX) || 1;
    const settle = 0.975 + 0.025 * Math.min(1, Math.abs(xState.position - targetX) / span);
    panel.style.transform = `translateX(${xState.position.toFixed(2)}px) scale(${(stretch * settle).toFixed(4)}, ${settle.toFixed(4)})`;
    if (backdrop) backdrop.style.opacity = Math.min(1, Math.max(0, oState.position)).toFixed(3);
    const settled = Math.abs(targetX - xState.position) < 0.4 && Math.abs(xState.velocity) < 6 &&
      Math.abs(targetO - oState.position) < 0.006 && Math.abs(oState.velocity) < 0.06;
    if (settled || now - started > 700) {
      panel.style.transform = `translateX(${targetX}px)`;
      if (backdrop) backdrop.style.opacity = String(targetO);
      if (Math.abs(startX - targetX) > 12) drawerBuzz(open ? 11 : 9);
      drawerAnim.raf = 0;
      return;
    }
    drawerAnim.raf = requestAnimationFrame(step);
  };
  drawerAnim.raf = requestAnimationFrame(step);
}

// One shared highlight per side nav that GLIDES between items instead of
// snapping: renderApp rebuilds the DOM each pass, so we re-seed the new
// element from the last known position and let CSS spring it to the target.
const navHighlightMemo = new Map();

function snapshotNavHighlights() {
  document.querySelectorAll('.sidebar-nav').forEach((nav) => {
    const hl = nav.querySelector(':scope > .nav-highlight');
    if (!hl) return;
    const src = nav.querySelector('[data-nav-src]')?.getAttribute('data-nav-src') || 'rail';
    const cs = getComputedStyle(hl);
    const top = parseFloat(cs.top);
    const height = parseFloat(cs.height);
    const opacity = parseFloat(cs.opacity);
    if (Number.isFinite(top) && Number.isFinite(height) && opacity > 0.05) {
      navHighlightMemo.set(src, { top, height });
    }
  });
}

function positionNavHighlights() {
  if (!globalThis.matchMedia) return;
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  document.querySelectorAll('.sidebar-nav').forEach((nav) => {
    const src = nav.querySelector('[data-nav-src]')?.getAttribute('data-nav-src') || 'rail';
    let hl = nav.querySelector(':scope > .nav-highlight');
    if (!hl) {
      hl = document.createElement('span');
      hl.className = 'nav-highlight';
      hl.setAttribute('aria-hidden', 'true');
      nav.prepend(hl);
    }
    // Seed from the LIVE position (mid-transition safe) so repeated calls —
    // render + open-branch + resize can all fire per click — never restart or
    // snap a glide. New/never-positioned elements fall back to the memo.
    const cs = getComputedStyle(hl);
    const liveTop = parseFloat(cs.top);
    const liveHeight = parseFloat(cs.height);
    const liveOpacity = parseFloat(cs.opacity);
    const hasLive = hl.style.top !== '' && Number.isFinite(liveTop) && Number.isFinite(liveHeight);
    const seed = hasLive ? { top: liveTop, height: liveHeight } : (navHighlightMemo.get(src) || null);
    hl.style.transition = 'none';
    hl.style.top = (seed ? seed.top : 0) + 'px';
    hl.style.height = (seed ? seed.height : 0) + 'px';
    hl.style.opacity = String(Number.isFinite(liveOpacity) ? liveOpacity : (seed ? 1 : 0));
    void hl.offsetHeight;
    hl.style.transition = '';
    nav.classList.add('has-highlight');

    const active = nav.querySelector('.nav-item-btn.is-active');
    let target = active;
    if (active) {
      // Chrome hides collapsed details children with content-visibility — they
      // stay measurable, so ask the details state, not layout metrics.
      const closedGroup = active.closest('details:not([open])');
      if (closedGroup) target = closedGroup.querySelector(':scope > summary') || active;
    }
    if (!target || !target.offsetParent || target.offsetHeight === 0) {
      const state = nav.__pnhState;
      if (state && state.raf) {
        cancelAnimationFrame(state.raf);
        state.raf = 0;
      }
      navHighlightMemo.delete(src);
      hl.style.opacity = '0';
      return;
    }
    const top = Math.round(target.offsetTop);
    const height = Math.round(target.offsetHeight);
    if (top <= 0 || height <= 0) return;
    navHighlightMemo.set(src, { top, height });

    if (reduced) {
      hl.style.top = top + 'px';
      hl.style.height = height + 'px';
      hl.style.opacity = '1';
      return;
    }
    const state = nav.__pnhState || (nav.__pnhState = { raf: 0, target: null });
    if (state.raf) {
      // A glide is already scheduled: just retarget it to the newest position.
      state.target = { top, height };
      return;
    }
    state.target = { top, height };
    state.raf = requestAnimationFrame(() => {
      state.raf = 0;
      const live = nav.querySelector(':scope > .nav-highlight');
      if (live && state.target) {
        live.style.top = state.target.top + 'px';
        live.style.height = state.target.height + 'px';
        live.style.opacity = '1';
      }
    });
  });
}

function setMobileDrawerState(open) {
  ui.mobileDrawerOpen = open;
  syncDrawerScrollLock();
  const backdrop = document.getElementById('mobile-drawer-backdrop');
  const panel = document.getElementById('mobile-drawer-panel');
  document.getElementById('btn-open-mobile-drawer')?.setAttribute('aria-expanded', String(open));
  animateDrawer(panel, backdrop, open);
  // A fresh open starts at the top; the panel owns its scroll position otherwise.
  if (open && panel) panel.scrollTop = 0;
}

function scrollToFormTop() {
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
}

function scrollChatToBottom() {
  const scrollEl = document.getElementById('chat-messages-scroll');
  if (scrollEl) {
    scrollEl.scrollTop = scrollEl.scrollHeight;
  }
}

function getVaultSyncSignature(v) {
  if (!v) return '';
  // Counts alone miss same-length edits, attachments and room membership changes.
  const { lastDownloadedAt, ...content } = v;
  return JSON.stringify(content);
}

function chatDayLabel(iso) {
  const d = new Date(iso);
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function renderChatMessagesInnerHTML(roomMessages, user, superEdit, activeRoom = null) {
  if (!roomMessages.length) {
    return `
      <div class="chat-empty-state">
        <span class="chat-empty-badge" aria-hidden="true">${ICONS.messages}</span>
        <strong>No messages yet</strong>
        <span class="row-sub">Send a message below or attach a PDF, photo, or video.</span>
      </div>
    `;
  }
  const isDirect = activeRoom?.room_type === 'direct';
  return roomMessages
    .map((m, index) => {
      const prev = index > 0 ? roomMessages[index - 1] : null;
      const mine = m.sender_id === user.id;
      const canModMsg = superEdit || mine;
      const msgAtts = Array.isArray(m.attachments) ? m.attachments : [];
      const timeStr = formatChatTime(m.created_at);
      const sameDay = Boolean(
        prev && new Date(prev.created_at).toDateString() === new Date(m.created_at).toDateString()
      );
      const gapMs = prev ? Date.parse(m.created_at) - Date.parse(prev.created_at) : NaN;
      const continued = Boolean(
        prev && sameDay && prev.sender_id === m.sender_id && gapMs >= 0 && gapMs < 5 * 60 * 1000
      );
      const divider = sameDay
        ? ''
        : `<div class="chat-day-divider">${esc(chatDayLabel(m.created_at))}</div>`;

      if (ui.editingMessageId === m.id) {
        return `${divider}
          <form class="form-stack edit-msg-form" data-message-id="${esc(m.id)}" data-msg-id="${esc(m.id)}">
            <input class="field-input" name="body" value="${esc(m.body)}" />
            <div class="action-cluster">
              <button class="dark-cta-btn" type="submit">Save</button>
              <button class="outline-btn" type="button" data-cancel-msg-edit>Cancel</button>
            </div>
          </form>
        `;
      }
      return `${divider}
        <div class="msg-bubble ${mine ? 'mine' : ''} ${continued ? 'is-cont' : ''}" data-message-id="${esc(m.id)}" ${mine ? '' : `data-incoming-message="${esc(m.id)}"`}>
          ${!mine && !isDirect && !continued ? `<div class="msg-author">${esc(m.sender_name)}</div>` : ''}
          ${m.body ? `<div class="msg-body">${esc(m.body)}</div>` : ''}
          ${renderAttachmentGalleryHTML(msgAtts, { compact: true })}
          <div class="msg-meta">
            ${timeStr ? `<span class="msg-time">${esc(timeStr)}</span>` : ''}
            ${mine ? `<span class="msg-read-receipt" data-receipt-for="${esc(m.id)}" data-state="pending" role="img" aria-label="Waiting to send or confirm" title="Waiting to send or confirm"><svg class="receipt-clock" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="6.5"/><path d="M9 5.5v4l2.6 1.5"/></svg><svg class="receipt-check" viewBox="0 0 20 16" aria-hidden="true"><path d="M1.5 8l4 4L13 3.5"/><path class="receipt-second" d="M7 10l2 2L17 3.5"/></svg></span>` : ''}
            ${
              canModMsg
                ? renderMoreMenu(`
                    <button type="button" class="more-menu-item" data-edit-msg="${esc(m.id)}">${ICONS.edit} Edit</button>
                    <button type="button" class="more-menu-item is-danger" data-del-msg="${esc(m.id)}">${ICONS.trash} Delete</button>
                  `)
                : ''
            }
          </div>
        </div>
      `;
    })
    .join('');
}

function renderRoomAvatarWithPresenceHTML(r, meta, size = 36) {
  if (meta?.peerProfile) {
    return renderAvatarHTML(meta.peerProfile, { size, showPresence: true });
  }
  const isGroup = r.room_type === 'group';
  const badgeLabel = initials(meta?.title || r.name || (isGroup ? 'Study Group' : 'IT'));
  const badge = `<div class="avatar-badge ${isGroup ? 'is-group-avatar' : ''}" style="width:${size}px;height:${size}px;">${esc(badgeLabel || 'IT')}</div>`;
  const pres = meta?.presence;
  if (!pres) return badge;
  return `<span class="avatar-presence-wrap" title="${esc(pres.label)}">${badge}<span class="presence-dot ${
    pres.isOnline ? 'is-online' : 'is-offline'
  }"></span></span>`;
}

function renderRoomListButtonsHTML(rooms, activeRoom, user) {
  const latestByRoom = latestMessagesByRoom(vaultState.messages || []);
  const unreadCounts = getUnreadRoomCounts(user, rooms);
  return rooms
    .map((r) => {
      const meta = getRoomDisplayMeta(r, user);
      const prefs = getChatRoomPrefs(user.id, r.id);
      let lastMsg = latestByRoom.get(r.id);
      if (prefs.clearedAt || prefs.clearedMessageIds.length) {
        const visibleMessages = getChatRoomMessages(r.id, user.id);
        lastMsg = visibleMessages[visibleMessages.length - 1];
      }
      const isMuted = isRoomMutedForUser(r, user.id);
      const lastTime = lastMsg ? formatMessageTime(lastMsg.created_at) : '';
      const previewLine = lastMsg
        ? `${lastMsg.sender_id === user.id ? 'You: ' : `${lastMsg.sender_name.split(' ')[0]}: `}${
            lastMsg.body || (lastMsg.attachments?.length ? '📎 Attachment' : '')
          }`
        : meta.presence?.label && meta.presence.label !== 'Offline'
        ? `${meta.presence.label} · ${meta.subtitle}`
        : meta.subtitle;
      const unread = unreadCounts.get(r.id) || 0;

      const isSelected = activeRoom?.id === r.id;
      return `
        <button type="button" class="room-btn ${isSelected ? 'is-active' : ''}${unread ? ' is-unread' : ''}"
          data-room-id="${esc(r.id)}" data-room-type="${esc(r.room_type || '')}" data-room-saved="${prefs.saved ? 'true' : 'false'}" aria-pressed="${isSelected ? 'true' : 'false'}">
          ${renderRoomAvatarWithPresenceHTML(r, meta, 48)}
          <span class="room-copy">
            <span class="room-row-heading">
              <span class="row-title">${esc(meta.title)}${prefs.saved ? '<span class="room-list-mark" title="In your list" aria-label="In your list">★</span>' : ''}${isMuted ? '<span class="room-muted-mark" title="Notifications muted" aria-label="Notifications muted">🔕</span>' : ''}</span>
              ${lastTime ? `<span class="msg-time">${esc(lastTime)}</span>` : ''}
            </span>
            <span class="room-row-preview">
              ${
                meta.presence?.isOnline && !lastMsg
                  ? `<span class="presence-pill is-online"><span class="presence-pill-dot"></span><span>${esc(meta.presence.shortLabel)}</span></span>`
                  : `<span class="room-preview-text">${esc(previewLine)}</span>`
              }
              ${unread ? `<span class="room-unread-pill" aria-label="${unread} unread messages">${unread > 99 ? '99+' : unread}</span>` : ''}
            </span>
          </span>
          <span class="room-row-chevron" aria-hidden="true">›</span>
        </button>
      `;
    })
    .join('');
}

function renderActiveRoomHeaderSubtitleHTML(activeRoom, activeMeta) {
  const pres = activeMeta?.presence || { isOnline: false, label: 'Offline' };
  if (activeRoom?.room_type === 'group') {
    const members = Number(activeMeta?.memberCount) || 0;
    const online = Number(activeMeta?.onlineCount) || 0;
    return `
      <span class="chat-room-meta-line">
        ${members ? `<span>${members} ${members === 1 ? 'member' : 'members'}</span>` : '<span>Study group</span>'}
        <span class="chat-meta-separator" aria-hidden="true">·</span>
        <span class="chat-presence-state ${online ? 'is-online' : ''}"><span class="presence-pill-dot"></span>${online ? 'Online' : 'Offline'}</span>
      </span>
    `;
  }
  const subtitle = activeMeta ? activeMeta.subtitle : activeRoom?.members_label || activeRoom?.subject || '';
  return `
    <span class="presence-pill ${pres.isOnline ? 'is-online' : ''}">
      <span class="presence-pill-dot"></span>
      <span>${esc(pres.label)}</span>
    </span>
    ${
      subtitle
        ? `<span class="row-sub chat-room-context">· ${esc(subtitle)}</span>`
        : ''
    }
  `;
}

function updateActiveViewWithoutDroppingInput() {
  const activeEl = document.activeElement;
  if (ui.view === 'messages' && activeEl && activeEl.id === 'chat-text-input' && !ui.editingMessageId) {
    const user = getActiveUser();
    const rooms = user ? getVisibleRooms(user) : [];
    const activeRoom = user ? getActiveRoom(user) : null;
    const scrollEl = document.getElementById('chat-messages-scroll');
    if (user && activeRoom && scrollEl) {
      const roomMessages = getChatRoomMessages(activeRoom.id, user.id);
      const wasNearBottom = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight < 60;
      const oldTop = scrollEl.scrollTop;
      const previousIds = captureChatMessageIds(scrollEl);
      const messagesChanged = updateRenderedMarkup(scrollEl, renderChatMessagesInnerHTML(roomMessages, user, canEditEverything(user)));
      if (messagesChanged) {
        if (wasNearBottom) scrollChatToBottom(); else scrollEl.scrollTop = oldTop;
        animateNewChatMessages(scrollEl, previousIds);
        bindChatBubbleEventsOnly();
        readReceiptController.scan();
      }
      void readReceiptController.poll();

      const activeMeta = getRoomDisplayMeta(activeRoom, user);
      const headerTitleEl = document.getElementById('chat-header-title');
      if (headerTitleEl) headerTitleEl.textContent = activeMeta?.title || activeRoom.name || 'Chat';
      const headerPresEl = document.getElementById('chat-header-presence');
      if (headerPresEl) {
        updateRenderedMarkup(headerPresEl, renderActiveRoomHeaderSubtitleHTML(activeRoom, activeMeta));
      }
      const headerAvatarEl = document.getElementById('chat-header-avatar-slot');
      if (headerAvatarEl) {
        updateRenderedMarkup(headerAvatarEl, renderRoomAvatarWithPresenceHTML(activeRoom, activeMeta, 46));
      }
      const roomListContainer = document.getElementById('chat-room-list-items');
      if (roomListContainer && rooms.length && updateRenderedMarkup(roomListContainer, renderRoomListButtonsHTML(rooms, activeRoom, user))) {
        applyRoomListFilter();
        roomListContainer.querySelectorAll('[data-room-id]').forEach((btn) => {
          btn.addEventListener('click', () => {
            ui.selectedRoomId = btn.getAttribute('data-room-id');
            ui.mobileChatThreadOpen = true;
            ui.mobileSearchOpen = false;
            ui.editingMessageId = null;
            renderApp();
            if (window.innerWidth <= 920) {
              requestAnimationFrame(() => document.getElementById('chat-header-title')?.focus({ preventScroll: true }));
            }
          });
        });
      }
      return;
    }
  }
  renderApp({ preserveScroll: true });
}

async function performActionAndSync(type, payload, toastMessage) {
  dispatchOfflineAction(vaultState, { type, payload });
  vaultState = loadVault();
  renderApp({ preserveScroll: true });
  if (type === 'SEND_MESSAGE' || type === 'UPSERT_ROOM') {
    scrollChatToBottom();
  }
  if (!isOfflineActive()) {
    const res = await syncWithServer({ simulateOffline: false });
    if (res.status === 'unauthorized') throw new Error('Your secure session expired. Please sign in again.');
    if (res.status === 'forbidden') throw new Error('This account is not allowed to make that change.');
    if (res.vault) vaultState = res.vault;
    updateActiveViewWithoutDroppingInput();
  }
  if (toastMessage) showToast(toastMessage);
}

async function enrollAcceptedUserInRooms(profile) {
  if (!profile || !profile.id) return;
  const knownSubjectLower = new Set(getAllKnownSubjects().map((s) => s.toLowerCase()));

  // Only enroll students/teachers into study group rooms — parents stay in direct teacher channels
  if (profile.role !== 'parent') {
    for (const room of vaultState.rooms || []) {
      if (room.room_type !== 'group' || !room.subject) continue;
      const roomSubjLower = String(room.subject).trim().toLowerCase();
      if (!knownSubjectLower.has(roomSubjLower)) continue;
      if (!matchesUserSubject(profile, room.subject)) continue;
      if (!(room.participant_ids || []).includes(profile.id)) {
        const updatedParticipants = [...(room.participant_ids || []), profile.id];
        dispatchOfflineAction(vaultState, {
          type: 'UPSERT_ROOM',
          payload: {
            ...room,
            participant_ids: updatedParticipants,
            members_label: `${updatedParticipants.length} members · Study Group`
          }
        });
      }
    }
  }

  const matchingTeacherIds = (vaultState.profiles || [])
    .filter(
      (t) =>
        t.role === 'teacher' &&
        t.status === 'active' &&
        (t.subjects || []).some((ts) => matchesUserSubject(profile, ts))
    )
    .map((t) => t.id);

  const welcomeParticipants = Array.from(
    new Set([profile.id, 'adm-lerato', 'admin-1', 'admin-itutor', ...matchingTeacherIds])
  );

  const welcomeRoomId = `room-welcome-${profile.id}`;
  if (!(vaultState.rooms || []).some((r) => r.id === welcomeRoomId)) {
    const isPar = profile.role === 'parent';
    const child = isPar ? getParentLinkedChild(profile) : null;
    dispatchOfflineAction(vaultState, {
      type: 'UPSERT_ROOM',
      payload: {
        id: welcomeRoomId,
        room_type: 'direct',
        name: isPar
          ? `Teachers & Admissions · ${child ? child.name : profile.name}`
          : `Admissions & Support · ${profile.name}`,
        subject: child ? `${child.name} (${child.grade || 'Student'})` : profile.selected_plan || 'Welcome Channel',
        participant_ids: welcomeParticipants,
        members_label: isPar
          ? "Direct Parent Line · Child's Teachers & Admissions"
          : 'Direct Support · Admissions & Subject Educators',
        created_by_name: 'Admissions Office'
      }
    });
    dispatchOfflineAction(vaultState, {
      type: 'SEND_MESSAGE',
      payload: {
        id: `msg-welcome-${Date.now()}`,
        room_id: welcomeRoomId,
        sender_id: 'adm-lerato',
        sender_name: 'Lerato Sithole (Admissions)',
        sender_role: 'admissions',
        body: isPar
          ? `Welcome to i-tutor, ${profile.name}! Your parent portal is active${
              child ? ` and linked to ${child.name}` : ''
            }. Message us or your child's teachers here anytime.`
          : `Welcome to i-tutor, ${profile.name}! Your account has been accepted and activated. Your timetables & offline homework packs for ${(profile.subjects || []).join(', ') || 'your subjects'} are ready.`,
        attachments: [],
        created_at: new Date().toISOString()
      }
    });
  }
  vaultState = loadVault();
  if (!isOfflineActive()) {
    const res = await syncWithServer({ simulateOffline: false });
    if (res.vault) vaultState = res.vault;
  }
}

/* ==========================================================================
   1. QUICK, DISMISSIBLE BRAND INTRO
   ========================================================================== */

function runAnimatedSplash(rootEl, onDone) {
  const wordChars = [
    { ch: 't', delay: '0.42s' },
    { ch: 'u', delay: '0.46s' },
    { ch: 't', delay: '0.50s' },
    { ch: 'o', delay: '0.54s' },
    { ch: 'r', delay: '0.58s' }
  ];
  const prefersReducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches || false;
  const durationMs = prefersReducedMotion ? 120 : SPLASH_DURATION_MS;
  const splashAccountId = getActiveUser()?.id || 'visitor';
  let hasPresentedApp = false;
  let finishTimerId = 0;
  let didFinish = false;

  rootEl.innerHTML = `
    <main class="splash-screen" id="splash-screen" aria-label="i-tutor welcome">
      <button type="button" class="splash-skip-btn" id="splash-skip-btn" aria-label="Skip introduction and open i-tutor">Skip intro</button>
      <div class="splash-centerpiece">
        <div class="emblem-stage">
          <div class="emblem-aura"></div>
          ${renderEmblemSVG({ animated: true, uid: 'splash' })}
        </div>

        <h1 class="wordmark-row" aria-label="i-tutor">
          <span class="wm-i-wrap">
            <span class="wm-char" style="--char-delay: 0.34s">&#305;</span>
            <span class="wm-i-gold-dot" aria-hidden="true"></span>
          </span>
          <span class="wm-char wm-hyphen" style="--char-delay: 0.38s">-</span>
          ${wordChars
            .map((item) => `<span class="wm-char" style="--char-delay: ${item.delay}">${item.ch}</span>`)
            .join('')}
        </h1>

        <div class="slogan-wrap">
          <p class="slogan-text">Confidence in learning</p>
          <span class="slogan-shimmer" aria-hidden="true"></span>
        </div>

        <p class="splash-status" role="status" aria-live="polite">Preparing your workspace</p>
      </div>
    </main>
  `;

  // Sync in parallel with the brief intro. If it finishes after the first paint,
  // refresh only when doing so cannot discard a user's active edit.
  void syncWithServer({ simulateOffline: sessionState.simulateOffline })
    .then((res) => {
      if (!res?.vault || (getActiveUser()?.id || 'visitor') !== splashAccountId) return;
      const previousSignature = getVaultSyncSignature(vaultState);
      vaultState = res.vault;
      if (!hasPresentedApp || previousSignature === getVaultSyncSignature(vaultState) || ui.showAuthPortal) return;

      const activeElement = document.activeElement;
      const activeSearchId = activeElement?.matches?.('#global-search-input, #mobile-search-input') ? activeElement.id : '';
      const searchCaret = activeSearchId ? activeElement.selectionStart : null;
      const isEditingField = activeElement?.matches?.('input, textarea, select, [contenteditable="true"]') && !activeSearchId;
      const hasDirtyVisibleForm = [...rootEl.querySelectorAll('.stage-body form')].some((form) => {
        if (!form.getClientRects().length) return false;
        return [...form.elements].some((field) => {
          if (field.disabled || field.type === 'hidden') return false;
          if (field.type === 'checkbox' || field.type === 'radio') return field.checked !== field.defaultChecked;
          if (field.tagName === 'SELECT') {
            return [...field.options].some((option) => option.selected !== option.defaultSelected);
          }
          return 'value' in field && field.value !== field.defaultValue;
        });
      });
      if (isEditingField || hasDirtyVisibleForm || activeFloatingPopover || ui.editingMessageId) return;
      renderApp({ preserveScroll: true });
      if (activeSearchId) {
        const nextSearch = document.getElementById(activeSearchId);
        nextSearch?.focus({ preventScroll: true });
        if (nextSearch && Number.isInteger(searchCaret)) nextSearch.setSelectionRange(searchCaret, searchCaret);
      }
    })
    .catch(() => {});

  const splashEl = document.getElementById('splash-screen');
  const skipEl = document.getElementById('splash-skip-btn');

  function finishSplash() {
    if (didFinish) return;
    didFinish = true;
    clearTimeout(finishTimerId);
    splashEl?.classList.add('is-exiting');
    setTimeout(() => {
      hasPresentedApp = true;
      onDone();
    }, prefersReducedMotion ? 0 : SPLASH_EXIT_MS);
  }

  skipEl?.addEventListener('click', finishSplash, { once: true });
  finishTimerId = setTimeout(finishSplash, durationMs);
}

/* ==========================================================================
   2. CLEAN ACCOUNT PORTAL (DE-CLUTTERED SIGN IN / JOIN / VISITOR ACCESS)
   ========================================================================== */

function renderAuthPortal(rootEl, { animateCard = true } = {}) {
  const plans = vaultState.tuitionInfo?.plans || [];
  const joinDraft = ui.joinDraft || {};
  const joinRole = joinDraft.role || 'student';
  const joinSubjects = String(joinDraft.subjectsRaw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  rootEl.innerHTML = `
    <div class="auth-portal-shell">
      <div class="auth-portal-grid ${animateCard ? 'is-entering' : ''}">
        <section class="auth-brand-pane">
          <div class="auth-brand-top">
            <div class="auth-emblem-box">
              ${renderEmblemSVG({ animated: false, uid: 'auth', className: 'brand-emblem-svg' })}
            </div>
            <div>
              <h1 class="auth-hero-title">
                <span style="color:var(--gold);">i</span>-tutor
              </h1>
              <p class="auth-hero-sub">Confidence in learning</p>
            </div>
          </div>

          <p class="auth-hero-copy">
            Offline-ready learning workspace with PDF, Photo & Video homework packs, direct teacher chats, and built-in media readers.
          </p>

          <div class="auth-visitor-box">
            <span class="auth-visitor-kicker">Official Botswana Pula Prices</span>
            <p class="auth-visitor-copy">
              Return anytime to view Breakthrough Std 4–6 (P500), JCE (from P200), BGCSE / IGCSE (P750 Best 6) + P100 Registration & Flyers.
            </p>
            <button class="gold-cta-btn auth-visitor-btn" id="btn-enter-visitor">
              ${ICONS.tuition} <span>← Back to Prices & Flyers</span>
            </button>
          </div>
        </section>

        <section class="auth-form-pane">
          <div class="auth-tabs-grid">
            <button class="subtab-btn ${ui.authTab === 'signin' ? 'is-active' : ''}" data-auth-tab="signin">
              Sign In
            </button>
            <button class="subtab-btn ${ui.authTab === 'join' ? 'is-active' : ''}" data-auth-tab="join">
              Apply to Join
            </button>
          </div>

          ${
            ui.authError
              ? `<div class="worksheet-box" style="border-left-color:#D6453A;color:#B83228;font-weight:700;">${esc(
                  ui.authError
                )}</div>`
              : ''
          }
          ${
            ui.authSuccess
              ? `<div class="worksheet-box" style="border-left-color:#1E7E48;font-weight:700;">${esc(ui.authSuccess)}</div>`
              : ''
          }

          ${
            ui.authTab === 'signin'
              ? `
            <form class="form-stack animated-drop" id="account-signin-form">
              <label style="font-size:0.79rem;font-weight:750;">Email, Phone Number, or Full Name</label>
              <input class="field-input" name="identifier" placeholder="e.g. itutor@gmail.com" required />
              <label style="font-size:0.79rem;font-weight:750;">Password</label>
              <input class="field-input" type="password" name="pin" placeholder="Enter your password" autocomplete="current-password" required />
              <button class="dark-cta-btn" type="submit" style="padding:0.72rem;width:100%;">Sign In →</button>
            </form>

            <div class="auth-security-note">
              <strong>Secure account access</strong>
              <span>Your password is checked by the i-tutor server and is never downloaded to this device.</span>
            </div>
          `
              : `
            <form class="form-stack animated-drop" id="account-join-form">
              <p class="row-sub">Submit your details below — Admissions activates accounts in 1 click.</p>
              <div class="form-grid-2">
                <input class="field-input" name="name" value="${esc(joinDraft.name || '')}" placeholder="Full Name" required />
                <select class="field-input" name="role" required>
                  <option value="student" ${joinRole === 'student' ? 'selected' : ''}>Joining as Student</option>
                  <option value="parent" ${joinRole === 'parent' ? 'selected' : ''}>Joining as Parent</option>
                  <option value="teacher" ${joinRole === 'teacher' ? 'selected' : ''}>Joining as Teacher / Tutor</option>
                </select>
              </div>
              <div class="form-grid-2">
                <input class="field-input" type="email" name="email" value="${esc(joinDraft.email || '')}" placeholder="Email Address" required />
                <input class="field-input" name="phone" value="${esc(joinDraft.phone || '')}" placeholder="Phone / WhatsApp Number" required />
              </div>
              ${
                joinRole === 'parent'
                  ? `
                <input class="field-input" type="password" name="pin" value="${esc(joinDraft.pin || '')}" placeholder="Create password (8+ characters)" minlength="8" autocomplete="new-password" required />
                ${renderParentChildPickerHTML({
                  selectedChildId: joinDraft.linked_student_id || '',
                  unlistedChildName: joinDraft.child_unlisted_name || '',
                  allowUnlisted: true,
                  label: 'Choose Your Child (Student)'
                })}
              `
                  : joinRole === 'teacher'
                  ? `
                <div class="form-grid-2">
                  <input class="field-input" name="grade" value="${esc(joinDraft.grade || '')}" placeholder="Levels Taught (e.g. JCE & BGCSE)" required />
                  <input class="field-input" type="password" name="pin" value="${esc(joinDraft.pin || '')}" placeholder="Create password (8+ characters)" minlength="8" autocomplete="new-password" required />
                </div>
                ${renderSubjectPickerBoxHTML({
                  currentSubjects: joinSubjects,
                  inputName: 'subjectsRaw',
                  showAddBtn: false,
                  label: 'Subjects You Teach (tap chips to select)'
                })}
                <input type="hidden" name="selected_plan" value="Educator Application" />
              `
                  : `
                <div class="form-grid-2">
                  <input class="field-input" name="grade" value="${esc(joinDraft.grade || '')}" placeholder="Grade / Form (e.g. Form 5 / Grade 11)" required />
                  <input class="field-input" type="password" name="pin" value="${esc(joinDraft.pin || '')}" placeholder="Create password (8+ characters)" minlength="8" autocomplete="new-password" required />
                </div>
                ${renderSubjectPickerBoxHTML({
                  currentSubjects: joinSubjects,
                  inputName: 'subjectsRaw',
                  showAddBtn: false
                })}
                <select class="field-input" name="selected_plan">
                  ${plans
                    .map(
                      (p) =>
                        `<option value="${esc(p.name)}" ${
                          joinDraft.selected_plan === p.name ? 'selected' : ''
                        }>${esc(p.name)} (${esc(p.price)})</option>`
                    )
                    .join('')}
                </select>
              `
              }
              <input class="field-input" name="notes" value="${esc(joinDraft.notes || '')}" placeholder="${
                joinRole === 'parent' ? 'Relationship or message for Admissions (optional)...' : 'Goals or message for Admissions...'
              }" />
              <button class="dark-cta-btn" type="submit" style="padding:0.72rem;width:100%;">Submit Application →</button>
            </form>
          `
          }
        </section>
      </div>
      <div id="live-toast-host">
        ${ui.toast ? `<div class="toast-banner" role="status">${esc(ui.toast)}</div>` : ''}
      </div>
    </div>
  `;

  document.querySelectorAll('[data-auth-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.authTab = btn.getAttribute('data-auth-tab');
      ui.authError = '';
      renderApp({ preserveScroll: true });
    });
  });

  const visitorBtn = document.getElementById('btn-enter-visitor');
  if (visitorBtn) {
    visitorBtn.addEventListener('click', () => {
      sessionState.currentUserId = 'visitor';
      saveSession(sessionState);
      ui.showAuthPortal = false;
      ui.view = 'tuition';
      renderApp();
    });
  }

  const signinForm = document.getElementById('account-signin-form');
  if (signinForm) {
    signinForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(signinForm);
      const identifier = fd.get('identifier');
      const pin = fd.get('pin');
      const submitBtn = signinForm.querySelector('button[type="submit"]');

      if (isOfflineActive()) {
        ui.authError = 'Connect to the internet for a secure sign-in. Once signed in, your saved workspace remains available offline.';
        ui.authSuccess = '';
        renderApp({ preserveScroll: true });
        return;
      }

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Checking securely...';
      }
      try {
        const res = await loginAccount(identifier, pin);
        const discardedOutboxCount = prepareOutboxForUser(res.profile.id);
        const existingIndex = (vaultState.profiles || []).findIndex((profile) => profile.id === res.profile.id);
        if (existingIndex >= 0) vaultState.profiles[existingIndex] = { ...vaultState.profiles[existingIndex], ...res.profile };
        else vaultState.profiles = [res.profile, ...(vaultState.profiles || [])];
        saveVault(vaultState);
        sessionState.currentUserId = res.profile.id;
        saveSession(sessionState);
        ui.showAuthPortal = false;
        ui.authError = '';
        ui.authSuccess = '';
        ui.broadcastSubtab = res.profile.role === 'parent' ? 'attendance' : 'announcements';
        ui.view = getDefaultLandingView(res.profile);
        renderApp({ preserveScroll: false });
        showToast(
          discardedOutboxCount
            ? `Welcome back, ${res.profile.name}. ${discardedOutboxCount} unowned queued change${discardedOutboxCount === 1 ? ' was' : 's were'} removed for account safety.`
            : `Welcome back, ${res.profile.name}!`
        );

        const syncRes = await syncWithServer({ simulateOffline: false, forcePresence: true });
        if (syncRes.vault) {
          vaultState = syncRes.vault;
          updateActiveViewWithoutDroppingInput();
        }
      } catch (err) {
        ui.authError = err.message || 'Could not sign in. Please try again.';
        ui.authSuccess = '';
        renderApp({ preserveScroll: true });
      }
    });
  }

  const joinForm = document.getElementById('account-join-form');
  if (joinForm) {
    const snapshotJoinDraft = () => {
      const fd = new FormData(joinForm);
      const prev = ui.joinDraft || {};
      ui.joinDraft = {
        ...prev,
        name: String(fd.get('name') ?? prev.name ?? ''),
        role: String(fd.get('role') ?? prev.role ?? 'student'),
        email: String(fd.get('email') ?? prev.email ?? ''),
        phone: String(fd.get('phone') ?? prev.phone ?? ''),
        pin: String(fd.get('pin') ?? prev.pin ?? ''),
        grade: fd.has('grade') ? String(fd.get('grade') || '') : String(prev.grade || ''),
        subjectsRaw: fd.has('subjectsRaw') ? String(fd.get('subjectsRaw') || '') : String(prev.subjectsRaw || ''),
        selected_plan: fd.has('selected_plan')
          ? String(fd.get('selected_plan') || '')
          : String(prev.selected_plan || ''),
        linked_student_id: fd.has('linked_student_id')
          ? String(fd.get('linked_student_id') || '')
          : String(prev.linked_student_id || ''),
        child_unlisted_name: fd.has('child_unlisted_name')
          ? String(fd.get('child_unlisted_name') || '')
          : String(prev.child_unlisted_name || ''),
        notes: String(fd.get('notes') ?? prev.notes ?? '')
      };
    };

    const roleSelect = joinForm.querySelector('select[name="role"]');
    roleSelect?.addEventListener('change', () => {
      snapshotJoinDraft();
      renderApp({ preserveScroll: true });
    });

    bindParentChildPickerEvents(joinForm);

    joinForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(joinForm);
      const role = String(fd.get('role') || 'student');
      const subjects = String(fd.get('subjectsRaw') || '')
        .split(',')
        .map((s) => normalizeSubjectLabel(s))
        .filter(Boolean);

      let resolvedGrade = String(fd.get('grade') || '').trim();
      let resolvedSubjects = subjects;
      let resolvedPlan = String(fd.get('selected_plan') || '').trim();
      let resolvedLinkedStudentId = '';
      let resolvedSubtitle = `${resolvedGrade} · ${role.charAt(0).toUpperCase() + role.slice(1)}`;
      let resolvedNotes = String(fd.get('notes') || '').trim() || 'Applied via in-app registration.';

      if (role === 'parent') {
        const pickedChildId = String(fd.get('linked_student_id') || '').trim();
        const unlistedChild = String(fd.get('child_unlisted_name') || '').trim();
        const pickerBox = joinForm.querySelector('[data-child-picker-box]');

        if (!pickedChildId || (pickedChildId === '__unlisted__' && !unlistedChild)) {
          pickerBox?.classList.add('is-field-invalid');
          if (pickedChildId === '__unlisted__') {
            joinForm.querySelector('input[name="child_unlisted_name"]')?.focus();
            showToast("Please enter your child's full name and level.");
          } else {
            showToast('Please choose your child from the student list.');
          }
          return;
        }

        if (pickedChildId === '__unlisted__') {
          resolvedLinkedStudentId = '';
          resolvedGrade = 'Parent';
          resolvedSubjects = [];
          resolvedPlan = `Child: ${unlistedChild}`;
          resolvedSubtitle = `Parent of ${unlistedChild}`;
          resolvedNotes = `Requested child link: ${unlistedChild}. ${resolvedNotes}`;
        } else {
          const childProfile = (vaultState.profiles || []).find((p) => p.id === pickedChildId);
          resolvedLinkedStudentId = pickedChildId;
          resolvedGrade = childProfile?.grade || 'Parent';
          resolvedSubjects = Array.isArray(childProfile?.subjects) ? [...childProfile.subjects] : [];
          resolvedPlan = childProfile?.selected_plan || 'Linked to Child';
          resolvedSubtitle = childProfile
            ? `Parent of ${childProfile.name}${childProfile.grade ? ` (${childProfile.grade})` : ''}`
            : 'Parent Account';
        }
      } else if (role === 'teacher') {
        resolvedPlan = 'Educator Application';
        resolvedSubtitle = `${resolvedGrade || 'Educator'} · Teacher`;
      }

      if (isOfflineActive()) {
        ui.authError = 'Connect to the internet to submit a secure account application.';
        renderApp({ preserveScroll: true });
        return;
      }
      const application = {
        name: String(fd.get('name') || '').trim(),
        role,
        subtitle: resolvedSubtitle,
        grade: resolvedGrade,
        password: String(fd.get('pin') || ''),
        email: String(fd.get('email') || '').trim(),
        phone: String(fd.get('phone') || '').trim(),
        subjects: resolvedSubjects,
        selected_plan: resolvedPlan,
        linked_student_id: resolvedLinkedStudentId,
        notes: resolvedNotes
      };
      const submitButton = joinForm.querySelector('button[type="submit"]');
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = 'Sending securely...';
      }
      try {
        await registerAccountApplication(application);
        ui.joinDraft = null;
        ui.authError = '';
        ui.authSuccess = `Application received for ${application.name}! Status: Pending Admissions Approval.`;
        ui.authTab = 'signin';
        renderApp({ preserveScroll: true });
      } catch (err) {
        ui.authError = err.message || 'Could not submit your application.';
        ui.authSuccess = '';
        renderApp({ preserveScroll: true });
      }
    });
  }

  // Subject Picker Chips inside Apply to Join
  rootEl.querySelectorAll('[data-toggle-subj-chip]').forEach((chipBtn) => {
    chipBtn.addEventListener('click', () => {
      const subj = chipBtn.getAttribute('data-toggle-subj-chip') || '';
      const box = chipBtn.closest('[data-subj-picker-box]');
      const inputEl = box?.querySelector('input[name="subjectsRaw"]');
      if (!subj || !inputEl) return;
      const list = String(inputEl.value || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const idx = list.findIndex((s) => s.toLowerCase() === subj.toLowerCase());
      if (idx >= 0) {
        list.splice(idx, 1);
        chipBtn.classList.remove('is-selected');
      } else {
        list.push(subj);
        chipBtn.classList.add('is-selected');
      }
      inputEl.value = list.join(', ');
    });
  });

  enhanceInAppControls(rootEl);
}

/* ==========================================================================
   3. ADMISSIONS & ACCOUNT MANAGEMENT (CLEAN 1-CLICK APPROVAL + ⋯ MENUS)
   ========================================================================== */

function buildAdmissionsStage(user) {
  const isSuper = canEditEverything(user);
  if (!isSuper) {
    return `<section class="panel-card"><p class="row-sub">Admissions & Account Directory is restricted to Admissions & Admin staff.</p></section>`;
  }

  const allProfiles = vaultState.profiles || [];
  const pendingApplicants = allProfiles.filter((p) => p.status === 'pending');
  const enquiries = vaultState.enquiries || [];
  const combinedQuery = (ui.directorySearch || ui.searchQuery || '').trim().toLowerCase();
  const filteredAccounts = allProfiles.filter((p) => {
    const roleOk = ui.roleFilter === 'all' || p.role === ui.roleFilter;
    const searchOk =
      !combinedQuery ||
      (p.name || '').toLowerCase().includes(combinedQuery) ||
      (p.email || '').toLowerCase().includes(combinedQuery) ||
      (p.role || '').toLowerCase().includes(combinedQuery) ||
      (p.subjects || []).some((s) => s.toLowerCase().includes(combinedQuery));
    return roleOk && searchOk;
  });

  const editingAcc = ui.editingAccountId ? allProfiles.find((p) => p.id === ui.editingAccountId) : null;
  const accDraft = { ...(editingAcc || {}), ...(ui.accFormDraft || {}) };
  const accFormRole = accDraft.role || 'student';
  const accFormSubjects = Array.isArray(accDraft.subjects)
    ? accDraft.subjects
    : String(accDraft.subjectsRaw || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  const plans = vaultState.tuitionInfo?.plans || [];
  const describeParentChild = (acc) => {
    if (acc.role !== 'parent') return '';
    const stu = allProfiles.find((s) => s.id === acc.linked_student_id);
    if (stu) return `Child: ${stu.name}${stu.grade ? ` (${stu.grade})` : ''}`;
    return acc.subtitle || 'Child link pending';
  };

  return `
    <div class="page-header-row">
      <div>
        <h1>Admissions & Accounts</h1>
        <p>Approve applicants in 1 click or manage any Student, Parent, Teacher, or Staff account.</p>
      </div>
      <div class="action-cluster">
        <button class="dark-cta-btn" id="btn-toggle-new-account">
          ${ICONS.plus} ${ui.showNewAccountForm || editingAcc ? 'Close' : 'New Account'}
        </button>
        ${renderSubjectOptions()}
      </div>
    </div>

    ${
      ui.temporaryCredential
        ? `
      <section class="panel-card secure-credential-card" role="status">
        <div>
          <span class="pill-badge">One-time credential</span>
          <h2 class="panel-title">Share this temporary password with ${esc(ui.temporaryCredential.name)}</h2>
          <p class="row-sub">It is shown only here. Ask the user to change it from My Account after signing in.</p>
        </div>
        <code class="temporary-password-value">${esc(ui.temporaryCredential.password)}</code>
        <div class="action-cluster">
          <button type="button" class="outline-btn" data-copy-temp-password="1">Copy password</button>
          <button type="button" class="text-link-btn" data-dismiss-temp-password="1">Dismiss</button>
        </div>
      </section>
    `
        : ''
    }

    ${
      ui.showNewAccountForm || editingAcc
        ? `
      <form class="panel-card form-stack" id="upsert-account-form">
        <div class="panel-head">
          <h2 class="panel-title">${editingAcc ? `Edit Account · ${esc(editingAcc.name)}` : 'Create Active Account'}</h2>
          <button type="button" class="outline-btn" id="btn-cancel-account-edit">Cancel</button>
        </div>
        <input type="hidden" name="id" value="${esc(editingAcc?.id || '')}" />
        ${renderAvatarPickerHTML({
          profile: accDraft.name ? accDraft : editingAcc || { name: 'New Account' },
          stagedAvatar: ui.stagedAccAvatar,
          scope: 'admin'
        })}
        <div class="form-grid-2">
          <input class="field-input" name="name" value="${esc(accDraft.name || '')}" placeholder="Full Name" required />
          <select class="field-input" name="role" required>
            ${['student', 'parent', 'teacher', 'admissions', 'admin']
              .map(
                (r) =>
                  `<option value="${r}" ${accFormRole === r ? 'selected' : ''}>Role: ${r.toUpperCase()}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="form-grid-2">
          <input class="field-input" name="email" value="${esc(accDraft.email || '')}" placeholder="Email Address" required />
          <input class="field-input" name="phone" value="${esc(accDraft.phone || '')}" placeholder="Phone / WhatsApp" />
        </div>
        <div class="form-grid-2">
          <input class="field-input" type="password" name="new_password" value="${esc(accDraft.new_password || '')}" minlength="8" autocomplete="new-password" placeholder="${editingAcc ? 'New password (leave blank to keep current)' : 'Temporary password (8+ characters)'}" ${editingAcc ? '' : 'required'} />
          <select class="field-input" name="status">
            ${['active', 'pending', 'suspended', 'declined']
              .map(
                (st) =>
                  `<option value="${st}" ${(accDraft.status || 'active') === st ? 'selected' : ''}>Status: ${st.toUpperCase()}</option>`
              )
              .join('')}
          </select>
        </div>
        ${
          accFormRole === 'parent'
            ? `
          ${renderParentChildPickerHTML({
            selectedChildId: accDraft.linked_student_id || '',
            unlistedChildName: accDraft.child_unlisted_name || '',
            allowUnlisted: true,
            label: 'Choose Child (Student)'
          })}
          <input class="field-input" name="subtitle" value="${esc(accDraft.subtitle || '')}" placeholder="Parent Headline (auto-filled from child if left blank)" />
        `
            : `
          <div class="form-grid-2">
            <input class="field-input" name="grade" value="${esc(accDraft.grade || 'Grade 12')}" placeholder="Grade / Department" />
            <input class="field-input" name="subtitle" value="${esc(accDraft.subtitle || '')}" placeholder="Profile Subtitle" />
          </div>
          ${renderSubjectPickerBoxHTML({
            currentSubjects: accFormSubjects,
            inputName: 'subjectsRaw',
            showAddBtn: true
          })}
          ${
            accFormRole === 'student'
              ? `
            <select class="field-input" name="selected_plan">
              <option value="${esc(accDraft.selected_plan || '')}">${esc(
                  accDraft.selected_plan || 'Select Tuition Plan'
                )}</option>
              ${plans.map((p) => `<option value="${esc(p.name)}">${esc(p.name)} (${esc(p.price)})</option>`).join('')}
            </select>
          `
              : `<input type="hidden" name="selected_plan" value="Staff" />`
          }
        `
        }
        <input class="field-input" name="notes" value="${esc(accDraft.notes || '')}" placeholder="Admissions / Learner Notes" />
        <button class="dark-cta-btn" type="submit">${ICONS.check} Save Account</button>
      </form>
    `
        : ''
    }

    <section class="panel-card">
      <div class="panel-head">
        <h2 class="panel-title">Pending Applications (${pendingApplicants.length})</h2>
        <span class="pill-badge">1-Click Approval</span>
      </div>
      ${
        pendingApplicants.length === 0
          ? `<p class="row-sub">All applications have been reviewed.</p>`
          : pendingApplicants
              .map(
                (app) => `
            <div class="list-row">
              <div class="list-row-col">
                <span class="row-title">
                  ${esc(app.name)}
                  <span class="status-chip pending">${esc(app.role)}</span>
                </span>
                <span class="row-sub">${
                  app.role === 'parent'
                    ? `${esc(describeParentChild(app))} · Subjects: ${esc(
                        (app.subjects || []).join(', ') || 'Inherited from child'
                      )}`
                    : `${esc(app.grade)} · ${esc(app.selected_plan || 'Standard')} · ${esc(
                        (app.subjects || []).join(', ') || 'General'
                      )}`
                }</span>
                <span class="row-sub">${esc(app.email)} · ${esc(app.phone)}</span>
              </div>
              <div class="action-cluster">
                <button class="approve-btn" data-approve-acc="${esc(app.id)}">✓ Accept</button>
                ${renderMoreMenu(`
                  <button type="button" class="more-menu-item" data-edit-acc="${esc(app.id)}">${ICONS.edit} Edit Details</button>
                  <button type="button" class="more-menu-item is-danger" data-decline-acc="${esc(app.id)}">${ICONS.trash} Decline</button>
                `)}
              </div>
            </div>
          `
              )
              .join('')
      }
    </section>

    ${
      enquiries.length > 0
        ? `
      <section class="panel-card">
        <div class="panel-head">
          <h2 class="panel-title">Tuition Enquiries (${enquiries.length})</h2>
        </div>
        ${enquiries
          .map((eq) => {
            if (ui.editingEnquiryId === eq.id) {
              return `
                <form class="list-row form-stack edit-enquiry-form" data-eq-id="${esc(eq.id)}" style="align-items:stretch;">
                  <div class="form-grid-2">
                    <input class="field-input" name="full_name" value="${esc(eq.full_name)}" required />
                    <input class="field-input" name="contact_detail" value="${esc(eq.contact_detail)}" required />
                  </div>
                  <div class="form-grid-2">
                    <input class="field-input" name="student_grade" value="${esc(eq.student_grade)}" />
                    <input class="field-input" name="selected_plan" value="${esc(eq.selected_plan)}" />
                  </div>
                  <input class="field-input" name="message" value="${esc(eq.message)}" />
                  <div class="action-cluster">
                    <button class="dark-cta-btn" type="submit">Save</button>
                    <button class="outline-btn" type="button" data-cancel-eq>Cancel</button>
                  </div>
                </form>
              `;
            }
            return `
              <div class="list-row">
                <div class="list-row-col">
                  <span class="row-title">${esc(eq.full_name)} · ${esc(eq.student_grade)} (${esc(eq.selected_plan)})</span>
                  <span class="row-sub">${esc(eq.contact_detail)} — "${esc(eq.message)}"</span>
                </div>
                <div class="action-cluster">
                  ${
                    eq.status === 'accepted'
                      ? `<span class="status-chip active">Enrolled ✓</span>`
                      : `<button class="approve-btn" data-convert-eq="${esc(eq.id)}">✓ Enroll</button>`
                  }
                  ${renderMoreMenu(`
                    <button type="button" class="more-menu-item" data-edit-eq="${esc(eq.id)}">${ICONS.edit} Edit</button>
                    <button type="button" class="more-menu-item is-danger" data-del-eq="${esc(eq.id)}">${ICONS.trash} Delete</button>
                  `)}
                </div>
              </div>
            `;
          })
          .join('')}
      </section>
    `
        : ''
    }

    <section class="panel-card">
      <div class="panel-head">
        <h2 class="panel-title">Directory (${filteredAccounts.length})</h2>
        <button type="button" class="text-link-btn" data-nav="subjects">Manage by Subject →</button>
      </div>

      <div class="directory-filter-row">
        <input
          type="search"
          class="field-input"
          id="directory-search-input"
          placeholder="Search name, email, subject..."
          value="${esc(ui.directorySearch)}"
        />
        <select class="field-input" id="role-filter-select" aria-label="Filter accounts by role">
          ${['all', 'student', 'parent', 'teacher', 'admissions', 'admin']
            .map(
              (r) => `<option value="${r}" ${ui.roleFilter === r ? 'selected' : ''}>${
                r === 'all' ? 'All Roles' : `${formatRoleLabel(r)}s`
              }</option>`
            )
            .join('')}
        </select>
      </div>

      <div class="form-stack">
        ${filteredAccounts
          .map(
            (acc) => `
          <div class="list-row">
            <div class="list-row-lead">
              ${renderAvatarHTML(acc, { size: 38, showPresence: acc.status === 'active' })}
              <div class="list-row-col">
                <span class="row-title">
                  <span>${esc(acc.name)}</span>
                  <span class="muted-pill">${esc(formatRoleLabel(acc.role))}</span>
                  <span class="status-chip ${esc(acc.status || 'active')}">${esc(acc.status || 'active')}</span>
                  ${acc.status === 'active' ? renderPresencePillHTML(acc, { compact: true }) : ''}
                </span>
                <span class="row-sub">${
                  acc.role === 'parent'
                    ? `${esc(describeParentChild(acc))} · ${esc(acc.email || '—')}`
                    : `${esc(acc.subtitle || acc.grade)} · ${esc(acc.email || '—')} · Subjects: ${esc(
                        (acc.subjects || []).join(', ') || '—'
                      )}`
                }</span>
              </div>
            </div>
            <div class="action-cluster">
              ${
                acc.status !== 'active'
                  ? `<button class="approve-btn" data-approve-acc="${esc(acc.id)}">✓ Activate</button>`
                  : `<button type="button" class="row-edit-mini-btn" data-edit-acc="${esc(acc.id)}">Edit</button>`
              }
              ${renderMoreMenu(`
                <button type="button" class="more-menu-item" data-edit-acc="${esc(acc.id)}">${ICONS.edit} Edit Account & Icon</button>
                ${
                  acc.id !== user.id
                    ? `<button type="button" class="more-menu-item is-danger" data-del-acc="${esc(acc.id)}">${ICONS.trash} Delete Account</button>`
                    : ''
                }
              `)}
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    </section>
  `;
}

/* ==========================================================================
   4. MY ACCOUNT SETTINGS VIEW
   ========================================================================== */

function refreshAndroidUpdateControls(state) {
  const status = document.getElementById('app-update-status');
  const check = document.getElementById('check-app-update');
  const install = document.getElementById('install-app-update');
  const progress = document.getElementById('app-update-progress');
  if (status) status.textContent = state.status;
  if (progress) {
    progress.hidden = !state.progressVisible;
    if (state.progressPercent === null) progress.removeAttribute('value');
    else progress.value = state.progressPercent;
  }
  if (check) check.disabled = state.checking || state.installing;
  if (install) {
    install.hidden = !state.availableVersion;
    install.disabled = state.checking || state.installing;
  }
}

const androidUpdateController = createAndroidUpdateController({
  check: checkForAndroidUpdate,
  install: installAndroidUpdate,
  onChange: refreshAndroidUpdateControls
});

function renderAndroidUpdates() {
  if (!isNativeApp()) return '';
  const state = androidUpdateController.state;
  return `<section class="panel-card form-stack" aria-label="App updates">
    <h2 class="panel-title">App updates</h2>
    <p class="row-sub" id="app-update-status" aria-live="polite">${esc(state.status)}</p>
    <progress id="app-update-progress" class="app-update-progress" aria-label="Update download progress" max="100" ${state.progressVisible ? '' : 'hidden'} ${state.progressPercent === null ? '' : `value="${state.progressPercent}"`}></progress>
    <button class="outline-btn" type="button" id="check-app-update" ${state.checking || state.installing ? 'disabled' : ''}>Check for updates</button>
    <button class="dark-cta-btn" type="button" id="install-app-update" ${state.availableVersion ? '' : 'hidden'} ${state.checking || state.installing ? 'disabled' : ''}>Download and install update</button>
  </section>`;
}

function buildMyAccountStage(user) {
  if (ui.accountPanelUserId !== user.id) {
    ui.accountPanelUserId = user.id;
    ui.accountPanels = { profile: false, notifications: false, backup: false, security: null };
  }
  if (user.role === 'visitor') {
    return `
      <div class="page-header-row"><div><h1>My Account</h1><p>Sign in or manage your app.</p></div></div>
      <section class="panel-card account-welcome">
        <h2 class="panel-title">Welcome to i-tutor</h2>
        <p class="row-sub">Sign in or apply to join.</p>
        <div class="action-cluster">
          <button class="dark-cta-btn" id="btn-go-join-portal">Apply to Join</button>
          <button class="outline-btn" id="btn-go-signin-portal">Sign In</button>
        </div>
      </section>
      ${renderAndroidUpdates()}
    `;
  }

  return `
    <div class="page-header-row account-page-header">
      <div><h1>My Account</h1><p>Your profile and settings, all in one place.</p></div>
      <button class="outline-btn" id="btn-signout-main">${ICONS.logout} Switch Account</button>
    </div>

    <section class="panel-card account-identity">
      ${renderAvatarHTML(user, { size: 48, overrideAvatar: ui.stagedMyAvatar })}
      <div><h2 class="panel-title">${esc(user.name)}</h2><span class="account-identity-role">${esc(user.role)}</span></div>
    </section>

    <details class="panel-card account-disclosure" data-account-panel="profile" ${ui.accountPanels.profile ? 'open' : ''}>
      <summary><span><strong>Profile & icon</strong><small>Edit your details and photo</small></span><span class="account-chevron" aria-hidden="true">⌄</span></summary>
    <form class="form-stack account-panel-content" id="my-profile-form">
      ${renderAvatarPickerHTML({ profile: user, stagedAvatar: ui.stagedMyAvatar, scope: 'self' })}

      <div class="form-grid-2">
        <div>
          <label class="row-sub">Full Name</label>
          <input class="field-input" name="name" value="${esc(user.name)}" required />
        </div>
        <div>
          <label class="row-sub">Email Address</label>
          <input class="field-input" name="email" value="${esc(user.email || '')}" required />
        </div>
      </div>

      <div>
        <label class="row-sub">Phone / WhatsApp</label>
        <input class="field-input" name="phone" value="${esc(user.phone || '')}" />
      </div>

      ${
        user.role === 'parent'
          ? `
        <div>
          <label class="row-sub">Profile Headline</label>
          <input class="field-input" name="subtitle" value="${esc(user.subtitle || '')}" placeholder="e.g. Parent of Thabo Mokoena" />
        </div>
        ${renderParentChildPickerHTML({
          selectedChildId: user.linked_student_id || '',
          allowUnlisted: false,
          label: 'My Child (Linked Student)'
        })}
      `
          : `
        <div class="form-grid-2">
          <div>
            <label class="row-sub">Grade / Department</label>
            <input class="field-input" name="grade" value="${esc(user.grade || '')}" />
          </div>
          <div>
            <label class="row-sub">Profile Headline / Stream</label>
            <input class="field-input" name="subtitle" value="${esc(user.subtitle || '')}" />
          </div>
        </div>

        ${renderSubjectPickerBoxHTML({
          currentSubjects: user.subjects || [],
          inputName: 'subjectsRaw',
          showAddBtn: isStaff(user)
        })}
      `
      }

      <button class="dark-cta-btn" type="submit" style="align-self:flex-start;">${ICONS.check} Save Changes</button>
    </form>

    </details>

    ${renderAndroidUpdates()}

    <details class="panel-card account-disclosure" data-account-panel="notifications" ${ui.accountPanels.notifications ? 'open' : ''}>
      <summary><span><strong>Notifications & sounds</strong><small>Choose how i-tutor alerts you</small></span><span class="account-chevron" aria-hidden="true">⌄</span></summary>
    <section class="form-stack account-panel-content" aria-label="Notification preferences">
      <p class="row-sub">${isNativeApp() ? 'Closed-app message alerts require Google Play services and server setup. Phones without Google services need a different notification solution.' : 'Get message alerts even when i-tutor is closed. On iPhone/iPad (iOS 16.4+), add i-tutor to your Home Screen and open it there first.'}</p>
      <label><input type="checkbox" data-alert-setting="enabled" ${getAlertSettings(user.id).enabled ? 'checked' : ''} /> New-message alerts</label>
      <label><input type="checkbox" data-alert-setting="sound" ${getAlertSettings(user.id).sound ? 'checked' : ''} /> Message sounds</label>
      <label><input type="checkbox" data-alert-setting="browser" ${getAlertSettings(user.id).browser && getPushDevice()?.userId === user.id ? 'checked' : ''} /> Notify me when the app is closed (permission required)</label>
      <button class="outline-btn" type="button" id="test-notification-sound">Test sound</button>
      <p class="row-sub">Lock-screen alerts hide message text. Your phone controls notification sounds; Silent Mode, Do Not Disturb, and browser restrictions still apply.</p>
    </section>
    </details>

    <details class="panel-card account-disclosure" data-account-panel="backup" ${ui.accountPanels.backup ? 'open' : ''}>
      <summary><span><strong>Study backup</strong><small>Save or restore this account’s study notes and drafts</small></span><span class="account-chevron" aria-hidden="true">⌄</span></summary>
      <section class="form-stack account-panel-content">
        <p class="row-sub">Save your private study notes, drafts and checklist to a file. This file is not encrypted: keep it somewhere private.</p>
        <p class="row-sub">Cloud records, messages, attachments and unsynced changes are not included. Sync those separately; this is not a full app backup.</p>
        <button class="outline-btn" type="button" data-study-backup-save>Save study backup</button>
        <label class="outline-btn upload-picker-label">Restore study backup<input type="file" id="study-backup-restore" accept="application/json,.json" hidden /></label>
      </section>
    </details>

    <details class="panel-card account-disclosure" data-account-panel="security" ${(ui.accountPanels.security ?? user.must_change_password) ? 'open' : ''}>
      <summary><span><strong>Password & security</strong><small>${user.must_change_password ? 'Please change your temporary password' : 'Change your password'}</small></span><span class="account-chevron" aria-hidden="true">⌄</span></summary>

    <form class="form-stack account-panel-content" id="change-password-form">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Password & Security</h2>
          <p class="row-sub">Passwords are checked securely on the server and are never included in workspace downloads.</p>
        </div>
        <span class="status-chip active">Protected</span>
      </div>
      ${user.must_change_password ? '<div class="worksheet-box security-warning">Please replace your temporary password now.</div>' : ''}
      <input class="field-input" type="password" name="current_password" autocomplete="current-password" placeholder="Current password" required />
      <div class="form-grid-2">
        <input class="field-input" type="password" name="new_password" minlength="8" autocomplete="new-password" placeholder="New password (8+ characters)" required />
        <input class="field-input" type="password" name="confirm_password" minlength="8" autocomplete="new-password" placeholder="Confirm new password" required />
      </div>
      <button class="dark-cta-btn" type="submit" style="align-self:flex-start;">Update Password</button>
    </form>
    </details>
  `;
}

/* ==========================================================================
   5. OVERVIEW HUB (CALM, BREATHABLE, ZERO REDUNDANT BUTTONS)
   ========================================================================== */

function renderHomeworkReminderCard(student, assignments, submissions) {
  if (!student) return '';
  const summary = buildProgressSummary({ student, assignments, submissions });
  const reminders = summary.reminders.filter(item => item.kind === 'homework').slice(0, 3);
  return `<section class="panel-card">
    <div class="panel-head"><h2 class="panel-title">Homework reminders</h2><button type="button" class="text-link-btn" data-nav="progress">See all →</button></div>
    ${reminders.length ? reminders.map(item => `<button type="button" class="list-row clickable-list-row" data-jump-assign="${esc(item.id)}"><span class="list-row-col"><strong class="row-title">${esc(item.title)}</strong><span class="row-sub">${esc(item.subject)} · ${esc(item.detail)}</span></span><span class="pill-badge">Open →</span></button>`).join('') : '<p class="row-sub">No outstanding homework in this view.</p>'}
    <p class="row-sub">For phone calendar alerts, open Progress & Reminders and tap Add Reminders.</p>
  </section>`;
}

function renderMarkingQueue(assignments, submissions) {
  const queue = buildMarkingQueue(assignments, submissions);
  const homework = upcomingTeacherHomework(assignments);
  return `<section class="panel-card">
    <div class="panel-head"><h2 class="panel-title">Teacher dashboard · To mark</h2><span class="pill-badge">${queue.length}</span></div>
    ${queue.length ? queue.slice(0, 6).map(({ assignment, submission }) => `<button type="button" class="list-row clickable-list-row" data-jump-assign="${esc(assignment.id)}"><span class="list-row-col"><strong class="row-title">${esc(submission.student_name || 'Student')} · ${esc(assignment.title)}</strong><span class="row-sub">${esc(assignment.subject || 'General')} · Awaiting marking</span></span><span class="pill-badge">Mark →</span></button>`).join('') : '<p class="row-sub">No submissions are waiting for marking.</p>'}
    ${queue.length > 6 ? '<button type="button" class="text-link-btn" data-nav="assignments">See all submissions →</button>' : ''}
    <div class="panel-head"><h3 class="panel-title">Homework by due date</h3><button type="button" class="text-link-btn" data-nav="assignments">See all →</button></div>
    ${homework.length ? homework.slice(0, 3).map(assignment => `<button type="button" class="list-row clickable-list-row" data-jump-assign="${esc(assignment.id)}"><span class="list-row-col"><strong class="row-title">${esc(assignment.title)}</strong><span class="row-sub">${esc(assignment.subject || 'General')} · Due ${esc(assignment.due_date)}</span></span><span class="pill-badge">Open →</span></button>`).join('') : '<p class="row-sub">No dated homework to show.</p>'}
  </section>`;
}

function buildOverviewStage(user) {
  if (user.role === 'visitor') {
    const info = vaultState.tuitionInfo;
    return `
      <section class="panel-card" style="background:linear-gradient(135deg, rgba(242,183,40,0.22), var(--surface-ivory));">
        <span class="pill-badge" style="align-self:flex-start;">Public Preview</span>
        <h1 style="font-size:1.55rem;font-weight:850;letter-spacing:-0.03em;">${esc(info.headline)}</h1>
        <p style="font-size:0.9rem;color:var(--charcoal-soft);line-height:1.5;">${esc(info.intro)}</p>
        <div class="action-cluster" style="margin-top:0.25rem;">
          <button class="dark-cta-btn" id="visitor-apply-cta">${ICONS.plus} Apply to Join</button>
          <button class="outline-btn" data-nav="tuition">Tuition & Contacts</button>
        </div>
      </section>
    `;
  }

  const avgConf = getOverallConfidence(personalState);
  const weakest = getWeakestSubject(personalState);
  const pendingAdmissions = getPendingAdmissionsCount();
  const visibleAssignments = getVisibleAssignments(user);
  const visibleNotes = getVisibleNotes(user);
  const visibleFlashcards = getVisibleFlashcards(user);
  const visibleTimetables = getVisibleTimetables(user);
  const visibleAssignIds = new Set(visibleAssignments.map((a) => a.id));
  const mySubs = (vaultState.submissions || []).filter((s) => s.student_id === user.id);
  const pendingCount = visibleAssignments.filter((a) => !mySubs.some((s) => s.assignment_id === a.id)).length;
  const ungradedCount = (vaultState.submissions || []).filter(
    (s) => s.status !== 'graded' && visibleAssignIds.has(s.assignment_id)
  ).length;
  const visibleRooms = getVisibleRooms(user);
  const attendanceRecords = getVisibleAttendance(user);
  const presentRatio = attendanceRecords.length
    ? Math.round((attendanceRecords.filter((a) => a.status === 'present').length / attendanceRecords.length) * 100)
    : 100;
  const visibleBroadcasts = getVisibleBroadcasts(user);
  const latestBroadcast = visibleBroadcasts[0];

  if (user.role === 'parent') {
    const child = getParentLinkedChild(user);
    const childSubs = child
      ? (vaultState.submissions || []).filter((s) => s.student_id === child.id && visibleAssignIds.has(s.assignment_id))
      : [];
    const gradedSubs = childSubs.filter((s) => s.status === 'graded');
    const latestGraded = gradedSubs[0] || null;
    const latestGradedAsg = latestGraded
      ? visibleAssignments.find((a) => a.id === latestGraded.assignment_id)
      : null;
    const pendingChildHw = visibleAssignments.filter(
      (a) => !childSubs.some((s) => s.assignment_id === a.id)
    ).length;

    const parentKpis = [
      {
        label: 'Attendance',
        value: attendanceRecords.length ? `${presentRatio}%` : 'On Track',
        foot: `${attendanceRecords.length} class ${attendanceRecords.length === 1 ? 'log' : 'logs'}`,
        go: 'broadcasts'
      },
      {
        label: 'Marks & Feedback',
        value: latestGraded
          ? `${latestGraded.marks_awarded}/${latestGradedAsg ? latestGradedAsg.max_marks : 20}`
          : `${gradedSubs.length} Graded`,
        foot: 'Teacher feedback',
        go: 'assignments'
      },
      {
        label: "Child's Homework",
        value: pendingChildHw ? `${pendingChildHw} Due` : 'All Done ✓',
        foot: `${childSubs.length} submitted`,
        go: 'assignments'
      },
      {
        label: 'Teacher Chats',
        value: `${visibleRooms.length} Direct`,
        foot: 'Message teachers',
        go: 'messages'
      }
    ];

    return `
      ${
        latestBroadcast
          ? `
        <button class="broadcast-ribbon" data-nav="broadcasts">
          <div class="ribbon-left">
            <div class="ribbon-icon">${ICONS.broadcast}</div>
            <div style="min-width:0;">
              <div class="ribbon-tag">Academy Notice · ${esc(latestBroadcast.author_name)}</div>
              <div class="ribbon-headline">${esc(latestBroadcast.title)} — ${esc(latestBroadcast.body)}</div>
            </div>
          </div>
        </button>
      `
          : ''
      }

      <div class="page-header-row">
        <div>
          <h1>Welcome, ${esc(getGreetingName(user))}</h1>
          <p>${esc(child ? `Parent of ${child.name} (${child.grade || 'Student'})` : user.subtitle || 'Parent Portal')}</p>
        </div>
        <div class="action-cluster">
          <button type="button" class="dark-cta-btn" data-nav="messages">${ICONS.messages} Message Teachers</button>
        </div>
      </div>

      ${
        child
          ? `
        <section class="panel-card" style="background:linear-gradient(135deg, rgba(242,183,40,0.16), var(--surface-ivory));">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:0.75rem;min-width:0;">
              ${renderAvatarHTML(child, { size: 46 })}
              <div style="min-width:0;">
                <div style="display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap;">
                  <strong style="font-size:1rem;font-weight:850;">${esc(child.name)}</strong>
                  <span class="pill-badge">${esc(child.grade || 'Student')}</span>
                </div>
                <p class="row-sub" style="margin-top:0.15rem;">Subjects: ${esc(
                  (child.subjects || []).join(', ') || 'Assigned by tutor'
                )}${child.selected_plan ? ` · ${esc(child.selected_plan)}` : ''}</p>
              </div>
            </div>
            <button type="button" class="outline-btn" data-nav="tuition">${ICONS.tuition} Fees & Flyers</button>
          </div>
        </section>
      `
          : `
        <section class="panel-card" style="border-color:rgba(242,183,40,0.6);">
          <div class="panel-head">
            <div>
              <h2 class="panel-title">Link Your Child's Student Account</h2>
              <p class="row-sub">Choose your child in My Account so their attendance, homework marks, and timetable appear automatically.</p>
            </div>
            <button type="button" class="gold-cta-btn" data-nav="account">Choose Child →</button>
          </div>
        </section>
      `
      }

      <section class="kpi-strip">
        ${parentKpis
          .map(
            (k) => `
          <button class="kpi-card" data-nav="${k.go}">
            <span class="kpi-label">${esc(k.label)}</span>
            <span class="kpi-value">${esc(k.value)}</span>
            <span class="kpi-foot">${esc(k.foot)} →</span>
          </button>
        `
          )
          .join('')}
      </section>

      ${renderHomeworkReminderCard(child, visibleAssignments, childSubs)}
      <div class="two-col-grid">
        <section class="panel-card">
          <div class="panel-head">
            <h2 class="panel-title">Child's Homework & Marks</h2>
            <button class="text-link-btn" data-nav="assignments">See all →</button>
          </div>
          ${
            visibleAssignments.length === 0
              ? `<p class="row-sub">No homework posted yet for ${esc(child ? child.name : 'your child')}.</p>`
              : visibleAssignments
                  .slice(0, 4)
                  .map((asg) => {
                    const sub = childSubs.find((s) => s.assignment_id === asg.id);
                    const badgeHTML = sub
                      ? sub.status === 'graded'
                        ? `<span class="status-chip active">${sub.marks_awarded}/${asg.max_marks}</span>`
                        : `<span class="status-chip active">Submitted ✓</span>`
                      : `<span class="status-chip pending">Due ${esc(asg.due_date)}</span>`;
                    return `
                <button type="button" class="list-row clickable-list-row" data-jump-assign="${esc(asg.id)}">
                  <div class="list-row-col">
                    <span class="row-title">${esc(asg.title)}</span>
                    <span class="row-sub">${esc(asg.subject)} · ${esc(asg.teacher_name)}</span>
                  </div>
                  ${badgeHTML}
                </button>
              `;
                  })
                  .join('')
          }
        </section>

        <section class="panel-card">
          <div class="panel-head">
            <h2 class="panel-title">Child's Class Timetable</h2>
            <button class="text-link-btn" data-nav="timetable">Full schedule →</button>
          </div>
          ${
            visibleTimetables.length === 0
              ? `<p class="row-sub">No classes scheduled yet.</p>`
              : visibleTimetables
                  .slice(0, 4)
                  .map(
                    (slot) => `
                <button type="button" class="list-row clickable-list-row" data-nav="timetable">
                  <div class="list-row-col">
                    <span class="row-title">${esc(slot.subject)} · ${esc(slot.day_of_week)}</span>
                    <span class="row-sub">${esc(slot.start_time)}–${esc(slot.end_time)} · ${esc(slot.teacher_name)}</span>
                  </div>
                  <span class="muted-pill">${esc(slot.grade_group)}</span>
                </button>
              `
                  )
                  .join('')
          }
        </section>
      </div>
    `;
  }

  let kpis = [];
  if (canEditEverything(user)) {
    const flyerCount = (vaultState.tuitionInfo.flyers || []).length;
    kpis = [
      { label: 'Admissions & Icons', value: `${pendingAdmissions} Pending`, foot: 'Accounts & profile icons', go: 'admissions' },
      { label: 'Subjects & Students', value: `${getAllKnownSubjects().length} Subjects`, foot: 'Add subjects, students & notes', go: 'subjects' },
      { label: 'Flyers & Prices', value: `${(vaultState.tuitionInfo.plans || []).length} Plans`, foot: `${flyerCount} ${flyerCount === 1 ? 'Flyer' : 'Flyers'} · Edit prices`, go: 'tuition' },
      { label: 'Homework Packs', value: `${vaultState.assignments.length} Active`, foot: 'Upload PDFs, Photos & Videos', go: 'assignments' }
    ];
  } else if (user.role === 'teacher') {
    const mySubjects = getEditableSubjectsForUser(user);
    const myStudentCount = (vaultState.profiles || []).filter(
      (p) => p.role === 'student' && p.status === 'active' && (p.subjects || []).some((s) => mySubjects.includes(s))
    ).length;
    kpis = [
      { label: 'My Subjects & Notes', value: `${myStudentCount} Students`, foot: `${mySubjects.join(', ')}`, go: 'subjects' },
      { label: 'Homework & Media', value: `${ungradedCount} To Mark`, foot: 'Post PDFs, Photos & Videos', go: 'assignments' },
      { label: 'Class Schedule', value: `${visibleTimetables.length} Slots`, foot: 'Weekly timetable', go: 'timetable' },
      { label: 'Chats & Groups', value: `${visibleRooms.length} Open`, foot: 'Send media & notes', go: 'messages' }
    ];
  } else {
    kpis = [
      { label: 'Confidence', value: `${avgConf}%`, foot: `Next: ${weakest.subject}`, go: 'toolkit' },
      { label: 'Homework', value: `${pendingCount} Due`, foot: 'Only your enrolled subjects', go: 'assignments' },
      { label: 'Chats & Groups', value: `${visibleRooms.length} Open`, foot: 'Share media & ask tutors', go: 'messages' },
      { label: 'Study Toolkit', value: `${visibleNotes.length + visibleFlashcards.length} Items`, foot: 'Notes, quiz & cards', go: 'toolkit' }
    ];
  }

  return `
    ${
      latestBroadcast
        ? `
      <button class="broadcast-ribbon" data-nav="broadcasts">
        <div class="ribbon-left">
          <div class="ribbon-icon">${ICONS.broadcast}</div>
          <div style="min-width:0;">
            <div class="ribbon-tag">Notice · ${esc(latestBroadcast.author_name)}</div>
            <div class="ribbon-headline">${esc(latestBroadcast.title)} — ${esc(latestBroadcast.body)}</div>
          </div>
        </div>
      </button>
    `
        : ''
    }

    <div class="page-header-row">
      <div>
        <h1>Welcome, ${esc(getGreetingName(user))}</h1>
        <p>${esc(user.subtitle || user.grade)} · ${esc(formatRoleLabel(user.role))}</p>
      </div>
      ${
        isStaff(user)
          ? `<div class="action-cluster">
              <button class="dark-cta-btn" id="quick-new-assign-btn">${ICONS.plus} Post Homework</button>
              ${renderSubjectOptions()}
            </div>`
          : `<button class="dark-cta-btn" data-open-toolkit="quiz">${ICONS.quiz} Quick Practice</button>`
      }
    </div>

    <section class="kpi-strip">
      ${kpis
        .map(
          (k) => `
        <button class="kpi-card" data-nav="${k.go}">
          <span class="kpi-label">${esc(k.label)}</span>
          <span class="kpi-value">${esc(k.value)}</span>
          <span class="kpi-foot">${esc(k.foot)} →</span>
        </button>
      `
        )
        .join('')}
    </section>

    ${user.role === 'student' ? renderHomeworkReminderCard(user, visibleAssignments, mySubs) : ''}
    ${isStaff(user) ? renderMarkingQueue(visibleAssignments, vaultState.submissions || []) : ''}
    <div class="two-col-grid">
      <section class="panel-card">
        <div class="panel-head">
          <h2 class="panel-title">Recent Homework & Media Packs</h2>
          <button class="text-link-btn" data-nav="assignments">See all →</button>
        </div>
        ${
          visibleAssignments.length === 0
            ? `<p class="row-sub">No homework posted yet for your enrolled subjects (${esc(
                (user.subjects || []).join(', ') || 'none assigned'
              )}).</p>`
            : visibleAssignments
                .slice(0, 3)
                .map((asg) => {
                  const attCount = Array.isArray(asg.attachments) ? asg.attachments.length : 0;
                  return `
              <button type="button" class="list-row clickable-list-row" data-jump-assign="${esc(asg.id)}">
                <div class="list-row-col">
                  <span class="row-title">${esc(asg.title)}</span>
                  <span class="row-sub">${esc(asg.subject)} · Due ${esc(asg.due_date)}${
                    attCount ? ` · 📎 ${attCount} ${attCount === 1 ? 'file' : 'files'}` : ''
                  }</span>
                </div>
                <span class="pill-badge">Open →</span>
              </button>
            `;
                })
                .join('')
        }
      </section>

      <section class="panel-card">
        <div class="panel-head">
          <h2 class="panel-title">Upcoming Classes</h2>
          <button class="text-link-btn" data-nav="timetable">Full schedule →</button>
        </div>
        ${visibleTimetables
          .slice(0, 3)
          .map(
            (slot) => `
          <button type="button" class="list-row clickable-list-row" data-nav="timetable">
            <div class="list-row-col">
              <span class="row-title">${esc(slot.subject)} · ${esc(slot.day_of_week)}</span>
              <span class="row-sub">${esc(slot.start_time)}–${esc(slot.end_time)} · ${esc(slot.topic)}</span>
            </div>
            <span class="muted-pill">${esc(slot.grade_group)}</span>
          </button>
        `
          )
          .join('')}
      </section>
    </div>
  `;
}

/* ==========================================================================
   6. TIMETABLE & EXAMS (CLEAN TOGGLES + QUIET ⋯ MENUS)
   ========================================================================== */

function getProgressStudentForUser(user) {
  if (user.role === 'student') return user;
  if (user.role === 'parent') return getParentLinkedChild(user);
  if (isStaff(user)) {
    const eligible = (vaultState.profiles || []).filter((profile) => {
      if (profile.role !== 'student' || profile.status !== 'active') return false;
      if (canEditEverything(user)) return true;
      return (profile.subjects || []).some((subject) => matchesUserSubject(user, subject));
    });
    const selected = eligible.find((profile) => profile.id === ui.progressStudentId) || eligible[0] || null;
    if (selected && ui.progressStudentId !== selected.id) ui.progressStudentId = selected.id;
    return selected;
  }
  return null;
}

function buildProgressStage(user) {
  if (user.role === 'visitor') {
    return `<section class="panel-card"><h2 class="panel-title">Progress Centre</h2><p class="row-sub">Sign in as a student, parent or staff member to view learning progress.</p></section>`;
  }
  const target = getProgressStudentForUser(user);
  const staffStudents = isStaff(user)
    ? (vaultState.profiles || []).filter((profile) =>
        profile.role === 'student' &&
        profile.status === 'active' &&
        (canEditEverything(user) || (profile.subjects || []).some((subject) => matchesUserSubject(user, subject)))
      )
    : [];
  if (!target) {
    return `
      <div class="page-header-row"><div><h1>Progress & Reminders</h1><p>Marks, attendance, homework and the next recommended action in one place.</p></div></div>
      <section class="panel-card"><h2 class="panel-title">No linked student yet</h2><p class="row-sub">${user.role === 'parent' ? 'Choose your child from My Account first.' : 'No active student is available for your subjects.'}</p><button class="outline-btn" data-nav="${user.role === 'parent' ? 'account' : 'subjects'}">Open ${user.role === 'parent' ? 'My Account' : 'Subjects'} →</button></section>
    `;
  }
  const summary = buildProgressSummary({
    student: target,
    assignments: vaultState.assignments || [],
    submissions: vaultState.submissions || [],
    attendance: vaultState.attendance || [],
    timetables: vaultState.timetables || []
  });
  const averageLabel = summary.overallAverage === null ? '—' : `${summary.overallAverage}%`;
  const attendanceLabel = summary.attendancePercent === null ? '—' : `${summary.attendancePercent}%`;
  const dueSoonCount = summary.pending.filter((item) => item.daysUntil !== null && item.daysUntil >= 0 && item.daysUntil <= 7).length;

  return `
    <div class="page-header-row progress-page-header">
      <div>
        <span class="pill-badge">Learning snapshot</span>
        <h1>Progress & Reminders</h1>
        <p>Clear next steps for ${esc(target.name)}, calculated from saved marks, attendance and homework.</p>
      </div>
      <div class="action-cluster">
        <button type="button" class="dark-cta-btn" id="download-homework-calendar">${ICONS.timetable} Add Reminders</button>
        ${renderSecondaryActions(`
          <button type="button" class="more-menu-item" id="download-progress-report">${ICONS.download} Download Weekly Report</button>
          <button type="button" class="more-menu-item" data-nav="assignments">${ICONS.assignment} View Homework</button>
        `, 'Reports & homework')}
      </div>
    </div>

    ${
      staffStudents.length > 1
        ? `<section class="progress-student-picker panel-card"><label class="row-sub" for="progress-student-select">Viewing student</label><select class="field-input" id="progress-student-select">${staffStudents.map((student) => `<option value="${esc(student.id)}" ${student.id === target.id ? 'selected' : ''}>${esc(student.name)} · ${esc(student.grade || 'Student')}</option>`).join('')}</select></section>`
        : ''
    }

    <section class="progress-kpi-grid" aria-label="Progress summary">
      <article class="progress-kpi-card">
        <span>Graded Average</span><strong>${esc(averageLabel)}</strong><small>${summary.gradedTimeline.length ? `${summary.gradedTimeline.length} recent graded task${summary.gradedTimeline.length === 1 ? '' : 's'}` : 'Waiting for graded work'}</small>
      </article>
      <article class="progress-kpi-card">
        <span>Attendance</span><strong>${esc(attendanceLabel)}</strong><small>${summary.attendanceCount ? `${summary.absentCount} absent · ${summary.lateCount} late` : 'No attendance recorded'}</small>
      </article>
      <article class="progress-kpi-card ${summary.overdueCount ? 'is-alert' : ''}">
        <span>Outstanding</span><strong>${summary.pending.length}</strong><small>${summary.overdueCount ? `${summary.overdueCount} overdue` : `${dueSoonCount} due within 7 days`}</small>
      </article>
      <article class="progress-kpi-card">
        <span>Next Class</span><strong class="is-text">${esc(summary.nextClass?.subject || '—')}</strong><small>${summary.nextClass ? `${esc(summary.nextClass.day_of_week)} · ${esc(summary.nextClass.start_time)}` : 'No upcoming class found'}</small>
      </article>
    </section>

    <section class="progress-recommendation is-${esc(summary.recommendation.level)}">
      <div class="progress-recommendation-icon" aria-hidden="true">${summary.recommendation.level === 'urgent' ? '!' : '✓'}</div>
      <div>
        <span class="progress-eyebrow">Recommended next step</span>
        <h2>${esc(summary.recommendation.title)}</h2>
        <p>${esc(summary.recommendation.detail)}</p>
      </div>
      <button type="button" class="outline-btn" data-nav="${summary.overdueCount ? 'assignments' : 'toolkit'}">Start now →</button>
    </section>

    <div class="progress-content-grid">
      <section class="panel-card progress-subject-panel">
        <div class="panel-head"><h2 class="panel-title">Subject Progress</h2><span class="pill-badge">Marks</span></div>
        ${summary.strongestSubject || summary.weakestSubject ? `
          <div class="progress-subject-spotlights">
            <div class="progress-subject-spotlight is-strong"><span>Strongest</span><strong>${esc(summary.strongestSubject?.subject || '—')}</strong><small>${summary.strongestSubject ? `${summary.strongestSubject.average}% average` : 'Waiting for marks'}</small></div>
            <div class="progress-subject-spotlight is-focus"><span>Focus subject</span><strong>${esc(summary.weakestSubject?.subject || '—')}</strong><small>${summary.weakestSubject ? `${summary.weakestSubject.average}% average` : 'Waiting for marks'}</small></div>
          </div>
        ` : ''}
        <div class="progress-subject-list">
          ${summary.subjects.map((row) => `
            <div class="progress-subject-row">
              <div class="progress-subject-meta"><strong>${esc(row.subject)}</strong><span>${row.average === null ? 'No graded work yet' : `${row.average}% average · ${row.graded} graded`}</span></div>
              <div class="progress-meter" role="progressbar" aria-label="${esc(row.subject)} progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${row.average ?? 0}"><span style="width:${Math.max(0, Math.min(100, row.average ?? 0))}%"></span></div>
            </div>
          `).join('') || '<p class="row-sub">Subjects will appear after enrolment.</p>'}
        </div>
      </section>

      <section class="panel-card progress-reminders-panel">
        <div class="panel-head"><h2 class="panel-title">Upcoming & Overdue</h2><span class="pill-badge">${summary.reminders.length}</span></div>
        <div class="progress-reminder-list">
          ${summary.reminders.map((reminder) => `
            <button type="button" class="progress-reminder-row ${reminder.priority === 'high' ? 'is-high' : ''}" data-nav="${reminder.kind === 'homework' ? 'assignments' : 'timetable'}">
              <span class="progress-reminder-date">${reminder.kind === 'homework' ? 'HW' : 'CLASS'}</span>
              <span><strong>${esc(reminder.title)}</strong><small>${esc(reminder.subject)} · ${esc(reminder.detail)}</small></span>
              <span aria-hidden="true">→</span>
            </button>
          `).join('') || '<p class="row-sub">Nothing urgent—your homework list is clear.</p>'}
        </div>
      </section>
    </div>

    <section class="panel-card progress-trend-panel">
      <div class="panel-head"><h2 class="panel-title">Recent Mark Trend</h2><span class="row-sub">Oldest → newest</span></div>
      ${summary.gradedTimeline.length ? `
        <div class="progress-trend-bars" aria-label="Recent graded marks">
          ${summary.gradedTimeline.map((item) => `<div class="progress-trend-item" title="${esc(item.title)} · ${item.percent}%"><span class="progress-trend-value">${item.percent}%</span><div class="progress-trend-track"><span style="height:${Math.max(6, Math.min(100, item.percent))}%"></span></div><small>${esc(item.subject)}</small></div>`).join('')}
        </div>
      ` : '<p class="row-sub">The mark trend will appear after teachers grade submitted work.</p>'}
    </section>
  `;
}

function buildTimetableStage(user) {
  const days = ['All', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const q = ui.searchQuery.trim().toLowerCase();
  const superEdit = isStaff(user);
  const isParent = user.role === 'parent';
  const parentChild = isParent ? getParentLinkedChild(user) : null;

  const slots = getVisibleTimetables(user).filter((slot) => {
    const dayOk = ui.timetableDay === 'All' || slot.day_of_week === ui.timetableDay;
    const searchOk =
      !q ||
      (slot.subject || '').toLowerCase().includes(q) ||
      (slot.topic || '').toLowerCase().includes(q) ||
      (slot.teacher_name || '').toLowerCase().includes(q);
    return dayOk && searchOk;
  });

  const editingSlot = ui.editingTimetableId
    ? (vaultState.timetables || []).find((t) => t.id === ui.editingTimetableId)
    : null;
  const editingExam = ui.editingExamId
    ? (personalState.exams || []).find((x) => x.id === ui.editingExamId)
    : null;

  return `
    <div class="page-header-row">
      <div>
        <h1>${isParent ? "Child's Class Timetable" : 'Schedule & Exam Dates'}</h1>
        <p>${
          isParent
            ? `Weekly classes for ${parentChild ? `${parentChild.name} (${parentChild.grade || 'Student'})` : 'your child'}.`
            : 'Saved automatically on this device for offline viewing.'
        }</p>
      </div>
      ${
        user.role !== 'visitor' && !isParent
          ? `<button class="dark-cta-btn" id="btn-toggle-slot-creator">${ICONS.plus} ${
              ui.showSlotCreator || editingSlot ? 'Close' : 'Add Slot'
            }</button>`
          : ''
      }
    </div>

    <div class="subtab-bar">
      ${days
        .map(
          (d) =>
            `<button class="subtab-btn ${ui.timetableDay === d ? 'is-active' : ''}" data-tt-day="${d}">${
              d === 'All' ? 'All Days' : d.slice(0, 3)
            }</button>`
        )
        .join('')}
    </div>

    ${
      !isParent && (ui.showSlotCreator || editingSlot)
        ? `
      <form class="panel-card form-stack" id="upsert-tt-form">
        <div class="panel-head">
          <h2 class="panel-title">${editingSlot ? `Edit Slot · ${esc(editingSlot.subject)}` : 'Add Class / Study Slot'}</h2>
          <button type="button" class="outline-btn" id="cancel-tt-edit">Cancel</button>
        </div>
        <input type="hidden" name="id" value="${esc(editingSlot?.id || '')}" />
        <div class="form-grid-2">
          <select class="field-input" name="day_of_week" required>
            ${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
              .map((d) => `<option value="${d}" ${editingSlot?.day_of_week === d ? 'selected' : ''}>${d}</option>`)
              .join('')}
          </select>
          <input class="field-input" name="subject" value="${esc(editingSlot?.subject || '')}" placeholder="Subject (e.g. Mathematics)" required />
        </div>
        <div class="form-grid-2">
          <input class="field-input" name="start_time" value="${esc(editingSlot?.start_time || '')}" placeholder="Start (e.g. 15:30)" required />
          <input class="field-input" name="end_time" value="${esc(editingSlot?.end_time || '')}" placeholder="End (e.g. 17:00)" required />
        </div>
        <div class="form-grid-2">
          <input class="field-input" name="teacher_name" value="${esc(
            editingSlot?.teacher_name || (superEdit ? user.name : `${user.name} (Self-Study)`)
          )}" placeholder="Teacher Name" required />
          <input class="field-input" name="grade_group" value="${esc(
            editingSlot?.grade_group || user.grade || 'Grade 12'
          )}" placeholder="Grade Group" required />
        </div>
        <input class="field-input" name="topic" value="${esc(editingSlot?.topic || '')}" placeholder="Topic / Focus" required />
        <input class="field-input" name="location_mode" value="${esc(
          editingSlot?.location_mode || ''
        )}" placeholder="Room or Mode (e.g. Studio A / Remote Pack)" required />
        <button class="dark-cta-btn" type="submit">${ICONS.check} Save Slot</button>
      </form>
    `
        : ''
    }

    <div class="${isParent ? 'form-stack' : 'two-col-grid'}">
      <section class="panel-card">
        <div class="panel-head">
          <h2 class="panel-title">Weekly Classes (${slots.length})</h2>
        </div>

        ${
          slots.length === 0
            ? `<p class="row-sub">No classes scheduled for this day.</p>`
            : slots
                .map((s) => {
                  const canModify = !isParent && (superEdit || s.owner_id === user.id);
                  return `
              <div class="list-row">
                <div class="list-row-col">
                  <span class="row-title">${esc(s.subject)} · <span class="muted-pill">${esc(s.grade_group)}</span></span>
                  <span class="row-sub">${esc(s.day_of_week)} · ${esc(s.start_time)}–${esc(s.end_time)} · ${esc(
                    s.location_mode
                  )}</span>
                  <span class="row-sub">${esc(s.topic)} (${esc(s.teacher_name)})</span>
                </div>
                ${
                  canModify
                    ? renderMoreMenu(`
                        <button type="button" class="more-menu-item" data-edit-tt="${esc(s.id)}">${ICONS.edit} Edit Slot</button>
                        <button type="button" class="more-menu-item is-danger" data-del-tt="${esc(s.id)}">${ICONS.trash} Remove Slot</button>
                      `)
                    : ''
                }
              </div>
            `;
                })
                .join('')
        }
      </section>

      ${
        isParent
          ? ''
          : `
      <section class="panel-card">
        <div class="panel-head">
          <h2 class="panel-title">Exam Countdowns</h2>
          <button class="text-link-btn" id="btn-toggle-exam-creator">${
            ui.showExamCreator || editingExam ? 'Close' : '+ Add Exam'
          }</button>
        </div>

        ${
          ui.showExamCreator || editingExam
            ? `
          <form class="form-stack" id="upsert-exam-form" style="padding-bottom:0.85rem;border-bottom:1px solid var(--border-warm);">
            <input type="hidden" name="id" value="${esc(editingExam?.id || '')}" />
            <input class="field-input" name="title" value="${esc(editingExam?.title || '')}" placeholder="Exam Paper Title" required />
            <div class="form-grid-2">
              <input class="field-input" name="subject" value="${esc(editingExam?.subject || '')}" placeholder="Subject" required />
              <input class="field-input" type="number" min="1" max="365" name="daysAway" value="${esc(
                editingExam?.daysAway || ''
              )}" placeholder="Days left" required />
            </div>
            <button class="dark-cta-btn" type="submit">${editingExam ? 'Update Exam' : 'Save Exam'}</button>
          </form>
        `
            : ''
        }

        ${(personalState.exams || [])
          .map(
            (ex) => `
          <div class="list-row">
            <div class="list-row-col">
              <span class="row-title">${esc(ex.title)}</span>
              <span class="row-sub">${esc(ex.subject)} · <strong>${Number(ex.daysAway)} days left</strong></span>
            </div>
            ${renderMoreMenu(`
              <button type="button" class="more-menu-item" data-edit-exam="${esc(ex.id)}">${ICONS.edit} Edit</button>
              <button type="button" class="more-menu-item is-danger" data-del-exam="${esc(ex.id)}">${ICONS.trash} Remove</button>
            `)}
          </div>
        `
          )
          .join('')}
      </section>
      `
      }
    </div>
  `;
}

/* ==========================================================================
   7. HOMEWORK & MEDIA PACKS (ADMIN / EDUCATOR PHOTO, PDF & VIDEO UPLOADS +
      BUILT-IN IN-APP OPENER + STUDENT PHOTO/PDF SUBMISSIONS)
   ========================================================================== */

function buildAssignmentsStage(user) {
  const canManage = isStaff(user);
  const isParent = user.role === 'parent';
  const parentChild = isParent ? getParentLinkedChild(user) : null;
  const q = ui.searchQuery.trim().toLowerCase();
  const visiblePool = getVisibleAssignments(user);
  const list = visiblePool.filter(
    (a) => !q || (a.title || '').toLowerCase().includes(q) || (a.subject || '').toLowerCase().includes(q)
  );
  const editingAsg = ui.editingAssignmentId
    ? (vaultState.assignments || []).find((a) => a.id === ui.editingAssignmentId)
    : null;
  const editableSubjects = getEditableSubjectsForUser(user);
  const scopedSubjectSet = getUserScopedSubjectSet(user);
  const subjectListLabel = isParent
    ? (parentChild?.subjects || user.subjects || []).join(', ') || 'None assigned yet'
    : (user.subjects || []).join(', ') || 'None assigned yet';

  return `
    <div class="page-header-row">
      <div>
        <h1>${isParent ? "Child's Homework & Marks" : 'Homework & Media Packs'}</h1>
        <p>${
          isParent
            ? `Tracking homework, submitted work, and teacher feedback for ${
                parentChild ? `${parentChild.name} (${subjectListLabel})` : 'your child'
              }.`
            : scopedSubjectSet !== null
            ? `Showing homework only for ${user.role === 'teacher' ? 'your teaching' : 'your enrolled'} subjects: ${subjectListLabel}.`
            : 'Tap any PDF, Photo, or Video to open it right inside i-tutor — cached automatically for offline study.'
        }</p>
      </div>
      ${
        canManage
          ? `<div class="action-cluster">
              <button class="dark-cta-btn" id="toggle-assign-creator">${ICONS.plus} ${
              ui.showAssignCreator || editingAsg ? 'Close' : 'Post Homework'
            }</button>
              ${renderSubjectOptions()}
            </div>`
          : ''
      }
    </div>

    ${
      canManage && (ui.showAssignCreator || editingAsg)
        ? `
      <form class="panel-card form-stack" id="upsert-assign-form">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">${editingAsg ? `Edit Homework · ${esc(editingAsg.title)}` : 'Post New Homework (Photos, PDFs, Videos or Text)'}</h2>
            <p class="row-sub">Delivered strictly to students enrolled in the selected subject — students not taking that subject will not receive it.</p>
          </div>
          <button type="button" class="outline-btn" id="cancel-assign-edit">Cancel</button>
        </div>
        <input type="hidden" name="id" value="${esc(editingAsg?.id || '')}" />
        <div class="form-grid-2">
          <input class="field-input" name="title" value="${esc(editingAsg?.title || '')}" placeholder="Homework Title (e.g. Trig Paper 2 Worksheet)" required />
          <select class="field-input" name="subject">
            ${editableSubjects
              .map((s) => {
                const enrolledCount = (vaultState.profiles || []).filter(
                  (p) => p.role === 'student' && p.status === 'active' && matchesUserSubject(p, s)
                ).length;
                return `<option value="${esc(s)}" ${editingAsg?.subject === s ? 'selected' : ''}>${esc(
                  s
                )} (${enrolledCount} ${enrolledCount === 1 ? 'student' : 'students'})</option>`;
              })
              .join('')}
          </select>
        </div>
        <div class="form-grid-2">
          <input class="field-input" name="grade_group" value="${esc(editingAsg?.grade_group || 'Grade 12')}" placeholder="Grade Group" required />
          <input class="field-input" name="teacher_name" value="${esc(editingAsg?.teacher_name || user.name)}" placeholder="Posted By" required />
        </div>
        <div class="form-grid-2">
          <input class="field-input" name="due_date" type="date" aria-label="Homework due date" value="${esc(editingAsg?.due_date || new Date().toISOString().slice(0, 10))}" required />
          <input class="field-input" name="max_marks" type="number" value="${esc(editingAsg?.max_marks || 30)}" min="5" max="200" required />
        </div>

        <!-- PHOTO / PDF / VIDEO UPLOAD ZONE FOR HOMEWORK -->
        <div class="media-upload-zone">
          <div class="media-upload-head">
            <div>
              <strong style="font-size:0.86rem;">Attach Homework Photos, PDFs or Videos</strong>
              <p class="row-sub">Upload exam scans, PDF worksheets, diagrams, or walkthrough videos — opens in-app on every device.</p>
            </div>
            <label class="gold-cta-btn upload-picker-label">
              ${ICONS.paperclip}
              <span>${ui.uploadingTarget === 'assign' ? 'Uploading...' : 'Choose Files'}</span>
              <input
                type="file"
                id="assign-media-input"
                accept="image/*,application/pdf,.pdf,video/*"
                multiple
                hidden
              />
            </label>
          </div>
          ${renderAttachmentGalleryHTML(ui.stagedAssignAttachments, { removablePrefix: 'assign' })}
        </div>

        <textarea class="field-input" name="instructions" rows="2" placeholder="Short instructions for learners...">${esc(
          editingAsg?.instructions || ''
        )}</textarea>
        <textarea class="field-input" name="offline_pack_content" rows="3" placeholder="Optional written questions or formula notes...">${esc(
          editingAsg?.offline_pack_content || ''
        )}</textarea>
        <button class="dark-cta-btn" type="submit">${ICONS.check} ${
            editingAsg ? 'Save Homework Changes' : 'Publish & Send Homework'
          }</button>
      </form>
    `
        : ''
    }

    <div class="form-stack" style="gap:1rem;">
      ${
        list.length === 0
          ? `<section class="panel-card"><p class="row-sub">No homework found for your subjects (${esc(
              (user.subjects || []).join(', ') || 'none assigned'
            )}).</p></section>`
          : list
              .map((asg) => {
          const isOpen = ui.expandedAssignmentId === asg.id;
          const allSubs = (vaultState.submissions || []).filter((s) => s.assignment_id === asg.id);
          const targetStuId = isParent ? parentChild?.id || '' : user.id;
          const mySub = targetStuId ? allSubs.find((s) => s.student_id === targetStuId) : null;
          const draft = personalState.assignmentDrafts?.[asg.id] ?? (mySub ? mySub.answer_text : '');
          const atts = Array.isArray(asg.attachments) ? asg.attachments : [];
          const stagedSubAtts = ui.stagedSubmissionAttachments[asg.id] ?? (mySub?.attachments || []);
          const parentStatusChip = isParent
            ? mySub
              ? mySub.status === 'graded'
                ? `<span class="status-chip active">Graded: ${mySub.marks_awarded}/${asg.max_marks}</span>`
                : `<span class="status-chip active">Submitted ✓</span>`
              : `<span class="status-chip pending">Not Submitted Yet</span>`
            : '';

          return `
            <article class="panel-card">
              <div class="panel-head">
                <div>
                  <div style="display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap;">
                    <span class="pill-badge">${esc(asg.subject)} · ${esc(asg.grade_group)} · ${asg.max_marks} Marks</span>
                    ${parentStatusChip}
                  </div>
                  <h2 class="panel-title" style="margin-top:0.35rem;font-size:1.06rem;">${esc(asg.title)}</h2>
                  <p class="row-sub">${esc(asg.teacher_name)} · Due ${esc(asg.due_date)}</p>
                </div>
                <div class="action-cluster">
                  <button class="outline-btn" data-toggle-assign="${esc(asg.id)}">
                    ${
                      isOpen
                        ? 'Close'
                        : canManage
                        ? `Submissions (${allSubs.length})`
                        : isParent
                        ? 'View Progress'
                        : mySub
                        ? 'View Work'
                        : 'Answer / Submit'
                    }
                  </button>
                  ${
                    canManage
                      ? renderMoreMenu(`
                          <button type="button" class="more-menu-item" data-edit-assign="${esc(asg.id)}">${ICONS.edit} Edit Homework</button>
                          <button type="button" class="more-menu-item is-danger" data-del-assign="${esc(asg.id)}">${ICONS.trash} Delete Homework</button>
                        `)
                      : ''
                  }
                </div>
              </div>

              ${
                asg.instructions
                  ? `<p style="font-size:0.86rem;line-height:1.5;color:var(--charcoal-soft);">${esc(asg.instructions)}</p>`
                  : ''
              }

              <!-- HOMEWORK MEDIA ATTACHMENTS (TAP ANY PDF / PHOTO / VIDEO TO OPEN IN-APP!) -->
              ${renderAttachmentGalleryHTML(atts)}

              ${
                mySub && mySub.status === 'graded'
                  ? `
                <div class="worksheet-box">
                  <strong>Graded: ${mySub.marks_awarded} / ${asg.max_marks}</strong> — ${esc(mySub.teacher_feedback)}
                </div>
              `
                  : ''
              }

              ${
                isOpen
                  ? `
                ${
                  asg.offline_pack_content
                    ? `<div class="worksheet-box">${esc(asg.offline_pack_content)}</div>`
                    : ''
                }

                ${
                  isParent
                    ? `
                  <div class="worksheet-box" style="border-top:1px solid var(--border-warm);">
                    <strong style="display:block;margin-bottom:0.25rem;">${esc(
                      parentChild ? `${parentChild.name}'s Submission` : "Child's Submission"
                    )}</strong>
                    ${
                      mySub
                        ? `
                      <p style="font-size:0.85rem;margin-bottom:0.35rem;">${esc(
                        mySub.answer_text || 'Attached working files submitted.'
                      )}</p>
                      ${renderAttachmentGalleryHTML(mySub.attachments || [])}
                      <span class="row-sub">Status: ${esc(mySub.status.toUpperCase())}${
                            mySub.status === 'graded'
                              ? ` · Marks: ${mySub.marks_awarded}/${asg.max_marks}`
                              : ' · Awaiting teacher marking'
                          }</span>
                    `
                        : `<p class="row-sub">No work submitted yet for this homework (Due ${esc(asg.due_date)}).</p>`
                    }
                  </div>
                `
                    : ''
                }

                ${
                  user.role === 'student'
                    ? `
                  <form class="form-stack submit-work-form" data-assign-id="${esc(asg.id)}" style="border-top:1px solid var(--border-warm);padding-top:0.85rem;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                      <label style="font-size:0.82rem;font-weight:750;">Your Answer & Photo/PDF Working:</label>
                      <label class="outline-btn upload-picker-label">
                        ${ICONS.paperclip}
                        <span>${ui.uploadingTarget === `sub:${asg.id}` ? 'Uploading...' : 'Attach Photo / PDF / Video'}</span>
                        <input
                          type="file"
                          class="sub-media-input"
                          data-sub-assign-id="${esc(asg.id)}"
                          accept="image/*,application/pdf,.pdf,video/*"
                          multiple
                          hidden
                        />
                      </label>
                    </div>
                    ${renderAttachmentGalleryHTML(stagedSubAtts, { removablePrefix: `sub:${asg.id}` })}
                    <textarea class="field-input draft-textarea" data-draft-id="${esc(
                      asg.id
                    )}" name="answer_text" rows="3" placeholder="Write your solution or notes here...">${esc(
                        draft
                      )}</textarea>
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;">
                      <span class="row-sub">${mySub ? `Status: ${mySub.status.toUpperCase()}` : 'Draft saved offline'}</span>
                      <button class="dark-cta-btn" type="submit">${ICONS.check} ${
                        mySub ? 'Update Submission' : 'Submit Homework'
                      }</button>
                    </div>
                  </form>
                `
                    : ''
                }

                ${
                  canManage
                    ? `
                  <div class="form-stack" style="border-top:1px solid var(--border-warm);padding-top:0.85rem;">
                    <strong style="font-size:0.86rem;">Student Submissions (${allSubs.length})</strong>
                    ${
                      allSubs.length === 0
                        ? `<p class="row-sub">No student submissions yet.</p>`
                        : allSubs
                            .map(
                              (sub) => `
                          <div class="list-row" style="flex-direction:column;align-items:stretch;">
                            <div style="display:flex;justify-content:space-between;align-items:center;">
                              <span class="row-title">${esc(sub.student_name)}</span>
                              <div class="action-cluster">
                                <span class="pill-badge">${
                                  sub.status === 'graded' ? `${sub.marks_awarded}/${asg.max_marks}` : 'Needs Marking'
                                }</span>
                                ${renderMoreMenu(`
                                  <button type="button" class="more-menu-item is-danger" data-del-sub="${esc(sub.id)}">${ICONS.trash} Delete Submission</button>
                                `)}
                              </div>
                            </div>
                            ${
                              sub.answer_text
                                ? `<p style="font-size:0.83rem;white-space:pre-line;margin:0.35rem 0;">${esc(sub.answer_text)}</p>`
                                : ''
                            }
                            ${renderAttachmentGalleryHTML(sub.attachments || [], { compact: true })}
                            <form class="form-grid-2 grade-sub-form" data-sub-id="${esc(sub.id)}" style="margin-top:0.35rem;">
                              <input class="field-input" name="marks_awarded" type="number" min="0" max="${
                                asg.max_marks
                              }" placeholder="Marks / ${asg.max_marks}" value="${sub.marks_awarded ?? ''}" required />
                              <input class="field-input" name="teacher_feedback" placeholder="Feedback..." value="${esc(
                                sub.teacher_feedback || ''
                              )}" required />
                              <button class="dark-cta-btn" type="submit" style="grid-column:1/-1;">Save Mark</button>
                            </form>
                          </div>
                        `
                            )
                            .join('')
                    }
                  </div>
                `
                    : ''
                }
              `
                  : ''
              }
            </article>
          `;
              })
              .join('')
      }
    </div>
  `;
}

/* ==========================================================================
   7B. TEACHER & ADMIN SUBJECT STUDIO (STUDENTS & NOTES ORGANIZED BY SUBJECT)
   ========================================================================== */

function buildSubjectStudioStage(user) {
  if (!isStaff(user)) {
    return `<section class="panel-card"><p class="row-sub">Subject Studio is available to Teachers, Admissions & Admin staff.</p></section>`;
  }

  const superEdit = canEditEverything(user);
  const allKnownSubjects = getAllKnownSubjects();
  const availableSubjects = getEditableSubjectsForUser(user);
  const activeSubj = availableSubjects.includes(ui.studioSubject)
    ? ui.studioSubject
    : availableSubjects[0] || SUBJECT_LIST[0];

  if (ui.studioSubject !== activeSubj) {
    ui.studioSubject = activeSubj;
  }

  const allProfiles = vaultState.profiles || [];
  const allStudents = allProfiles.filter((p) => p.role === 'student' && p.status !== 'declined');
  const allTeachers = allProfiles.filter((p) => p.role === 'teacher' && p.status === 'active');

  const q = ui.searchQuery.trim().toLowerCase();

  // Teachers assigned to activeSubj
  const assignedTeachers = allTeachers.filter(
    (t) => (t.subjects || []).includes(activeSubj) || (t.subjects || []).includes('All Subjects')
  );
  const unassignedTeachers = allTeachers.filter(
    (t) => !(t.subjects || []).includes(activeSubj) && !(t.subjects || []).includes('All Subjects')
  );

  // Students enrolled in activeSubj
  const enrolledAll = allStudents.filter((s) => (s.subjects || []).includes(activeSubj));
  const unenrolledStudents = allStudents.filter((s) => !(s.subjects || []).includes(activeSubj));

  // Unique study group tags inside activeSubj
  const groupTags = [
    'All',
    ...new Set(
      enrolledAll
        .map((s) => s.subject_notes?.[activeSubj]?.group)
        .filter(Boolean)
    )
  ];
  const activeGroupFilter = groupTags.includes(ui.studioGroupFilter) ? ui.studioGroupFilter : 'All';

  const visibleStudents = enrolledAll.filter((s) => {
    const grp = s.subject_notes?.[activeSubj]?.group || '';
    const grpOk = activeGroupFilter === 'All' || grp === activeGroupFilter;
    const searchOk =
      !q ||
      (s.name || '').toLowerCase().includes(q) ||
      (s.grade || '').toLowerCase().includes(q) ||
      grp.toLowerCase().includes(q) ||
      (s.subject_notes?.[activeSubj]?.note || '').toLowerCase().includes(q);
    return grpOk && searchOk;
  });

  // Notes organized under activeSubj
  const subjectNotes = (vaultState.notes || []).filter((n) => {
    const subjOk = n.subject === activeSubj;
    const searchOk =
      !q ||
      (n.title || '').toLowerCase().includes(q) ||
      (n.summary || '').toLowerCase().includes(q) ||
      (n.grade_group || '').toLowerCase().includes(q);
    return subjOk && searchOk;
  });

  const editingStudioNote = ui.editingStudioNoteId
    ? (vaultState.notes || []).find((n) => n.id === ui.editingStudioNoteId)
    : null;
  const activeNoteAtts = ui.stagedNoteAttachments;

  // Homework count for activeSubj
  const subjAssignments = (vaultState.assignments || []).filter((a) => a.subject === activeSubj);
  const allSubmissions = vaultState.submissions || [];

  // Other subjects a Teacher could add to their own teaching list
  const extraTeacherSubjects =
    user.role === 'teacher' ? allKnownSubjects.filter((s) => !availableSubjects.includes(s)) : [];

  return `
    <div class="page-header-row">
      <div>
        <h1>${superEdit ? 'Subjects, Teachers, Students & Notes' : 'My Subjects, Students & Notes'}</h1>
        <p>${
          superEdit
            ? 'Full Admin control over every subject, teacher assignment, student group, and subject note.'
            : 'Organize your students into study groups and publish structured notes & resources for your subjects.'
        }</p>
      </div>
      <div class="action-cluster">
        <button type="button" class="gold-cta-btn" data-open-add-subject="1">
          ${ICONS.plus} <span>Add Subject</span>
        </button>
        ${
          extraTeacherSubjects.length > 0
            ? `
          <select class="field-input compact-select" id="teacher-claim-subj-select" aria-label="Add existing subject to my teaching">
            <option value="">+ Join Existing Subject...</option>
            ${extraTeacherSubjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
          </select>
        `
            : ''
        }
      </div>
    </div>

    <!-- SUBJECT TABS BAR -->
    <div class="subject-pills-bar" role="group" aria-label="Subjects">
      ${availableSubjects
        .map((subj) => {
          const sCount = allStudents.filter((st) => (st.subjects || []).includes(subj)).length;
          const nCount = (vaultState.notes || []).filter((nt) => nt.subject === subj).length;
          return `
            <button
              type="button"
              class="subject-tab-pill ${activeSubj === subj ? 'is-active' : ''}"
              aria-pressed="${activeSubj === subj ? 'true' : 'false'}"
              data-studio-subj="${esc(subj)}"
            >
              <span>${esc(subj)}</span>
              <span class="subj-pill-meta">${sCount}S · ${nCount}N</span>
            </button>
          `;
        })
        .join('')}
    </div>

    <!-- SUBJECT HEADER & TEACHER ASSIGNMENT STRIP (FULL ADMIN CONTROL) -->
    <section class="panel-card subject-control-banner">
      <div class="subject-banner-left">
        <span class="pill-badge">${superEdit ? 'Admin Master Control' : 'Active Subject'}</span>
        <h2 class="panel-title" style="font-size:1.15rem;">${esc(activeSubj)}</h2>
        <div class="teacher-chips-wrap">
          <span class="row-sub" style="font-weight:750;">Educators:</span>
          ${
            assignedTeachers.length === 0
              ? `<span class="muted-pill">No teacher assigned yet</span>`
              : assignedTeachers
                  .map(
                    (t) => `
                <span class="teacher-chip-badge">
                  ${renderAvatarHTML(t, { size: 22 })}
                  <span>${esc(t.name)}</span>
                  ${
                    superEdit && !(t.subjects || []).includes('All Subjects')
                      ? `<button type="button" class="chip-x-btn" data-unassign-teacher="${esc(
                          t.id
                        )}" title="Remove ${esc(t.name)} from ${esc(activeSubj)}">×</button>`
                      : ''
                  }
                </span>
              `
                  )
                  .join('')
          }
        </div>
      </div>

      ${
        superEdit && unassignedTeachers.length > 0
          ? `
        <div class="action-cluster">
          <select class="field-input compact-select" id="admin-assign-teacher-select" aria-label="Assign teacher to subject">
            <option value="">+ Assign Teacher to ${esc(activeSubj)}...</option>
            ${unassignedTeachers.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}
          </select>
        </div>
      `
          : ''
      }
    </section>

    <!-- TWO-COLUMN ORGANIZED WORKSPACE: [1] STUDENTS IN SUBJECT | [2] NOTES IN SUBJECT -->
    <div class="two-col-grid subject-studio-cols">
      <!-- COLUMN 1: ORGANIZE STUDENTS IN THIS SUBJECT -->
      <section class="panel-card">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">Students in ${esc(activeSubj)} (${visibleStudents.length})</h2>
            <p class="row-sub">Group learners by stream and track per-subject progress notes.</p>
          </div>
          <button type="button" class="dark-cta-btn" id="btn-toggle-enroll-student">
            ${ICONS.plus} ${ui.showEnrollStudentBar ? 'Close' : 'Add Student'}
          </button>
        </div>

        ${
          groupTags.length > 1
            ? `
          <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
            <span class="row-sub" style="font-weight:750;">Filter Group:</span>
            <select class="field-input compact-select" id="studio-group-filter">
              ${groupTags
                .map(
                  (g) =>
                    `<option value="${esc(g)}" ${activeGroupFilter === g ? 'selected' : ''}>${
                      g === 'All' ? 'All Study Groups' : esc(g)
                    }</option>`
                )
                .join('')}
            </select>
          </div>
        `
            : ''
        }

        ${
          ui.showEnrollStudentBar
            ? `
          <div class="worksheet-box form-stack">
            ${
              unenrolledStudents.length > 0
                ? `
              <form class="form-stack" id="assign-existing-student-form">
                <strong style="font-size:0.82rem;">Add Existing Academy Student to ${esc(activeSubj)}</strong>
                <select class="field-input" name="student_id" required>
                  ${unenrolledStudents
                    .map((st) => `<option value="${esc(st.id)}">${esc(st.name)} (${esc(st.grade || 'Student')})</option>`)
                    .join('')}
                </select>
                <input class="field-input" name="group_tag" placeholder="Study Group (e.g. Group A · Exam Sprint / JCE Core)" />
                <button class="gold-cta-btn" type="submit">${ICONS.plus} <span>Add to ${esc(activeSubj)}</span></button>
              </form>
            `
                : `<p class="row-sub">All existing students are already in ${esc(activeSubj)}. You can register a new student below:</p>`
            }

            <details class="quiet-disclosure">
              <summary class="quiet-disclosure-summary">
                <span>+ Create & Enroll Brand-New Student in ${esc(activeSubj)}</span>
              </summary>
              <form class="form-stack" id="quick-create-student-subj-form" style="margin-top:0.65rem;">
                <div class="form-grid-2">
                  <input class="field-input" name="name" placeholder="Student Full Name" required />
                  <input class="field-input" name="grade" placeholder="Level (e.g. Std 6 / JCE / Form 4)" required />
                </div>
                <div class="form-grid-2">
                  <input class="field-input" type="email" name="email" placeholder="Student email" required />
                  <input class="field-input" type="password" name="new_password" minlength="8" autocomplete="new-password" placeholder="Temporary password (8+ characters)" required />
                </div>
                <div class="form-grid-2">
                  <input class="field-input" name="phone" placeholder="Phone / WhatsApp" />
                  <input class="field-input" name="group_tag" placeholder="Study Group (e.g. Breakthrough Pod)" />
                </div>
                <button class="dark-cta-btn" type="submit">${ICONS.check} Create & Add Student</button>
              </form>
            </details>
          </div>
        `
            : ''
        }

        <div class="form-stack">
          ${
            visibleStudents.length === 0
              ? `<p class="row-sub">No students matched in ${esc(activeSubj)} yet. Tap "+ Add Student" above to assign learners.</p>`
              : visibleStudents
                  .map((stu) => {
                    const subjMeta = stu.subject_notes?.[activeSubj] || {};
                    const completedSubjHw = subjAssignments.filter((a) =>
                      allSubmissions.some((sub) => sub.assignment_id === a.id && sub.student_id === stu.id)
                    ).length;

                    if (ui.editingStudentNoteId === stu.id) {
                      return `
                        <form class="panel-card form-stack org-student-subj-form" data-stu-id="${esc(
                          stu.id
                        )}" style="padding:0.85rem;background:var(--surface-recessed);">
                          <div style="display:flex;align-items:center;gap:0.65rem;">
                            ${renderAvatarHTML(stu, { size: 36 })}
                            <div>
                              <strong style="font-size:0.88rem;">${esc(stu.name)}</strong>
                              <span class="row-sub" style="display:block;">Organize in ${esc(activeSubj)}</span>
                            </div>
                          </div>
                          <input
                            class="field-input"
                            name="group"
                            value="${esc(subjMeta.group || '')}"
                            placeholder="Study Group / Stream (e.g. Group A · Exam Sprint, JCE Core, Std 4–6)"
                          />
                          <textarea
                            class="field-input"
                            name="note"
                            rows="2"
                            placeholder="Progress note for ${esc(activeSubj)} (strengths, topics to revise, homework notes)..."
                          >${esc(subjMeta.note || '')}</textarea>
                          <div class="action-cluster">
                            <button class="dark-cta-btn" type="submit">${ICONS.check} Save</button>
                            <button class="outline-btn" type="button" data-cancel-org-stu>Cancel</button>
                          </div>
                        </form>
                      `;
                    }

                    return `
                      <div class="list-row" style="align-items:flex-start;">
                        <div class="list-row-lead is-top">
                          ${renderAvatarHTML(stu, { size: 40 })}
                          <div class="list-row-col">
                            <span class="row-title">
                              ${esc(stu.name)}
                              <span class="muted-pill">${esc(stu.grade || 'Student')}</span>
                              ${subjMeta.group ? `<span class="pill-badge">${esc(subjMeta.group)}</span>` : ''}
                            </span>
                            <span class="row-sub">
                              ${esc(stu.selected_plan || 'Enrolled')} · Homework: <strong>${completedSubjHw}/${
                      subjAssignments.length
                    }</strong> done
                            </span>
                            ${
                              subjMeta.note
                                ? `<div class="stu-subj-note-box">📝 ${esc(subjMeta.note)}</div>`
                                : `<span class="row-sub" style="font-style:italic;">No ${esc(
                                    activeSubj
                                  )} progress note yet — tap ⋯ to organize group & note.</span>`
                            }
                          </div>
                        </div>
                        ${renderMoreMenu(`
                          <button type="button" class="more-menu-item" data-org-stu="${esc(stu.id)}">${ICONS.edit} Group & Progress Note</button>
                          ${
                            superEdit
                              ? `<button type="button" class="more-menu-item" data-jump-edit-acc="${esc(stu.id)}">${ICONS.user} Edit Full Account & Icon</button>`
                              : ''
                          }
                          <button type="button" class="more-menu-item is-danger" data-unassign-stu="${esc(stu.id)}">${ICONS.trash} Remove from ${esc(
                          activeSubj
                        )}</button>
                        `)}
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>
      </section>

      <!-- COLUMN 2: ORGANIZE SUBJECT NOTES & ATTACHMENTS -->
      <section class="panel-card">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">${esc(activeSubj)} Notes (${subjectNotes.length})</h2>
            <p class="row-sub">Structured subject notes, formulas & PDF/Photo handouts for learners.</p>
          </div>
          <button type="button" class="gold-cta-btn" id="btn-toggle-studio-note">
            ${ICONS.plus} <span>${ui.showStudioNoteForm || editingStudioNote ? 'Close' : 'Add Note'}</span>
          </button>
        </div>

        ${
          ui.showStudioNoteForm || editingStudioNote
            ? `
          <form class="worksheet-box form-stack" id="upsert-studio-note-form">
            <div class="panel-head">
              <strong style="font-size:0.9rem;">${
                editingStudioNote ? `Edit Note · ${esc(editingStudioNote.title)}` : `New ${esc(activeSubj)} Note`
              }</strong>
              <button type="button" class="outline-btn" id="btn-cancel-studio-note">Cancel</button>
            </div>
            <input type="hidden" name="id" value="${esc(editingStudioNote?.id || '')}" />
            <div class="form-grid-2">
              <input
                class="field-input"
                name="title"
                value="${esc(editingStudioNote?.title || '')}"
                placeholder="Note Title (e.g. Trig Identities Summary)"
                required
              />
              <select class="field-input" name="subject">
                ${(superEdit ? allKnownSubjects : availableSubjects)
                  .map(
                    (s) =>
                      `<option value="${esc(s)}" ${(editingStudioNote?.subject || activeSubj) === s ? 'selected' : ''}>${esc(
                        s
                      )}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <input
              class="field-input"
              name="grade_group"
              value="${esc(editingStudioNote?.grade_group || 'BGCSE / Form 4')}"
              placeholder="Level / Group (e.g. Standard 4 – 6, JCE, BGCSE / Form 4, All Levels)"
            />
            <textarea
              class="field-input"
              name="summary"
              rows="3"
              placeholder="Key lesson explanation & exam tips..."
              required
            >${esc(editingStudioNote?.summary || '')}</textarea>
            <textarea
              class="field-input"
              name="formulasRaw"
              rows="3"
              placeholder="Key formulas, rules, or bullet points (one per line)..."
            >${esc((editingStudioNote?.formulas || []).join('\n'))}</textarea>

            <div class="media-upload-zone">
              <div class="media-upload-head">
                <div>
                  <strong style="font-size:0.82rem;">Attach Handout (PDF, Photo, or Video)</strong>
                  <p class="row-sub">Students open attachments inside the built-in full-screen viewer.</p>
                </div>
                <label class="outline-btn upload-picker-label">
                  ${ICONS.paperclip}
                  <span>${ui.uploadingTarget === 'studio-note' ? 'Uploading...' : 'Attach File'}</span>
                  <input
                    type="file"
                    id="studio-note-media-input"
                    accept="image/*,application/pdf,.pdf,video/*"
                    multiple
                    hidden
                  />
                </label>
              </div>
              ${renderAttachmentGalleryHTML(activeNoteAtts, { removablePrefix: 'studio-note' })}
            </div>

            <button class="dark-cta-btn" type="submit">${ICONS.check} ${
                editingStudioNote ? 'Update Subject Note' : `Save ${esc(activeSubj)} Note`
              }</button>
          </form>
        `
            : ''
        }

        <div class="form-stack">
          ${
            subjectNotes.length === 0
              ? `<p class="row-sub">No notes posted under ${esc(activeSubj)} yet. Tap "+ Add Note" to share revision summaries or PDFs.</p>`
              : subjectNotes
                  .map(
                    (n) => `
                <article class="panel-card" style="padding:0.9rem;background:var(--surface-recessed);">
                  <div class="panel-head">
                    <div style="display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap;">
                      <span class="pill-badge">${esc(n.grade_group || 'All Levels')}</span>
                      <span class="muted-pill">By ${esc(n.author_name || 'Educator')}</span>
                    </div>
                    ${renderMoreMenu(`
                      <button type="button" class="more-menu-item" data-edit-studio-note="${esc(n.id)}">${ICONS.edit} Edit Note</button>
                      <button type="button" class="more-menu-item is-danger" data-del-note="${esc(n.id)}">${ICONS.trash} Delete Note</button>
                    `)}
                  </div>
                  <h3 class="panel-title">${esc(n.title)}</h3>
                  <p style="font-size:0.85rem;line-height:1.52;color:var(--charcoal-soft);">${esc(n.summary)}</p>
                  ${
                    (n.formulas || []).length
                      ? `<div class="formula-list-box">${n.formulas.map((f) => `<div>• ${esc(f)}</div>`).join('')}</div>`
                      : ''
                  }
                  ${(n.attachments || []).length ? renderAttachmentGalleryHTML(n.attachments) : ''}
                </article>
              `
                  )
                  .join('')
          }
        </div>
      </section>
    </div>
  `;
}

/* ==========================================================================
   8. OFFLINE STUDY TOOLKIT (CLEAN SUBJECT SELECT + QUIET ⋯ MENUS)
   ========================================================================== */

function buildToolkitStage(user) {
  const visibleNotes = getVisibleNotes(user);
  const visibleQuizzes = getVisibleQuizzes(user);
  const visibleCards = getVisibleFlashcards(user);
  const tabs = [
    { id: 'notes', label: `Notes (${visibleNotes.length})` },
    { id: 'quiz', label: `Quiz (${visibleQuizzes.length})` },
    { id: 'flashcards', label: `Cards (${visibleCards.length})` },
    { id: 'focus', label: 'Timer & Pad' }
  ];

  return `
    <div class="page-header-row">
      <div>
        <h1>Study Toolkit</h1>
        <p>Revision notes, instant-marked quizzes, 3D flashcards & focus timer.</p>
      </div>
    </div>

    <div class="subtab-bar">
      ${tabs
        .map(
          (t) => `<button class="subtab-btn ${ui.toolkitTab === t.id ? 'is-active' : ''}" data-tk-tab="${t.id}">${esc(t.label)}</button>`
        )
        .join('')}
    </div>

    ${ui.toolkitTab === 'notes' ? buildNotesSubstage(user) : ''}
    ${ui.toolkitTab === 'quiz' ? buildQuizSubstage(user) : ''}
    ${ui.toolkitTab === 'flashcards' ? buildFlashcardsSubstage(user) : ''}
    ${ui.toolkitTab === 'focus' ? buildFocusScratchpadSubstage() : ''}
  `;
}

function buildNotesSubstage(user) {
  const allKnown = getAllKnownSubjects();
  const knownSubjects =
    getUserScopedSubjectSet(user) === null
      ? allKnown
      : allKnown.filter((s) => matchesUserSubject(user, s));
  const subjects = ['All', ...knownSubjects];
  const q = ui.searchQuery.trim().toLowerCase();
  const canManage = isStaff(user);
  const editingNote = ui.editingNoteId ? (vaultState.notes || []).find((n) => n.id === ui.editingNoteId) : null;

  const notes = getVisibleNotes(user).filter((n) => {
    const subjOk = ui.subjectFilter === 'All' || n.subject === ui.subjectFilter;
    const searchOk =
      !q ||
      (n.title || '').toLowerCase().includes(q) ||
      (n.summary || '').toLowerCase().includes(q) ||
      (n.subject || '').toLowerCase().includes(q);
    return subjOk && searchOk;
  });

  return `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.65rem;flex-wrap:wrap;">
      <select class="field-input compact-select" id="notes-subj-select" aria-label="Filter notes by subject">
        ${subjects
          .map(
            (s) => `<option value="${esc(s)}" ${ui.subjectFilter === s ? 'selected' : ''}>${
              s === 'All' ? 'All Subjects' : esc(s)
            }</option>`
          )
          .join('')}
      </select>
      ${
        user.role !== 'visitor'
          ? `<button class="dark-cta-btn" id="toggle-note-modal">${ICONS.plus} ${
              ui.showNoteModal || editingNote ? 'Close' : 'New Note'
            }</button>`
          : ''
      }
    </div>

    ${
      ui.showNoteModal || editingNote
        ? `
      <form class="panel-card form-stack" id="upsert-note-form">
        <div class="panel-head">
          <h2 class="panel-title">${editingNote ? `Edit Note · ${esc(editingNote.title)}` : 'Add Study Note'}</h2>
          <button type="button" class="outline-btn" id="cancel-note-edit">Cancel</button>
        </div>
        <input type="hidden" name="id" value="${esc(editingNote?.id || '')}" />
        <div class="form-grid-2">
          <input class="field-input" name="title" value="${esc(editingNote?.title || '')}" placeholder="Note Title" required />
          <select class="field-input" name="subject">
            ${knownSubjects
              .map(
                (s) => `<option value="${esc(s)}" ${editingNote?.subject === s ? 'selected' : ''}>${esc(s)}</option>`
              )
              .join('')}
          </select>
        </div>
        <textarea class="field-input" name="summary" rows="3" placeholder="Key explanation..." required>${esc(
          editingNote?.summary || ''
        )}</textarea>
        <textarea class="field-input" name="formulasRaw" rows="3" placeholder="Formulas / key rules (one per line)...">${esc(
          (editingNote?.formulas || []).join('\n')
        )}</textarea>
        <button class="dark-cta-btn" type="submit">${ICONS.check} Save Note</button>
      </form>
    `
        : ''
    }

    <div class="two-col-grid">
      ${notes
        .map((n) => {
          const saved = (personalState.bookmarkedNoteIds || []).includes(n.id);
          return `
            <article class="panel-card">
              <div class="panel-head">
                <span class="pill-badge">${esc(n.subject)}</span>
                <div class="action-cluster">
                  <button class="icon-action-btn" data-bookmark-note="${esc(n.id)}" title="Bookmark note">${
            saved ? '★' : '☆'
          }</button>
                  ${
                    canManage
                      ? renderMoreMenu(`
                          <button type="button" class="more-menu-item" data-edit-note="${esc(n.id)}">${ICONS.edit} Edit Note</button>
                          <button type="button" class="more-menu-item is-danger" data-del-note="${esc(n.id)}">${ICONS.trash} Delete Note</button>
                        `)
                      : ''
                  }
                </div>
              </div>
              <h3 class="panel-title">${esc(n.title)}</h3>
              ${n.grade_group ? `<span class="muted-pill" style="align-self:flex-start;">${esc(n.grade_group)}</span>` : ''}
              <p style="font-size:0.85rem;line-height:1.55;color:var(--charcoal-soft);">${esc(n.summary)}</p>
              ${
                (n.formulas || []).length
                  ? `<div class="formula-list-box">${n.formulas.map((f) => `<div>• ${esc(f)}</div>`).join('')}</div>`
                  : ''
              }
              ${(n.attachments || []).length ? renderAttachmentGalleryHTML(n.attachments) : ''}
              <span class="row-sub">By ${esc(n.author_name || 'i-tutor')}</span>
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}

function buildQuizSubstage(user) {
  const canManage = isStaff(user);
  const allQuizzes = getVisibleQuizzes(user);
  const subjects = ['All', ...new Set(allQuizzes.map((q) => q.subject))];
  const pool =
    ui.quizState.subject === 'All' ? allQuizzes : allQuizzes.filter((q) => q.subject === ui.quizState.subject);
  const safePool = pool.length ? pool : allQuizzes;
  const idx = safePool.length ? ui.quizState.index % safePool.length : 0;
  const current = safePool[idx];
  const editingQuiz = ui.editingQuizId ? allQuizzes.find((q) => q.id === ui.editingQuizId) : null;

  return `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.65rem;flex-wrap:wrap;">
      <select class="field-input compact-select" id="quiz-subj-select" aria-label="Filter quiz by subject">
        ${subjects
          .map(
            (s) => `<option value="${esc(s)}" ${ui.quizState.subject === s ? 'selected' : ''}>${
              s === 'All' ? 'All Subjects' : esc(s)
            }</option>`
          )
          .join('')}
      </select>
      ${
        canManage
          ? `<button class="dark-cta-btn" id="toggle-quiz-modal">${ICONS.plus} ${
              ui.showQuizModal || editingQuiz ? 'Close' : 'Add Question'
            }</button>`
          : ''
      }
    </div>

    ${
      canManage && (ui.showQuizModal || editingQuiz)
        ? `
      <form class="panel-card form-stack" id="upsert-quiz-form">
        <div class="panel-head">
          <h3 class="panel-title">${editingQuiz ? 'Edit Question' : 'Add Quiz Question'}</h3>
          <button type="button" class="outline-btn" id="cancel-quiz-edit">Cancel</button>
        </div>
        <input type="hidden" name="id" value="${esc(editingQuiz?.id || '')}" />
        <div class="form-grid-2">
          <select class="field-input" name="subject">
            ${getAllKnownSubjects()
              .map(
                (s) => `<option value="${esc(s)}" ${editingQuiz?.subject === s ? 'selected' : ''}>${esc(s)}</option>`
              )
              .join('')}
          </select>
          <input class="field-input" name="topic" value="${esc(editingQuiz?.topic || 'Revision')}" placeholder="Topic" required />
        </div>
        <input class="field-input" name="question" value="${esc(editingQuiz?.question || '')}" placeholder="Question prompt" required />
        <div class="form-grid-2">
          <input class="field-input" name="opt0" value="${esc(editingQuiz?.options?.[0] || '')}" placeholder="Option A" required />
          <input class="field-input" name="opt1" value="${esc(editingQuiz?.options?.[1] || '')}" placeholder="Option B" required />
          <input class="field-input" name="opt2" value="${esc(editingQuiz?.options?.[2] || '')}" placeholder="Option C" required />
          <input class="field-input" name="opt3" value="${esc(editingQuiz?.options?.[3] || '')}" placeholder="Option D" required />
        </div>
        <div class="form-grid-2">
          <select class="field-input" name="correct_index">
            ${[0, 1, 2, 3]
              .map(
                (i) =>
                  `<option value="${i}" ${Number(editingQuiz?.correct_index ?? 0) === i ? 'selected' : ''}>Correct: ${
                    ['Option A', 'Option B', 'Option C', 'Option D'][i]
                  }</option>`
              )
              .join('')}
          </select>
          <input class="field-input" name="explanation" value="${esc(editingQuiz?.explanation || '')}" placeholder="Explanation" required />
        </div>
        <button class="dark-cta-btn" type="submit">${ICONS.check} Save Question</button>
      </form>
    `
        : ''
    }

    ${
      !current
        ? `<div class="panel-card"><p class="row-sub">No quiz questions available yet.</p></div>`
        : `
      <div class="panel-card">
        ${
          ui.quizState.finished
            ? `
          <div style="text-align:center;padding:1.25rem;display:flex;flex-direction:column;align-items:center;gap:0.75rem;">
            <span class="pill-badge">Quiz Complete</span>
            <h2 style="font-size:1.5rem;font-weight:850;">Score: ${ui.quizState.correctCount} / ${safePool.length}</h2>
            <p class="row-sub">Your Sunrise Confidence meter has been updated.</p>
            <button class="dark-cta-btn" id="restart-quiz-btn">Practice Again</button>
          </div>
        `
            : `
          <div class="panel-head">
            <span class="pill-badge">${esc(current.subject)} · ${esc(current.topic || 'Practice')}</span>
            <div class="action-cluster">
              <span class="muted-pill">${idx + 1} / ${safePool.length}</span>
              ${
                canManage
                  ? renderMoreMenu(`
                      <button type="button" class="more-menu-item" data-edit-quiz="${esc(current.id)}">${ICONS.edit} Edit Question</button>
                      ${
                        allQuizzes.length > 1
                          ? `<button type="button" class="more-menu-item is-danger" data-del-quiz="${esc(current.id)}">${ICONS.trash} Delete</button>`
                          : ''
                      }
                    `)
                  : ''
              }
            </div>
          </div>
          <h2 style="font-size:1.1rem;font-weight:800;line-height:1.45;">${esc(current.question)}</h2>
          <div class="form-stack">
            ${(current.options || [])
              .map((opt, i) => {
                let cls = 'quiz-choice-btn';
                const ans = Number(current.correct_index ?? current.correctIndex ?? 0);
                if (ui.quizState.picked !== null) {
                  if (i === ans) cls += ' correct';
                  else if (i === ui.quizState.picked) cls += ' wrong';
                }
                return `<button class="${cls}" data-quiz-pick="${i}">${esc(opt)}</button>`;
              })
              .join('')}
          </div>
          ${
            ui.quizState.picked !== null
              ? `
            <div class="worksheet-box">
              <strong>${
                ui.quizState.picked === Number(current.correct_index ?? current.correctIndex ?? 0)
                  ? '✓ Correct!'
                  : 'Explanation:'
              }</strong>\n${esc(current.explanation)}
            </div>
            <button class="dark-cta-btn" id="next-quiz-btn" style="align-self:flex-end;">
              ${idx + 1 >= safePool.length ? 'Finish Quiz' : 'Next →'}
            </button>
          `
              : ''
          }
        `
        }
      </div>
    `
    }
  `;
}

function buildFlashcardsSubstage(user) {
  const cards = getVisibleFlashcards(user);
  const card = cards.length ? cards[ui.cardState.index % cards.length] : null;
  const masteredIds = personalState.masteredCardIds || [];
  const masteredCount = cards.filter((c) => masteredIds.includes(c.id)).length;
  const editingCard = ui.editingCardId ? cards.find((c) => c.id === ui.editingCardId) : null;
  const canManage = isStaff(user);

  return `
    <div class="panel-head">
      <span class="pill-badge">${masteredCount} / ${cards.length} Mastered</span>
      <div class="action-cluster">
        ${
          user.role !== 'visitor'
            ? `<button class="dark-cta-btn" id="toggle-card-modal">${ICONS.plus} ${
                ui.showCardModal || editingCard ? 'Close' : 'New Card'
              }</button>`
            : ''
        }
        ${
          card && canManage
            ? renderMoreMenu(`
                <button type="button" class="more-menu-item" data-edit-card="${esc(card.id)}">${ICONS.edit} Edit Card</button>
                ${
                  cards.length > 1
                    ? `<button type="button" class="more-menu-item is-danger" data-del-card="${esc(card.id)}">${ICONS.trash} Delete Card</button>`
                    : ''
                }
              `)
            : ''
        }
      </div>
    </div>

    ${
      ui.showCardModal || editingCard
        ? `
      <form class="panel-card form-stack" id="upsert-card-form">
        <div class="panel-head">
          <h3 class="panel-title">${editingCard ? 'Edit Flashcard' : 'Create Flashcard'}</h3>
          <button type="button" class="outline-btn" id="cancel-card-edit">Cancel</button>
        </div>
        <input type="hidden" name="id" value="${esc(editingCard?.id || '')}" />
        <select class="field-input" name="subject">
          ${getAllKnownSubjects()
            .map(
              (s) => `<option value="${esc(s)}" ${editingCard?.subject === s ? 'selected' : ''}>${esc(s)}</option>`
            )
            .join('')}
        </select>
        <input class="field-input" name="front" value="${esc(editingCard?.front || '')}" placeholder="Front Question / Prompt" required />
        <textarea class="field-input" name="back" rows="2" placeholder="Back Answer / Formula" required>${esc(
          editingCard?.back || ''
        )}</textarea>
        <button class="dark-cta-btn" type="submit">${ICONS.check} Save Card</button>
      </form>
    `
        : ''
    }

    ${
      card
        ? `
      <div class="flashcard-3d-scene" id="flip-card-stage" role="button" tabindex="0" aria-label="Flip flashcard">
        <div class="flashcard-3d-inner ${ui.cardState.flipped ? 'is-flipped' : ''}" id="flashcard-3d-inner">
          <div class="flashcard-face front">
            <span class="pill-badge">${esc(card.subject)} · QUESTION</span>
            <h2 style="font-size:1.15rem;font-weight:800;max-width:560px;line-height:1.45;white-space:pre-line;">
              ${esc(card.front)}
            </h2>
            <span class="row-sub">${masteredIds.includes(card.id) ? '✓ Mastered' : 'Tap card to flip'}</span>
          </div>
          <div class="flashcard-face back">
            <span class="pill-badge">${esc(card.subject)} · ANSWER</span>
            <h2 style="font-size:1.12rem;font-weight:800;max-width:560px;line-height:1.45;white-space:pre-line;">
              ${esc(card.back)}
            </h2>
            <span class="row-sub">Tap to flip back</span>
          </div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;gap:0.5rem;align-items:center;">
        <button class="outline-btn" id="prev-card-btn">← Prev</button>
        <button class="gold-cta-btn" data-master-card="${esc(card.id)}">
          ${masteredIds.includes(card.id) ? '✓ Mastered' : 'Mark Mastered'}
        </button>
        <button class="dark-cta-btn" id="next-card-btn">Next →</button>
      </div>
    `
        : ''
    }
  `;
}

function buildFocusScratchpadSubstage() {
  return `
    <div class="two-col-grid">
      <section class="panel-card">
        <div class="panel-head">
          <h2 class="panel-title">Focus Timer</h2>
          <span class="pill-badge">${personalState.focusMinutesToday || 25}m Today</span>
        </div>
        <div class="timer-readout-big js-timer-readout ${ui.timerRunning ? 'is-ticking' : ''}">${formatClock(
          ui.timerSeconds
        )}</div>
        <div style="display:flex;justify-content:center;align-items:center;gap:0.55rem;flex-wrap:wrap;">
          <button class="dark-cta-btn" data-timer-action="toggle">${ui.timerRunning ? 'Pause' : 'Start Focus'}</button>
          <select class="field-input compact-select" id="timer-preset-select" aria-label="Timer duration">
            <option value="25" ${Math.round(ui.timerSeconds / 60) === 25 ? 'selected' : ''}>25m Deep Focus</option>
            <option value="15" ${Math.round(ui.timerSeconds / 60) === 15 ? 'selected' : ''}>15m Sprint</option>
            <option value="5" ${Math.round(ui.timerSeconds / 60) === 5 ? 'selected' : ''}>5m Break</option>
          </select>
        </div>

        <div style="border-top:1px solid var(--border-warm);padding-top:0.85rem;margin-top:0.35rem;">
          <h3 class="panel-title" style="margin-bottom:0.45rem;">Study Checklist</h3>
          ${(personalState.tasks || [])
            .map(
              (item) => `
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <div class="checklist-row ${item.done ? 'done' : ''}" data-check-id="${esc(item.id)}" style="flex:1;">
                <span class="check-box-sq">${item.done ? '✓' : ''}</span>
                <span>${esc(item.title)}</span>
              </div>
              <button class="quiet-x-btn" data-del-task="${esc(item.id)}" aria-label="Remove task">✕</button>
            </div>
          `
            )
            .join('')}
          <form class="chat-input-bar" id="add-checklist-form" style="margin-top:0.55rem;">
            <input class="field-input" name="title" placeholder="Add study goal..." required />
            <button class="dark-cta-btn" type="submit">Add</button>
          </form>
        </div>
      </section>

      <section class="panel-card">
        <div class="panel-head">
          <h2 class="panel-title">Scratchpad & Math Check</h2>
          <span class="muted-pill">Auto-Saved</span>
        </div>
        <textarea class="field-input" id="scratchpad-area" rows="7" placeholder="Write rough calculations, formulas, or outlines offline...">${esc(
          personalState.scratchpad || ''
        )}</textarea>

        <form class="chat-input-bar" id="quick-calc-form">
          <input class="field-input" name="expr" placeholder="Math check e.g. (15600 / 13) * 12" required />
          <button class="outline-btn" type="submit">=</button>
        </form>
        ${ui.calcOutput ? `<div class="pill-badge" style="align-self:flex-start;">= ${esc(ui.calcOutput)}</div>` : ''}
      </section>
    </div>
  `;
}

/* ==========================================================================
   9. MESSAGES & STUDY GROUPS (PDF, PHOTO & VIDEO UPLOADS + BUILT-IN OPENER)
   ========================================================================== */

function buildMessagesStage(user) {
  if (user.role === 'visitor') {
    return `
      <section class="panel-card">
        <h2 class="panel-title">Chats & Study Groups</h2>
        <p class="row-sub">Apply to join i-tutor to message educators and share PDFs, photos & study videos.</p>
        <div><button class="dark-cta-btn" id="visitor-apply-chat">Apply to Join</button></div>
      </section>
    `;
  }

  const superEdit = canEditEverything(user);
  const staffMember = isStaff(user);
  const isParent = user.role === 'parent';
  const parentChild = isParent ? getParentLinkedChild(user) : null;
  const rooms = getVisibleRooms(user);
  const unreadRoomCount = [...getUnreadRoomCounts(user, rooms).values()].filter((count) => count > 0).length;
  const groupRoomCount = rooms.filter((room) => room.room_type === 'group').length;
  const savedRoomCount = rooms.filter((room) => getChatRoomPrefs(user.id, room.id).saved).length;
  const activeRoom = getActiveRoom(user);
  const activeMeta = activeRoom ? getRoomDisplayMeta(activeRoom, user) : null;
  const activeRoomPrefs = activeRoom ? getChatRoomPrefs(user.id, activeRoom.id) : null;
  const roomMessages = activeRoom ? getChatRoomMessages(activeRoom.id, user.id) : [];
  const shortcutRooms = rooms.filter((room) => getChatRoomPrefs(user.id, room.id).shortcut);
  const editingRoom = ui.editingRoomId ? rooms.find((r) => r.id === ui.editingRoomId) : null;

  const activeProfiles = (vaultState.profiles || []).filter(
    (p) => p.id !== user.id && p.role !== 'visitor' && p.status === 'active'
  );
  const directRecipients = staffMember
    ? activeProfiles
    : activeProfiles.filter((p) => p.role === 'teacher' || p.role === 'admissions' || p.role === 'admin');

  const knownSubjects = getAllKnownSubjects();
  const effectiveNewKind = staffMember ? ui.newChatKind || 'direct' : 'direct';
  const splitClasses = [
    'messenger-split',
    rooms.length > 1 ? 'has-multiple-rooms' : '',
    ui.mobileChatThreadOpen ? 'is-mobile-thread-open' : ''
  ]
    .filter(Boolean)
    .join(' ');

  const renderDirectRecipientList = () => {
    const recipientRows = directRecipients.map((person) => {
      const displayName = String(person.name || 'Unnamed account');
      const roleLabel = formatRoleLabel(person.role);
      const subjects = Array.isArray(person.subjects) ? person.subjects.filter(Boolean) : [];
      const linkedChild = person.role === 'parent' ? getParentLinkedChild(person) : null;
      const roleDetail = String(
        person.role === 'student'
          ? person.grade || subjects.join(', ') || 'Student'
          : person.role === 'teacher'
            ? subjects.join(', ') || 'Teacher'
            : person.role === 'parent'
              ? linkedChild?.name ? `Parent of ${linkedChild.name}` : 'Parent / guardian'
              : roleLabel
      );
      const presence = getProfilePresence(person, user);
      const searchText = [displayName, roleLabel, roleDetail, subjects.join(' ')].join(' ').toLowerCase();
      const additionalDetail = roleDetail.toLowerCase() === roleLabel.toLowerCase()
        ? ''
        : ` · ${esc(roleDetail)}`;
      return `
        <label class="direct-recipient-option" data-direct-recipient data-recipient-search="${esc(searchText)}">
          ${renderAvatarHTML(person, { size: 46, showPresence: true })}
          <span class="direct-recipient-copy">
            <strong>${esc(displayName)}</strong>
            <span class="direct-recipient-meta">${esc(roleLabel)}${additionalDetail}</span>
            <span class="direct-recipient-presence ${presence.isOnline ? 'is-online' : ''}">${esc(presence.label)}</span>
          </span>
          <input class="direct-recipient-radio" type="radio" name="target_user_id" value="${esc(person.id)}" aria-label="Select ${esc(displayName)}, ${esc(roleLabel)}, ${esc(presence.label)}" />
        </label>`;
    }).join('');

    return `
      <div class="direct-recipient-directory">
        <label class="direct-recipient-search-shell" for="direct-recipient-search">
          ${ICONS.search}
          <input id="direct-recipient-search" type="search" placeholder="Search people by name, role, or subject…" autocomplete="off" aria-label="Search people to message"${directRecipients.length ? '' : ' disabled'} />
        </label>
        <fieldset class="direct-recipient-fieldset">
          <legend>People you can message <span>· ${directRecipients.length}</span></legend>
          <div class="direct-recipient-list" id="direct-recipient-list">
            ${recipientRows || '<p class="direct-recipient-empty">No active people are available to message.</p>'}
            ${recipientRows ? '<p class="direct-recipient-empty" id="direct-recipient-no-results" hidden>No people match your search.</p>' : ''}
          </div>
        </fieldset>
      </div>`;
  };

  return `
    <div class="page-header-row messages-page-heading">
      <div class="messages-heading-copy">
        <h1 tabindex="-1">Messages</h1>
        <p>${
          isParent
            ? `Connect with ${parentChild ? `${esc(parentChild.name)}'s teachers` : "your child's teachers"} and the academy.`
            : 'Connect, learn and grow together.'
        }</p>
      </div>
    </div>

    ${
      ui.showGroupCreator || editingRoom
        ? editingRoom
          ? `
      <form class="panel-card form-stack" id="upsert-room-form">
        <div class="panel-head">
          <h3 class="panel-title">Edit Channel · ${esc(editingRoom.name)}</h3>
          <button type="button" class="outline-btn" id="cancel-room-edit">Cancel</button>
        </div>
        <input type="hidden" name="id" value="${esc(editingRoom.id)}" />
        <input type="hidden" name="chat_kind" value="${esc(editingRoom.room_type || 'group')}" />
        <div class="form-grid-2">
          <input class="field-input" name="name" value="${esc(editingRoom.name || '')}" placeholder="Channel Name" required />
          <input class="field-input" name="subject" value="${esc(editingRoom.subject || 'Mathematics')}" placeholder="Subject / Topic" required />
        </div>
        <input class="field-input" name="members_label" value="${esc(
          editingRoom.members_label || ''
        )}" placeholder="Subtitle / members" />
        <button class="dark-cta-btn" type="submit">${ICONS.check} Save Changes</button>
      </form>
    `
          : `
      <form class="panel-card form-stack" id="upsert-room-form" style="padding:0.85rem;gap:0.55rem;">
        <div class="panel-head" style="flex-wrap:wrap;gap:0.35rem;">
          <h3 class="panel-title">${staffMember ? 'New Chat' : 'New Message'}</h3>
          <button type="button" class="outline-btn" id="cancel-room-edit" style="margin-left:auto;">Cancel</button>
          ${
            staffMember
              ? `
            <div class="subtab-bar" style="width:100%;">
              <button type="button" class="subtab-btn ${
                effectiveNewKind === 'direct' ? 'is-active' : ''
              }" data-chat-kind="direct">1:1 Direct Chat</button>
              <button type="button" class="subtab-btn ${
                effectiveNewKind === 'group' ? 'is-active' : ''
              }" data-chat-kind="group">Subject Group</button>
            </div>
          `
              : ''
          }
        </div>
        <input type="hidden" name="chat_kind" value="${esc(effectiveNewKind)}" />
        ${
          effectiveNewKind === 'direct'
            ? `
          ${renderDirectRecipientList()}
          <div class="form-grid-2 direct-chat-opening-fields" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0.5rem;">
            <input class="field-input" name="initial_note" placeholder="${esc(
              isParent && parentChild
                ? `Topic (optional) — Update on ${parentChild.name}`
                : 'Topic (optional) — e.g. Homework question'
            )}" />
            <input class="field-input" name="opening_message" placeholder="First message (optional — opens chat)..." />
          </div>
          <button class="dark-cta-btn direct-chat-open-btn" type="submit"${directRecipients.length ? '' : ' disabled'}>${ICONS.messages} Open Chat</button>
        `
            : `
          <div class="form-grid-2" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0.5rem;">
            <select class="field-input" name="subject" required>
              ${knownSubjects
                .map((subj) => `<option value="${esc(subj)}">${esc(subj)}</option>`)
                .join('')}
            </select>
            <input class="field-input" name="name" placeholder="Group name e.g. Exam Prep Hub" required />
          </div>
          <div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0.5rem;align-items:end;">
            <input class="field-input" name="members_label" value="Students & Educators · ${esc(
              user.name
            )}" placeholder="Subtitle / members" />
            <button class="dark-cta-btn" type="submit" style="margin-bottom:0.1rem;">${ICONS.check} Create Group</button>
          </div>
        `
        }
      </form>
    `
        : ''
    }

    ${
      !rooms.length
        ? `
      <div class="worksheet-box" style="text-align:center;padding:1.15rem 0.9rem;">
        <p class="row-sub" style="margin-bottom:0.55rem;">No conversations yet.</p>
        <button type="button" class="dark-cta-btn" id="empty-start-chat-btn" style="width:100%;">${ICONS.plus} Start a Chat</button>
      </div>
    `
        : `
    <div class="${splitClasses}">
      <aside class="room-list-pane" aria-label="Conversations">
        <span class="row-sub room-list-eyebrow">Conversations · ${rooms.length}</span>
        ${shortcutRooms.length ? `
          <div class="chat-shortcut-panel" aria-label="Chat shortcuts">
            <span class="chat-shortcut-label">Quick access</span>
            <div class="chat-shortcut-chips">
              ${shortcutRooms.slice(0, 6).map((room) => {
                const meta = getRoomDisplayMeta(room, user);
                return `<button type="button" class="chat-shortcut-chip" data-chat-shortcut="${esc(room.id)}" title="Open ${esc(meta.title)}">${esc(meta.title)}</button>`;
              }).join('')}
            </div>
          </div>
        ` : ''}
        <label class="room-search-shell" for="room-search-input">
          ${ICONS.search}
          <input id="room-search-input" type="search" placeholder="Search conversations…" autocomplete="off" value="${esc(
            ui.roomSearch || ''
          )}" aria-label="Search conversations" />
        </label>
        <div class="room-filter-chips" role="group" aria-label="Filter conversations">
          <button type="button" class="room-chip${(ui.roomFilter || 'all') === 'all' ? ' is-active' : ''}" data-room-filter="all" aria-pressed="${(ui.roomFilter || 'all') === 'all'}">
            <span>All</span><span class="room-chip-count">${rooms.length}</span>
          </button>
          <button type="button" class="room-chip${ui.roomFilter === 'unread' ? ' is-active' : ''}" data-room-filter="unread" aria-pressed="${ui.roomFilter === 'unread'}">
            <span>Unread</span><span class="room-chip-count">${unreadRoomCount}</span>
          </button>
          <button type="button" class="room-chip${ui.roomFilter === 'groups' ? ' is-active' : ''}" data-room-filter="groups" aria-pressed="${ui.roomFilter === 'groups'}">
            <span>Groups</span><span class="room-chip-count">${groupRoomCount}</span>
          </button>
          <button type="button" class="room-chip${ui.roomFilter === 'saved' ? ' is-active' : ''}" data-room-filter="saved" aria-pressed="${ui.roomFilter === 'saved'}">
            <span>Saved</span><span class="room-chip-count">${savedRoomCount}</span>
          </button>
        </div>
        <div id="chat-room-list-items" style="display:flex;flex-direction:column;">${renderRoomListButtonsHTML(
          rooms,
          activeRoom,
          user
        )}</div>
      </aside>

      <section class="chat-stage-pane" data-chat-theme="${esc(activeRoomPrefs?.theme || 'classic')}" aria-label="Conversation thread">
        ${
          activeRoom
            ? `
          <div class="panel-head chat-room-header">
            <button type="button" class="mobile-chat-back-btn" id="mobile-chat-back-btn" aria-label="Back to conversations" title="Back to conversations">
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m15 18-6-6 6-6" /></svg>
            </button>
            <span id="chat-header-avatar-slot" class="chat-room-avatar">
              ${renderRoomAvatarWithPresenceHTML(activeRoom, activeMeta, 46)}
            </span>
            <div class="chat-room-identity">
              <h2 class="panel-title chat-room-title" id="chat-header-title" tabindex="-1">${esc(
                activeMeta ? activeMeta.title : activeRoom.name
              )}</h2>
              <div id="chat-header-presence" class="chat-room-meta" aria-live="polite">
                ${renderActiveRoomHeaderSubtitleHTML(activeRoom, activeMeta)}
              </div>
            </div>
            <div class="chat-room-actions">
              ${
                activeRoom.room_type === 'direct'
                  ? `<button type="button" class="chat-audio-call-btn" data-call-action="start" data-call-room="${esc(activeRoom.id)}" data-call-peer="${esc((activeRoom.participant_ids || []).find((pid) => pid !== user.id) || '')}" data-call-peer-name="${esc(activeMeta ? activeMeta.title : activeRoom.name)}" aria-label="Start audio call" title="Audio call">${ICONS.phone}</button>`
                  : ''
              }
              ${renderChatRoomMenuHTML(activeRoom, user, activeRoomPrefs)}
            </div>
          </div>

          <div class="chat-messages-scroll" id="chat-messages-scroll" data-chat-account="${esc(user.id)}">
            ${renderChatMessagesInnerHTML(roomMessages, user, superEdit, activeRoom)}
          </div>

          ${
            ui.stagedChatAttachments.length > 0
              ? `
            <div class="chat-staged-strip">
              ${renderAttachmentGalleryHTML(ui.stagedChatAttachments, { compact: true, removablePrefix: 'chat' })}
            </div>
          `
              : ''
          }

          <form class="chat-composer-bar" id="send-msg-form" data-room-id="${esc(activeRoom.id)}">
            <div class="chat-emoji-wrap">
              <button type="button" class="chat-emoji-btn" data-chat-emoji-toggle aria-label="Open emoji picker" aria-controls="chat-emoji-popover" aria-expanded="false" title="Emoji">
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M8.3 14.1a4.4 4.4 0 0 0 7.4 0M8.8 9.4h.01M15.2 9.4h.01"/></svg>
              </button>
              <div class="chat-emoji-popover" id="chat-emoji-popover" hidden>
                ${['😀','😂','❤️','👍','🙏','😭','😅','🔥','✨','🎉','😍','🤝','👏','💪','⭐','😊','😢','😡','💯','✅','📌','📚','✏️','🎓','⏰','☕','🌈','😎','🤔','😴','🙌','💬']
                  .map((emoji) => `<button type="button" class="chat-emoji-item" data-chat-emoji="${emoji}" aria-label="Insert ${emoji}">${emoji}</button>`)
                  .join('')}
              </div>
            </div>
            <div class="chat-field-shell">
              <input
                class="field-input chat-text-field"
                id="chat-text-input"
                name="body"
                autocomplete="off"
                enterkeyhint="send"
                aria-label="Message text"
                value="${esc(ui.chatDraftText)}"
                placeholder="${
                  ui.uploadingTarget === 'chat'
                    ? 'Uploading attachment...'
                    : 'Type a message...'
                }"
              />
              <button type="button" class="chat-attach-inside" data-chat-attach aria-label="Attach a photo, PDF, or video" title="Attach a photo, PDF, or video">
                ${ICONS.paperclip}
              </button>
              <input
                type="file"
                id="chat-media-input"
                accept="image/*,application/pdf,.pdf,video/*"
                multiple
                hidden
              />
            </div>
            <button class="dark-cta-btn chat-send-btn" type="submit" aria-label="Send message">${ICONS.send}</button>
          </form>
        `
            : `
          <div class="worksheet-box" style="margin:auto 0;text-align:center;">
            <strong style="display:block;margin-bottom:0.35rem;">Start Messaging</strong>
            <p class="row-sub" style="margin-bottom:0.65rem;">Tap <strong>${
              staffMember ? '+ New Chat' : '+ Message Teacher'
            }</strong> above to open a conversation.</p>
          </div>
        `
        }
      </section>
    </div>
    `
    }
  `;
}

function renderMessagesComposeButton(user) {
  const editingRoom = ui.editingRoomId ? getVisibleRooms(user).find((room) => room.id === ui.editingRoomId) : null;
  const composeIsOpen = Boolean(ui.showGroupCreator || editingRoom);
  return `<button type="button" class="messages-compose-btn ${composeIsOpen ? 'is-open' : ''}"
    id="toggle-group-creator"
    aria-label="${composeIsOpen ? 'Close chat editor' : 'Start a new chat'}"
    title="${composeIsOpen ? 'Close chat editor' : 'New chat'}"
    aria-expanded="${composeIsOpen ? 'true' : 'false'}">
    <span class="messages-compose-glyph">${composeIsOpen ? ICONS.close : ICONS.newChat}</span>
    <span class="messages-compose-label">${composeIsOpen ? 'Close' : 'New chat'}</span>
  </button>`;
}

/* ==========================================================================
   10. BROADCASTS & ATTENDANCE (CLEAN TOGGLES + QUIET ⋯ MENUS)
   ========================================================================== */

function resetQrAttendanceState(accountId = '') {
  stopAttendanceCamera();
  Object.assign(ui.qrAttendance, {
    accountId,
    status: null,
    loading: false,
    error: '',
    activeSessionId: '',
    challenge: null,
    scannerOpen: false,
    scannerBusy: false,
    scanMessage: '',
    scanError: '',
    lastScan: null
  });
}

function qrAttendanceState(user) {
  if (ui.qrAttendance.accountId !== user?.id) resetQrAttendanceState(user?.id || '');
  return ui.qrAttendance;
}

function attendanceTypeLabel(type) {
  return type === 'school' ? 'Normal school' : 'i-tutor lesson';
}

function attendanceStatusLabel(status) {
  if (status === 'confirmed') return 'PRESENT · VERIFIED';
  if (status === 'rejected') return 'NOT VERIFIED';
  return 'SCAN SAVED · AWAITING STAFF';
}

function attendanceStatusClass(status) {
  if (status === 'confirmed') return 'is-confirmed';
  if (status === 'rejected') return 'is-rejected';
  return 'is-pending';
}

function formatAttendanceTime(value) {
  const parsed = Date.parse(value || '');
  if (!Number.isFinite(parsed)) return '';
  return new Date(parsed).toLocaleString([], {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
  });
}

function flattenAttendanceCheckins(status) {
  return (status?.sessions || [])
    .flatMap((session) => (session.checkins || []).map((checkin) => ({ ...checkin, session })))
    .sort((a, b) => Date.parse(b.scanned_at || 0) - Date.parse(a.scanned_at || 0));
}

function buildLearnerAttendancePanel(user, state) {
  const scans = flattenAttendanceCheckins(state.status);
  const latest = state.lastScan
    ? { ...state.lastScan, session: state.lastScan.session || scans[0]?.session }
    : scans[0];
  return `
    <section class="panel-card qr-attendance-panel learner-scan-panel">
      <div class="panel-head">
        <div>
          <span class="eyebrow-label">SECURE QR CHECK-IN</span>
          <h2 class="panel-title">Scan while you are in the room</h2>
        </div>
        <span class="live-security-pill"><span></span> 15-second code</span>
      </div>
      <p class="row-sub qr-explainer">Sign in as yourself, then scan the QR on the staff screen. Your scan is written to the database immediately as <strong>pending</strong>. It counts as attendance only after staff see you and confirm your physical presence.</p>

      ${state.scanMessage ? `<div class="attendance-feedback is-success" role="status">${esc(state.scanMessage)}</div>` : ''}
      ${state.scanError ? `<div class="attendance-feedback is-error" role="alert">${esc(state.scanError)}</div>` : ''}

      ${
        state.scannerOpen
          ? `<div class="attendance-camera-shell">
              <video id="attendance-camera-preview" class="attendance-camera-preview" muted playsinline aria-label="QR camera preview"></video>
              <div class="attendance-scan-frame" aria-hidden="true"></div>
              <p id="attendance-camera-status" class="camera-helper">${state.scannerBusy ? 'Saving your scan…' : 'Point the square at the current attendance QR.'}</p>
              <button type="button" class="outline-btn" id="close-attendance-camera">Close camera</button>
            </div>`
          : `<div class="attendance-scan-actions">
              <button type="button" class="dark-cta-btn" id="open-attendance-camera">${ICONS.scan || '▣'} Open QR Camera</button>
              <label class="outline-btn attendance-file-label" for="attendance-qr-photo">Choose QR Photo</label>
              <input class="visually-hidden" id="attendance-qr-photo" type="file" accept="image/*" />
            </div>
            <details class="attendance-manual-fallback">
              <summary>Camera unavailable? Paste scanner result</summary>
              <form id="attendance-paste-form" class="attendance-paste-row">
                <input class="field-input" name="qrValue" autocomplete="off" placeholder="itutor-attendance:ita1…" required />
                <button class="outline-btn" type="submit">Check in</button>
              </form>
            </details>`
      }

      ${
        latest
          ? `<div class="attendance-current-state ${attendanceStatusClass(latest.status)}">
              <div>
                <span class="eyebrow-label">LATEST STATE</span>
                <strong>${esc(attendanceStatusLabel(latest.status))}</strong>
                <small>${esc(attendanceTypeLabel(latest.session?.attendance_type))} · ${esc(latest.session?.title || 'Attendance')} · ${esc(formatAttendanceTime(latest.scanned_at))}</small>
              </div>
              <span class="attendance-state-mark">${latest.status === 'confirmed' ? '✓' : latest.status === 'rejected' ? '×' : '…'}</span>
            </div>`
          : `<div class="attendance-empty-state">No QR check-in yet. Ask the staff member to display the live code.</div>`
      }

      ${
        scans.length > 1
          ? `<div class="attendance-history-mini">
              ${scans.slice(1, 6).map((item) => `
                <div class="attendance-history-row">
                  <span><strong>${esc(item.session.title)}</strong><small>${esc(attendanceTypeLabel(item.session.attendance_type))} · ${esc(formatAttendanceTime(item.scanned_at))}</small></span>
                  <span class="attendance-status-chip ${attendanceStatusClass(item.status)}">${esc(attendanceStatusLabel(item.status))}</span>
                </div>`).join('')}
            </div>`
          : ''
      }
    </section>
  `;
}

function buildParentAttendancePanel(user, state) {
  const child = getParentLinkedChild(user);
  const scans = flattenAttendanceCheckins(state.status);
  const latest = scans[0];
  return `
    <section class="panel-card qr-attendance-panel">
      <div class="panel-head">
        <div>
          <span class="eyebrow-label">LIVE QR ATTENDANCE</span>
          <h2 class="panel-title">${esc(child?.name || 'Linked learner')}</h2>
        </div>
        <span class="live-security-pill"><span></span> Live status</span>
      </div>
      ${
        !child
          ? `<div class="attendance-feedback is-error">Ask Admissions to link your learner before attendance can appear here.</div>`
          : latest
            ? `<div class="attendance-current-state ${attendanceStatusClass(latest.status)}">
                <div>
                  <span class="eyebrow-label">${esc(attendanceTypeLabel(latest.session.attendance_type))}</span>
                  <strong>${esc(attendanceStatusLabel(latest.status))}</strong>
                  <small>${esc(latest.session.title)} · ${esc(formatAttendanceTime(latest.scanned_at))}${latest.decided_by_name ? ` · checked by ${esc(latest.decided_by_name)}` : ''}</small>
                </div>
                <span class="attendance-state-mark">${latest.status === 'confirmed' ? '✓' : latest.status === 'rejected' ? '×' : '…'}</span>
              </div>
              <p class="row-sub qr-explainer">A pending scan is visible immediately but does <strong>not</strong> mean presence has been verified. “Present · Verified” appears only after staff confirm your learner in person.</p>
              <div class="attendance-history-mini">
                ${scans.slice(1, 7).map((item) => `
                  <div class="attendance-history-row">
                    <span><strong>${esc(item.session.title)}</strong><small>${esc(attendanceTypeLabel(item.session.attendance_type))} · ${esc(formatAttendanceTime(item.scanned_at))}</small></span>
                    <span class="attendance-status-chip ${attendanceStatusClass(item.status)}">${esc(attendanceStatusLabel(item.status))}</span>
                  </div>`).join('')}
              </div>`
            : `<div class="attendance-empty-state">No QR attendance scan has been saved for ${esc(child.name)} yet.</div>`
      }
    </section>
  `;
}

function buildStaffAttendancePanel(user, state) {
  const sessions = state.status?.sessions || [];
  const ownOpen = sessions.filter((item) => item.status === 'open' && item.host_id === user.id);
  let active = sessions.find((item) => item.id === state.activeSessionId && item.status === 'open');
  if (!active) active = ownOpen[0] || null;
  if (active && state.activeSessionId !== active.id) state.activeSessionId = active.id;
  const challenge = state.challenge?.sessionId === active?.id ? state.challenge : null;
  const activeCheckins = active?.checkins || [];
  const pending = activeCheckins.filter((item) => item.status === 'pending');
  const confirmed = activeCheckins.filter((item) => item.status === 'confirmed');

  return `
    <section class="panel-card qr-attendance-panel staff-host-panel">
      <div class="panel-head">
        <div>
          <span class="eyebrow-label">LIVE, ROTATING QR</span>
          <h2 class="panel-title">Physical attendance check-in</h2>
        </div>
        <span class="live-security-pill"><span></span> Anti-replay active</span>
      </div>
      <div class="attendance-security-note">
        <strong>How verification works</strong>
        <span>Code changes every 15 seconds</span><span>Old and repeated scans are rejected</span><span>Staff must confirm each learner in person</span>
      </div>

      ${state.error ? `<div class="attendance-feedback is-error" role="alert">${esc(state.error)}</div>` : ''}

      ${
        active
          ? `<div class="qr-host-grid">
              <div class="qr-display-card">
                <div class="qr-session-type">${esc(attendanceTypeLabel(active.attendance_type))}</div>
                <h3>${esc(active.title)}</h3>
                <p>${esc(active.subject || 'General attendance')}${active.class_name ? ` · ${esc(active.class_name)}` : ''}</p>
                ${
                  challenge
                    ? `<img id="attendance-host-qr" class="attendance-host-qr" src="${esc(challenge.imageDataUrl)}" alt="Live attendance QR code" />
                       <div class="qr-expiry-row"><span>QR version ${esc(challenge.version)}</span><strong id="attendance-qr-countdown" data-expires="${esc(challenge.expiresAt)}">Refreshing…</strong></div>
                       <div class="qr-expiry-track"><span id="attendance-qr-progress"></span></div>`
                    : `<div class="qr-loading-box">${state.loading ? 'Preparing secure QR…' : 'QR not loaded.'}</div>
                       <button type="button" class="outline-btn" data-host-attendance="${esc(active.id)}">Reload QR</button>`
                }
                <div class="attendance-host-actions">
                  <button type="button" class="outline-btn" data-refresh-attendance-qr="${esc(active.id)}">Refresh QR</button>
                  <button type="button" class="danger-outline-btn" data-close-attendance="${esc(active.id)}">Close session</button>
                </div>
              </div>

              <div class="attendance-live-roster">
                <div class="panel-head">
                  <div><span class="eyebrow-label">LIVE ROSTER</span><h3>${activeCheckins.length} scanned · ${confirmed.length} verified</h3></div>
                  ${pending.length ? `<span class="pending-count-badge">${pending.length} awaiting you</span>` : ''}
                </div>
                ${
                  activeCheckins.length
                    ? activeCheckins.map((item) => `
                      <div class="attendance-roster-row ${attendanceStatusClass(item.status)}">
                        <div>
                          <strong>${esc(item.learner_name)}</strong>
                          <small>${esc(formatAttendanceTime(item.scanned_at))} · ${esc(attendanceStatusLabel(item.status))}</small>
                        </div>
                        ${
                          item.status === 'pending'
                            ? `<div class="attendance-decision-actions">
                                <button type="button" class="confirm-presence-btn" data-attendance-decision="confirmed" data-checkin-id="${esc(item.id)}">See learner · Confirm</button>
                                <button type="button" class="reject-presence-btn" data-attendance-decision="rejected" data-checkin-id="${esc(item.id)}">Not here</button>
                              </div>`
                            : `<span class="attendance-state-mark small">${item.status === 'confirmed' ? '✓' : '×'}</span>`
                        }
                      </div>`).join('')
                    : `<div class="attendance-empty-state">Waiting for learners to scan. New scans appear here automatically.</div>`
                }
              </div>
            </div>`
          : `<form id="create-qr-attendance-form" class="attendance-session-form">
              <div>
                <span class="eyebrow-label">START A SECURE SESSION</span>
                <h3>Choose the correct record type</h3>
                <p class="row-sub">Normal-school records and i-tutor lesson records stay separate.</p>
              </div>
              <div class="attendance-type-picker">
                <label><input type="radio" name="attendanceType" value="school" required /><span><strong>Normal school</strong><small>School day, class or subject attendance</small></span></label>
                <label><input type="radio" name="attendanceType" value="itutor" checked required /><span><strong>i-tutor lesson</strong><small>Academy or tutoring lesson attendance</small></span></label>
              </div>
              <div class="form-grid-2">
                <input class="field-input" name="title" maxlength="160" placeholder="Session name (e.g. Form 4 Maths)" required />
                <select class="field-input" name="subject" required>
                  <option value="">Choose subject</option>
                  ${getEditableSubjectsForUser(user).map((subject) => `<option value="${esc(subject)}">${esc(subject)}</option>`).join('')}
                </select>
              </div>
              <div class="form-grid-2">
                <input class="field-input" name="className" maxlength="120" placeholder="Class / grade (optional)" />
                <input class="field-input" name="locationHint" maxlength="160" placeholder="Room / venue (optional)" />
              </div>
              <button type="submit" class="dark-cta-btn">Create & Display Live QR</button>
            </form>`
      }

      ${
        sessions.length
          ? `<div class="attendance-session-list">
              <div class="panel-head"><h3>Recent QR sessions</h3><span class="row-sub">School and i-tutor remain distinct</span></div>
              ${sessions.slice(0, 10).map((session) => {
                const counts = session.checkins || [];
                const isActive = session.id === active?.id;
                return `<div class="attendance-session-row ${isActive ? 'is-active' : ''}">
                  <div><span class="attendance-type-tag ${session.attendance_type}">${esc(attendanceTypeLabel(session.attendance_type))}</span><strong>${esc(session.title)}</strong><small>${esc(session.host_name)} · ${esc(formatAttendanceTime(session.opened_at))} · ${counts.filter((item) => item.status === 'confirmed').length}/${counts.length} verified</small></div>
                  <div class="action-cluster">
                    ${session.status === 'open' && session.host_id === user.id ? `<button class="outline-btn" type="button" data-host-attendance="${esc(session.id)}">${isActive ? 'Hosting' : 'Display QR'}</button>` : ''}
                    ${session.status === 'open' ? `<button class="text-link-btn" type="button" data-close-attendance="${esc(session.id)}">Close</button>` : `<span class="pill-badge">Closed</span>`}
                  </div>
                </div>`;
              }).join('')}
            </div>`
          : ''
      }
    </section>
  `;
}

function buildQrAttendancePanel(user) {
  const state = qrAttendanceState(user);
  if (user.role === 'visitor') return '';
  if (state.loading && !state.status && !state.challenge) {
    return `<section class="panel-card qr-attendance-panel"><div class="attendance-empty-state">Loading secure attendance…</div></section>`;
  }
  if (!state.status && state.error) {
    return `<section class="panel-card qr-attendance-panel"><div class="attendance-feedback is-error">${esc(state.error)}</div><button type="button" class="outline-btn" id="retry-attendance-status">Retry</button></section>`;
  }
  if (isStaff(user)) return buildStaffAttendancePanel(user, state);
  if (user.role === 'parent') return buildParentAttendancePanel(user, state);
  return buildLearnerAttendancePanel(user, state);
}

function buildBroadcastsAttendanceStage(user) {
  const canPost = isStaff(user);
  const isParent = user.role === 'parent';
  const parentChild = isParent ? getParentLinkedChild(user) : null;
  const students = (vaultState.profiles || []).filter((p) => p.role === 'student');
  const visibleBroadcasts = getVisibleBroadcasts(user);
  const visibleAttendance = getVisibleAttendance(user);
  const editingBc = ui.editingBroadcastId
    ? (vaultState.broadcasts || []).find((b) => b.id === ui.editingBroadcastId)
    : null;
  const editingAtt = ui.editingAttendanceId
    ? (vaultState.attendance || []).find((a) => a.id === ui.editingAttendanceId)
    : null;

  const isAnnouncements = ui.broadcastSubtab === 'announcements';

  return `
    <div class="page-header-row">
      <div>
        <h1>${isParent ? 'Attendance & Notices' : 'Broadcasts & Attendance'}</h1>
        <p>${
          isParent
            ? `Attendance records for ${parentChild ? parentChild.name : 'your child'} and official academy updates.`
            : 'Official academy notices and class attendance logs.'
        }</p>
      </div>
      ${
        canPost
          ? isAnnouncements
            ? `<button class="dark-cta-btn" id="btn-toggle-bc-creator">${ICONS.plus} ${
                ui.showBroadcastCreator || editingBc ? 'Close' : 'Post Notice'
              }</button>`
            : `<button class="dark-cta-btn" id="btn-toggle-att-creator">${ICONS.plus} ${
                ui.showAttendanceCreator || editingAtt ? 'Close' : 'Log Attendance'
              }</button>`
          : ''
      }
    </div>

    <div class="subtab-bar">
      <button class="subtab-btn ${isAnnouncements ? 'is-active' : ''}" data-bc-tab="announcements">
        Notices (${visibleBroadcasts.length})
      </button>
      <button class="subtab-btn ${!isAnnouncements ? 'is-active' : ''}" data-bc-tab="attendance">
        Attendance (${visibleAttendance.length})
      </button>
    </div>

    ${
      isAnnouncements
        ? `
      ${
        canPost && (ui.showBroadcastCreator || editingBc)
          ? `
        <form class="panel-card form-stack" id="upsert-broadcast-form">
          <div class="panel-head">
            <h2 class="panel-title">${editingBc ? 'Edit Broadcast' : 'Publish Broadcast'}</h2>
            <button type="button" class="outline-btn" id="cancel-bc-edit">Cancel</button>
          </div>
          <input type="hidden" name="id" value="${esc(editingBc?.id || '')}" />
          <div class="form-grid-2">
            <input class="field-input" name="title" value="${esc(editingBc?.title || '')}" placeholder="Headline" required />
            <select class="field-input" name="audience">
              <option value="students_parents" ${editingBc?.audience === 'students_parents' ? 'selected' : ''}>Students & Parents</option>
              <option value="students" ${editingBc?.audience === 'students' ? 'selected' : ''}>Students Only</option>
              <option value="parents" ${editingBc?.audience === 'parents' ? 'selected' : ''}>Parents Only</option>
            </select>
          </div>
          <textarea class="field-input" name="body" rows="2" placeholder="Announcement message..." required>${esc(
            editingBc?.body || ''
          )}</textarea>
          <button class="dark-cta-btn" type="submit">${ICONS.broadcast} ${editingBc ? 'Update' : 'Publish'}</button>
        </form>
      `
          : ''
      }

      <div class="form-stack" style="gap:0.85rem;">
        ${
          visibleBroadcasts.length === 0
            ? `<section class="panel-card"><p class="row-sub">No notices posted yet.</p></section>`
            : visibleBroadcasts
                .map(
                  (b) => `
          <article class="panel-card">
            <div class="panel-head">
              <span class="pill-badge">${esc(b.author_name)}</span>
              ${
                canPost
                  ? renderMoreMenu(`
                      <button type="button" class="more-menu-item" data-edit-bc="${esc(b.id)}">${ICONS.edit} Edit Notice</button>
                      <button type="button" class="more-menu-item is-danger" data-del-bc="${esc(b.id)}">${ICONS.trash} Delete Notice</button>
                    `)
                  : ''
              }
            </div>
            <h3 class="panel-title">${esc(b.title)}</h3>
            <p style="font-size:0.87rem;line-height:1.5;">${esc(b.body)}</p>
          </article>
        `
                )
                .join('')
        }
      </div>
    `
        : `
      ${buildQrAttendancePanel(user)}

      ${
        canPost && (ui.showAttendanceCreator || editingAtt)
          ? `
        <form class="panel-card form-stack" id="upsert-attendance-form">
          <div class="panel-head">
            <h2 class="panel-title">${editingAtt ? 'Edit Attendance' : 'Log Attendance'}</h2>
            <button type="button" class="outline-btn" id="cancel-att-edit">Cancel</button>
          </div>
          <input type="hidden" name="id" value="${esc(editingAtt?.id || '')}" />
          <div class="form-grid-2">
            <select class="field-input" name="student_id" required>
              ${students
                .map(
                  (s) =>
                    `<option value="${esc(s.id)}" ${editingAtt?.student_id === s.id ? 'selected' : ''}>${esc(
                      s.name
                    )} (${esc(s.grade)})</option>`
                )
                .join('')}
            </select>
            <select class="field-input" name="status" required>
              <option value="present" ${editingAtt?.status === 'present' ? 'selected' : ''}>Present ✓</option>
              <option value="late" ${editingAtt?.status === 'late' ? 'selected' : ''}>Late ⏱</option>
              <option value="absent" ${editingAtt?.status === 'absent' ? 'selected' : ''}>Absent ✕</option>
            </select>
          </div>
          <div class="form-grid-2">
            <select class="field-input" name="attendance_type" required>
              <option value="itutor" ${editingAtt?.attendance_type !== 'school' ? 'selected' : ''}>i-tutor lesson</option>
              <option value="school" ${editingAtt?.attendance_type === 'school' ? 'selected' : ''}>Normal school</option>
            </select>
            <select class="field-input" name="subject">
              ${getAllKnownSubjects()
                .map(
                  (s) => `<option value="${esc(s)}" ${editingAtt?.subject === s ? 'selected' : ''}>${esc(s)}</option>`
                )
                .join('')}
            </select>
          </div>
          <input class="field-input" type="date" name="session_date" aria-label="Attendance date" value="${esc(
            editingAtt?.session_date || new Date().toISOString().slice(0, 10)
          )}" required />
          <input class="field-input" name="lesson_note" value="${esc(
            editingAtt?.lesson_note || ''
          )}" placeholder="Lesson recap..." required />
          <button class="dark-cta-btn" type="submit">${ICONS.check} Save Attendance</button>
        </form>
      `
          : ''
      }

      <section class="panel-card">
        <h2 class="panel-title">${
          isParent
            ? `Attendance Log · ${esc(parentChild ? parentChild.name : 'My Child')}`
            : 'Class Attendance Log'
        }</h2>
        ${
          visibleAttendance.length === 0
            ? `<p class="row-sub">No attendance records logged yet${
                parentChild ? ` for ${esc(parentChild.name)}` : ''
              }.</p>`
            : visibleAttendance
                .map(
                  (a) => `
          <div class="list-row">
            <div class="list-row-col">
              <span class="row-title">${esc(a.student_name)} · ${esc(a.subject)} <span class="attendance-type-tag ${a.attendance_type === 'school' ? 'school' : 'itutor'}">${esc(attendanceTypeLabel(a.attendance_type))}</span></span>
              <span class="row-sub">${esc(a.session_date)} · ${esc(a.teacher_name)}${a.source === 'qr' ? ' · QR verified' : ''} — "${esc(a.lesson_note)}"</span>
            </div>
            <div class="action-cluster">
              <span class="pill-badge">${esc((a.status || 'present').toUpperCase())}</span>
              ${
                canPost && a.source !== 'qr'
                  ? renderMoreMenu(`
                      <button type="button" class="more-menu-item" data-edit-att="${esc(a.id)}">${ICONS.edit} Edit</button>
                      <button type="button" class="more-menu-item is-danger" data-del-att="${esc(a.id)}">${ICONS.trash} Remove</button>
                    `)
                  : a.source === 'qr' ? `<span class="qr-locked-label">Audit locked</span>` : ''
              }
            </div>
          </div>
        `
                )
                .join('')
        }
      </section>
    `
    }
  `;
}

/* ==========================================================================
   11. OFFICIAL FLYERS, REAL BOTSWANA PULA PRICES & ADMIN STUDIO
   ========================================================================== */

const BOTSWANA_CALC_OPTIONS = [
  { label: 'Breakthrough Classes (Standard 4–6) — P500 / mo', rate: 500 },
  { label: 'Breakthrough All Subjects (Standard 4–6) — P600 / mo', rate: 600 },
  { label: 'JCE Level — 1 Subject — P200 / mo', rate: 200 },
  { label: 'JCE Level — Science or Mathematics (1 Subject) — P250 / mo', rate: 250 },
  { label: 'JCE Level — Science & Mathematics Combo — P400 / mo', rate: 400 },
  { label: 'JCE Level — Core Subjects (5) — P600 / mo', rate: 600 },
  { label: 'JCE Level — Core + 1 Optional + 2 Practicals — P1,300 / mo', rate: 1300 },
  { label: 'BGCSE / IGCSE — Form 4 (Best 6 Package) — P750 / mo', rate: 750 },
  { label: 'BGCSE / IGCSE — Double Science (Part-Time) — P400 / mo', rate: 400 },
  { label: 'BGCSE / IGCSE — Double Science (Full-Time) — P450 / mo', rate: 450 },
  { label: 'BGCSE / IGCSE — Mathematics (Part-Time) — P250 / mo', rate: 250 },
  { label: 'BGCSE / IGCSE — Mathematics (Full-Time) — P300 / mo', rate: 300 },
  { label: 'BGCSE / IGCSE — Other Subject (Part-Time) — P200 / mo', rate: 200 },
  { label: 'BGCSE / IGCSE — Other Subject (Full-Time) — P250 / mo', rate: 250 }
];

function parseRegFeeNumeric(regFeeStr = 'P100') {
  const m = String(regFeeStr).match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : 100;
}

function buildTuitionContactsStage(user) {
  const info = vaultState.tuitionInfo || {};
  const contacts = info.contacts || {};
  const plans = info.plans || [];
  const flyers = Array.isArray(info.flyers) ? info.flyers : [];
  const contactNumbers = getBotswanaContactNumbers(contacts);
  const regFeeLabel = info.registration_fee || 'P100';
  const regFeeAmount = parseRegFeeNumeric(regFeeLabel);
  const promoBanner =
    info.promo_banner ||
    'WE OFFER FREE EXTRA LESSONS! — Homework assistance included · Experienced & caring tutors · Personalized attention';

  const superEdit = canEditEverything(user);
  const editingPlan = ui.editingPlanId ? plans.find((p) => p.id === ui.editingPlanId) : null;
  const editingFlyer = ui.editingFlyerId ? flyers.find((f) => f.id === ui.editingFlyerId) : null;
  const activeFlyerAttachment = ui.stagedFlyerAttachment || editingFlyer?.attachment || null;

  const firstMonthTotal = ui.feeCalcMonthly + (ui.feeCalcIncludeReg ? regFeeAmount : 0);

  return `
    <!-- 1. OFFICIAL FLYERS & POSTERS SHOWCASE (RIGHT AT THE VERY TOP) -->
    ${
      flyers.length > 0 || superEdit
        ? `
      <section class="panel-card flyers-top-showcase">
        <div class="panel-head">
          <div>
            <span class="pill-badge">Official i-tutor Flyers</span>
            <h2 class="panel-title" style="margin-top:0.2rem;">Official Flyers & Announcements (${flyers.length})</h2>
            <p class="row-sub">Tap any flyer to open & zoom full-screen inside the built-in viewer.</p>
          </div>
          ${
            superEdit
              ? `<button type="button" class="gold-cta-btn" data-toggle-flyer-form="1">
                  ${ICONS.photo} <span>${ui.showFlyerForm || editingFlyer ? 'Close Flyer Form' : '+ Add Flyer'}</span>
                </button>`
              : user.role === 'visitor'
                ? `<div class="action-cluster">
                    <button type="button" class="gold-cta-btn" data-visitor-join="1">${ICONS.plus} <span>Apply to Join</span></button>
                    <button type="button" class="outline-btn" data-visitor-signin="1">${ICONS.user} <span>Sign In</span></button>
                  </div>`
                : ''
          }
        </div>

        ${
          superEdit && (ui.showFlyerForm || editingFlyer)
            ? `
          <form class="worksheet-box form-stack" id="upsert-flyer-form" style="border-left-width:4px;">
            <div class="panel-head">
              <h3 class="panel-title">${editingFlyer ? `Edit Flyer · ${esc(editingFlyer.title)}` : 'Upload & Publish New Flyer'}</h3>
              <button type="button" class="outline-btn" id="cancel-flyer-edit">Cancel</button>
            </div>
            <input type="hidden" name="id" value="${esc(editingFlyer?.id || '')}" />
            <div class="form-grid-2">
              <input class="field-input" name="title" value="${esc(editingFlyer?.title || '')}" placeholder="Flyer Title (e.g. 2026 Tuition & Registration Flyer)" required />
              <input class="field-input" name="badge" value="${esc(editingFlyer?.badge || 'Official Flyer')}" placeholder="Badge (e.g. Official Flyer / Exam Promo)" required />
            </div>
            <input class="field-input" name="subtitle" value="${esc(editingFlyer?.subtitle || '')}" placeholder="Short caption (e.g. Breakthrough Std 4–6 · JCE · BGCSE · Reg P100)" />

            <div class="media-upload-zone">
              <div class="media-upload-head">
                <div>
                  <strong style="font-size:0.86rem;">Select Flyer Image or PDF Poster</strong>
                  <p class="row-sub">Upload JPG, PNG, WebP, or PDF — learners & parents can tap to zoom in full-screen.</p>
                </div>
                <label class="gold-cta-btn upload-picker-label">
                  ${ICONS.paperclip}
                  <span>${ui.uploadingTarget === 'flyer' ? 'Uploading...' : activeFlyerAttachment ? 'Replace File' : 'Choose Flyer'}</span>
                  <input
                    type="file"
                    id="flyer-media-input"
                    accept="image/*,application/pdf,.pdf"
                    hidden
                  />
                </label>
              </div>
              ${activeFlyerAttachment ? renderAttachmentGalleryHTML([activeFlyerAttachment]) : ''}
            </div>

            <button class="dark-cta-btn" type="submit">${ICONS.check} ${editingFlyer ? 'Update Flyer' : 'Publish Flyer Live'}</button>
          </form>
        `
            : ''
        }

        ${
          flyers.length > 0
            ? `
          <div class="flyers-showcase-grid ${flyers.length === 1 ? 'is-single' : ''}">
            ${flyers
              .map((fl) => {
                const att = fl.attachment || {};
                const payloadJson = esc(JSON.stringify(att));
                const isImg = (att.kind || 'image') === 'image' && (att.thumbUrl || att.url);
                return `
                  <article class="flyer-poster-card">
                    <button
                      type="button"
                      class="flyer-poster-preview"
                      data-open-media="${payloadJson}"
                      title="Tap to open ${esc(fl.title)} in full-screen viewer"
                    >
                      ${
                        isImg
                          ? `<img src="${esc(att.url || att.thumbUrl)}" alt="${esc(fl.title)}" class="flyer-poster-img" loading="lazy" />`
                          : `<div class="flyer-pdf-placeholder">${ICONS.pdf}<span>Tap to Open PDF Flyer</span></div>`
                      }
                      <span class="flyer-zoom-hint">${ICONS.zoomIn} Tap to Zoom Full-Screen</span>
                    </button>
                    <div class="flyer-poster-foot">
                      <div style="min-width:0;flex:1;">
                        <span class="pill-badge">${esc(fl.badge || 'Official Flyer')}</span>
                        <h3 class="panel-title" style="margin-top:0.3rem;">${esc(fl.title)}</h3>
                        ${fl.subtitle ? `<p class="row-sub">${esc(fl.subtitle)}</p>` : ''}
                      </div>
                      ${
                        superEdit
                          ? renderMoreMenu(`
                              <button type="button" class="more-menu-item" data-edit-flyer="${esc(fl.id)}">${ICONS.edit} Edit Flyer</button>
                              <button type="button" class="more-menu-item is-danger" data-del-flyer="${esc(fl.id)}">${ICONS.trash} Delete Flyer</button>
                            `)
                          : ''
                      }
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        `
            : `<p class="row-sub">No flyers published yet — tap "+ Add Flyer" above to upload a poster or PDF flyer.</p>`
        }
      </section>
    `
        : ''
    }

    <!-- 2. HERO HEADER WITH OFFICIAL P100 REGISTRATION SEAL -->
    <section class="tuition-hero-card">
      <div class="tuition-hero-main">
        <span class="pill-badge">Francistown, Botswana · Official Tuition Prices</span>
        <h1>${esc(info.headline || 'Students Improve Through Tutoring.')}</h1>
        <p>${esc(info.intro || 'Better understanding. Better results. Brighter future.')}</p>
        <div class="free-lessons-strip">
          <strong>★ ${esc(promoBanner)}</strong>
        </div>
        ${
          user.role === 'visitor'
            ? `
          <div class="action-cluster" style="margin-top:0.35rem;">
            <button class="gold-cta-btn" id="visitor-apply-tuition">${ICONS.plus} <span>Apply to Join</span></button>
            <button class="outline-btn" id="visitor-signin-tuition" style="background:rgba(255,255,255,0.08);color:#FAF6F0;border-color:rgba(255,255,255,0.22);">${ICONS.user} <span>Sign In</span></button>
          </div>
        `
            : ''
        }
      </div>

      <div class="reg-fee-seal" aria-label="Registration Fee ${esc(regFeeLabel)}">
        <span class="reg-fee-kicker">FEE:</span>
        <strong class="reg-fee-amount">${esc(regFeeLabel)}</strong>
        <span class="reg-fee-sub">REGISTRATION</span>
        <span class="reg-fee-stars" aria-hidden="true">★ ★ ★</span>
      </div>
    </section>

    <!-- DEDICATED ADMIN STUDIO: ADD FLYERS & PRICES AT WILL -->
    ${
      superEdit
        ? `
      <section class="panel-card admin-studio-bar">
        <div class="admin-studio-copy">
          <span class="pill-badge">Admin Studio</span>
          <h2 class="panel-title">Manage Flyers & Prices At Will</h2>
          <p class="row-sub">Upload promotional flyers/posters, add or edit tuition packages & subject rates, or update the registration fee anytime.</p>
        </div>
        <div class="admin-studio-actions">
          <button type="button" class="dark-cta-btn" id="toggle-new-plan-btn">
            ${ICONS.plus} <span>${ui.showNewPlanForm || editingPlan ? 'Close Price Form' : '+ Add Price'}</span>
          </button>
          ${renderSecondaryActions(`
            <button type="button" class="more-menu-item" id="toggle-flyer-form-btn" data-toggle-flyer-form="1">${ICONS.photo} ${ui.showFlyerForm || editingFlyer ? 'Close Flyer Form' : 'Add Flyer'}</button>
            <button type="button" class="more-menu-item" id="toggle-tuition-editor">${ICONS.edit} ${ui.showTuitionEditor ? 'Close Settings' : 'Registration Fee & Contacts'}</button>
          `, 'Flyers & settings')}
        </div>
      </section>
    `
        : ''
    }

    <!-- ADMIN PRICE PACKAGE CREATOR / EDITOR -->
    ${
      superEdit && (ui.showNewPlanForm || editingPlan)
        ? `
      <form class="panel-card form-stack" id="upsert-plan-form">
        <div class="panel-head">
          <h2 class="panel-title">${editingPlan ? `Edit Price Package · ${esc(editingPlan.name)}` : 'Add New Price Package / Subject Rate'}</h2>
          <button type="button" class="outline-btn" id="cancel-plan-edit">Cancel</button>
        </div>
        <input type="hidden" name="id" value="${esc(editingPlan?.id || '')}" />
        <div class="form-grid-2">
          <input class="field-input" name="name" value="${esc(editingPlan?.name || '')}" placeholder="Level / Package Name (e.g. BGCSE Form 4 Best 6)" required />
          <input class="field-input" name="price" value="${esc(editingPlan?.price || '')}" placeholder="Displayed Price in Pula (e.g. P750.00 / month)" required />
        </div>
        <div class="form-grid-2">
          <input class="field-input" type="number" name="numericRate" value="${esc(editingPlan?.numericRate || 500)}" placeholder="Numeric Pula Amount (e.g. 500)" required />
          <input class="field-input" name="badge" value="${esc(editingPlan?.badge || 'Official Rate')}" placeholder="Badge (e.g. Standard 4 – 6 / JCE / Most Popular)" required />
        </div>
        <textarea class="field-input" name="featuresRaw" rows="4" placeholder="Subject prices & package details (one line per bullet)..." required>${esc(
          (editingPlan?.features || []).join('\n')
        )}</textarea>
        <button class="dark-cta-btn" type="submit">${ICONS.check} Save Price Package</button>
      </form>
    `
        : ''
    }

    <!-- ADMIN REGISTRATION FEE, PROMO BANNER & CONTACTS EDITOR -->
    ${
      superEdit && ui.showTuitionEditor
        ? `
      <form class="panel-card form-stack" id="update-tuition-form">
        <div class="panel-head">
          <h2 class="panel-title">Edit Registration Fee, Banner & Francistown Contacts</h2>
          <button type="button" class="outline-btn" id="cancel-tuition-editor">Cancel</button>
        </div>
        <div class="form-grid-2">
          <input class="field-input" name="headline" value="${esc(info.headline || '')}" placeholder="Main Headline" required />
          <input class="field-input" name="registration_fee" value="${esc(regFeeLabel)}" placeholder="Registration Fee (e.g. P100)" required />
        </div>
        <input class="field-input" name="promo_banner" value="${esc(promoBanner)}" placeholder="Highlight Banner (e.g. WE OFFER FREE EXTRA LESSONS!)" required />
        <textarea class="field-input" name="intro" rows="2" placeholder="Intro description..." required>${esc(info.intro || '')}</textarea>
        <div class="form-grid-2">
          <input class="field-input" name="phone" value="${esc(contacts.phone)}" placeholder="Phone (e.g. 74 465 610 · 71 749 829)" required />
          <input class="field-input" name="whatsapp" value="${esc(contacts.whatsapp)}" placeholder="WhatsApp (e.g. +267 74 465 610 · +267 71 749 829)" required />
        </div>
        <div class="form-grid-2">
          <input class="field-input" name="email" value="${esc(contacts.email)}" placeholder="Email (e.g. i-tutor@gmail.com)" required />
          <input class="field-input" name="hours" value="${esc(contacts.hours)}" placeholder="Operating Hours" required />
        </div>
        <input class="field-input" name="address" value="${esc(contacts.address)}" placeholder="Location (e.g. Francistown, Minestone Plot No. 1589, Botswana)" required />
        <button class="dark-cta-btn" type="submit">${ICONS.check} Save Settings</button>
      </form>
    `
        : ''
    }

    <!-- 3. REAL BOTSWANA PULA TUITION PACKAGES & SUBJECT PRICES (DIRECTLY BELOW FLYERS) -->
    <div class="pricing-cards-grid">
      ${plans
        .map(
          (plan) => `
        <article class="tuition-plan-card ${plan.badge === 'Most Popular' ? 'popular' : ''}">
          <div style="display:flex;flex-direction:column;gap:0.4rem;">
            <div class="panel-head">
              <span class="pill-badge">${esc(plan.badge)}</span>
              ${
                superEdit
                  ? renderMoreMenu(`
                      <button type="button" class="more-menu-item" data-edit-plan="${esc(plan.id)}">${ICONS.edit} Edit Price</button>
                      ${
                        plans.length > 1
                          ? `<button type="button" class="more-menu-item is-danger" data-del-plan="${esc(plan.id)}">${ICONS.trash} Remove Price</button>`
                          : ''
                      }
                    `)
                  : ''
              }
            </div>
            <h2 class="panel-title">${esc(plan.name)}</h2>
            <div class="plan-price-big">${esc(plan.price)}</div>
            <ul class="plan-bullets">
              ${(plan.features || []).map((f) => `<li>${esc(f)}</li>`).join('')}
            </ul>
          </div>
          <a href="#enquiry-form-card" class="outline-btn" style="text-decoration:none;">Enquire · Reg ${esc(regFeeLabel)}</a>
        </article>
      `
        )
        .join('')}
    </div>

    <!-- BOTSWANA PULA FEE ESTIMATOR & FRANCISTOWN CONTACTS -->
    <div class="two-col-grid">
      <section class="panel-card">
        <div class="panel-head">
          <h2 class="panel-title">Botswana Pula Fee Calculator & Contacts</h2>
          <span class="pill-badge">Reg: ${esc(regFeeLabel)}</span>
        </div>

        <label class="row-sub" style="font-weight:750;">Select Level or Subject Package:</label>
        <select class="field-input" id="calc-rate-select">
          ${BOTSWANA_CALC_OPTIONS.map(
            (opt, idx) =>
              `<option value="${opt.rate}" data-opt-idx="${idx}" ${
                ui.feeCalcOptionIdx === idx ? 'selected' : ''
              }>${esc(opt.label)}</option>`
          ).join('')}
        </select>

        <label class="checklist-row" style="cursor:pointer;">
          <input
            type="checkbox"
            id="calc-include-reg"
            ${ui.feeCalcIncludeReg ? 'checked' : ''}
            style="accent-color:var(--gold-deep);width:16px;height:16px;"
          />
          <span>Include once-off Registration Fee (<strong>+${esc(regFeeLabel)}</strong>)</span>
        </label>

        <div class="worksheet-box" style="display:flex;flex-direction:column;gap:0.28rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
            <span>${ui.feeCalcIncludeReg ? `First Month (with ${esc(regFeeLabel)} Registration):` : 'Monthly Tuition:'}</span>
            <strong style="font-size:1.25rem;">P${firstMonthTotal.toLocaleString()}</strong>
          </div>
          <span class="row-sub">Ongoing monthly tuition: <strong>P${ui.feeCalcMonthly.toLocaleString()} / month</strong> · Free extra lessons included!</span>
        </div>

        <div style="border-top:1px solid var(--border-warm);padding-top:0.8rem;display:flex;flex-direction:column;gap:0.36rem;font-size:0.84rem;">
          <div>📍 <strong>${esc(contacts.address || 'Francistown, Minestone Plot No. 1589, Botswana')}</strong></div>
          <div>📞 Contact Us: <strong>${esc(contacts.phone || '74 465 610 · 71 749 829')}</strong></div>
          <div>✉️ Email: <strong>${esc(contacts.email || 'i-tutor@gmail.com')}</strong></div>
        </div>

        ${
          contactNumbers.length
            ? `
          <div class="contact-action-section" aria-label="Call or WhatsApp i-tutor">
            <strong class="contact-action-heading">Call or WhatsApp us</strong>
            <div class="contact-number-grid">
              ${contactNumbers
                .map(
                  (number) => `
                <div class="contact-number-card">
                  <strong>${esc(number.display)}</strong>
                  <div class="contact-number-actions">
                    <a class="contact-mini-action" href="tel:${number.e164}" aria-label="Call ${esc(number.display)}">📞 Call</a>
                    <a class="contact-mini-action is-whatsapp" href="https://wa.me/${number.whatsapp}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp ${esc(number.display)}">${WHATSAPP_ICON}<span>WhatsApp</span></a>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        `
            : ''
        }
      </section>

      <section class="panel-card" id="enquiry-form-card">
        <h2 class="panel-title">Register / Send Tuition Enquiry</h2>
        <p class="row-sub">Select your level (Breakthrough Std 4–6, JCE, or BGCSE / IGCSE) — Admissions responds promptly.</p>
        <form class="form-stack" id="public-enquiry-form">
          <input class="field-input" name="full_name" placeholder="Student or Parent Full Name" required />
          <input class="field-input" name="contact_detail" placeholder="Phone / WhatsApp (e.g. 74 465 610 · 71 749 829) or Email" required />
          <div class="form-grid-2">
            <input class="field-input" name="student_grade" placeholder="Level (e.g. Std 5 / JCE / Form 4)" required />
            <select class="field-input" name="selected_plan">
              ${plans.map((p) => `<option value="${esc(p.name)}">${esc(p.name)} (${esc(p.price)})</option>`).join('')}
            </select>
          </div>
          <textarea class="field-input" name="message" rows="3" placeholder="Subjects needed (e.g. Mathematics, Double Science, Setswana, English)..." required></textarea>
          <button class="dark-cta-btn" type="submit">${ICONS.send} Send Enquiry</button>
        </form>
      </section>
    </div>
  `;
}

/* ==========================================================================
   12. CLEAN SHELL RENDERER & EVENT WIRING (ZERO TOPBAR / STRIP BUTTON CLUTTER)
   ========================================================================== */

function tabbarStructureKey(nav) {
  return [...nav.querySelectorAll('.mob-tab-btn')].map((btn) => btn.dataset.nav || '').join('|');
}

function callClockText(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function renderAudioCallOverlayHTML() {
  const call = getCallState();
  if (!call || !getActiveUser()) return '';
  const statusByPhase = {
    calling: 'Calling…',
    incoming: 'Incoming audio call',
    connecting: 'Connecting…',
    active: 'Connected',
    ended: 'Call ended',
    declined: 'Call declined',
    missed: 'No answer',
    cancelled: 'Call cancelled',
    failed: 'Connection failed',
  };
  const status = statusByPhase[call.phase] || 'Call';
  const timer =
    call.phase === 'active' && call.connectedAt
      ? `<span class="call-timer" data-call-timer>${callClockText(Date.now() - call.connectedAt)}</span>`
      : '';
  const roundBtn = (action, faceClass, icon, label, extra = '') => `
    <button type="button" class="call-round-btn ${faceClass}${extra}" data-call-action="${action}" aria-label="${esc(label)}">
      <span class="call-round-face">${icon}</span>
      <span class="call-round-label">${esc(label)}</span>
    </button>`;
  let controls = '';
  if (call.phase === 'incoming') {
    controls =
      roundBtn('decline', 'is-decline', ICONS.phone, 'Decline') +
      roundBtn('answer', 'is-answer', ICONS.phone, 'Answer');
  } else if (call.phase === 'calling') {
    controls = roundBtn('cancel', 'is-decline', ICONS.phone, 'Cancel');
  } else if (call.phase === 'connecting' || call.phase === 'active') {
    controls =
      roundBtn('mute', 'is-ghost', ICONS.mic, call.muted ? 'Unmute' : 'Mute', call.muted ? ' is-active' : '') +
      roundBtn('hangup', 'is-decline', ICONS.phone, 'Hang up');
  } else if (call.phase === 'failed') {
    controls = roundBtn('dismiss', 'is-ghost', ICONS.close, 'Dismiss');
  }
  const ringing = call.phase === 'incoming' ? ' is-ringing' : '';
  return `
    <div class="call-overlay${ringing}" role="dialog" aria-modal="true" aria-label="Audio call">
      <div class="call-stage">
        <div class="call-top">
          <div class="call-peer-name">${esc(call.peerName || 'i-tutor')}</div>
          <div class="call-statusline" data-call-status>${esc(status)}${timer ? ' · ' : ''}${timer}</div>
        </div>
        <div class="call-center">
          <span class="call-avatar" aria-hidden="true">${esc(initials(call.peerName || 'i-t'))}</span>
        </div>
        <div class="call-controls">${controls}</div>
      </div>
    </div>`;
}

function renderApp(opts = {}) {
  closeActiveInAppPopover();
  syncDrawerScrollLock();
  const messageAlert = document.getElementById('message-alert');
  if (messageAlert && messageAlert.dataset.account !== getActiveUser()?.id) messageAlert.remove();
  applyTheme();
  const rootEl = document.getElementById('app');
  if (!rootEl) return;

  const prevScrollY = opts.preserveScroll !== false ? window.scrollY : 0;
  const oldChat = document.getElementById('chat-messages-scroll');
  const oldRoomId = document.getElementById('send-msg-form')?.dataset.roomId;
  const oldChatAccount = oldChat?.dataset.chatAccount;
  const oldMessageIds = captureChatMessageIds(oldChat);
  const oldChatTop = oldChat?.scrollTop || 0;
  const oldChatNearBottom = !oldChat || oldChat.scrollHeight - oldChat.scrollTop - oldChat.clientHeight < 60;

  const user = getActiveUser();
  if (!user) {
    const animateCard = lastAnimatedKey !== 'auth';
    lastAnimatedKey = 'auth';
    renderAuthPortal(rootEl, { animateCard });
    return;
  }

  const offline = isOfflineActive();
  const outboxCount = loadOutbox().length;
  const avgConf = getOverallConfidence(personalState);
  const visibleRooms = getVisibleRooms(user);
  const activeNowRoomId = ui.view === 'messages' ? (getActiveRoom(user)?.id || null) : null;
  if (activeNowRoomId !== ui._trackedActiveRoomId) {
    if (ui._trackedActiveRoomId) markRoomRead(ui._trackedActiveRoomId);
    ui._trackedActiveRoomId = activeNowRoomId;
  }
  ensureRoomBaselines(visibleRooms, user);
  const unreadCount = getUnreadMessagesTotal(user, visibleRooms, activeNowRoomId);
  const pendingAdmissions = getPendingAdmissionsCount();
  const superEdit = canEditEverything(user);
  const isParent = user.role === 'parent';
  const parentChild = isParent ? getParentLinkedChild(user) : null;
  const parentAtt = isParent ? getVisibleAttendance(user) : [];
  const parentPresentPct = parentAtt.length
    ? Math.round((parentAtt.filter((a) => a.status === 'present').length / parentAtt.length) * 100)
    : 100;

  if (isParent && (ui.view === 'toolkit' || ui.view === 'subjects' || ui.view === 'admissions')) {
    ui.view = 'overview';
  }
  const isMessagesView = ui.view === 'messages';
  const isChatLayout = isMessagesView && !ui.showGroupCreator && !ui.editingRoomId;
  const isMobileChatThreadOpen = isChatLayout && visibleRooms.length > 0 && ui.mobileChatThreadOpen;

  const routeKey = `${user.id}:${ui.view}:${ui.toolkitTab}:${ui.broadcastSubtab}`;
  const shouldAnimateStage = routeKey !== lastAnimatedKey;
  lastAnimatedKey = routeKey;

  const navItems = isParent
    ? [
        { id: 'overview', label: 'Parent Hub', icon: ICONS.home, badge: '' },
        { id: 'progress', label: "Child's Progress", icon: ICONS.progress, badge: '' },
        {
          id: 'broadcasts',
          label: 'Attendance & Notices',
          icon: ICONS.broadcast,
          badge: parentAtt.length ? String(parentAtt.length) : ''
        },
        {
          id: 'assignments',
          label: "Child's Homework",
          icon: ICONS.assignment,
          badge: String(getVisibleAssignments(user).length)
        },
        {
          id: 'messages',
          label: 'Teacher Chats',
          icon: ICONS.messages,
          badge: unreadCount > 0 ? String(unreadCount) : ''
        },
        { id: 'timetable', label: 'Class Timetable', icon: ICONS.timetable, badge: '' },
        { id: 'tuition', label: 'Fees & Flyers', icon: ICONS.tuition, badge: '' },
        { id: 'account', label: 'My Account', icon: ICONS.user, badge: '' }
      ]
    : [
        { id: 'tuition', label: 'Flyers & Prices', icon: ICONS.tuition, badge: '' },
        { id: 'overview', label: isStaff(user) ? 'Teacher Dashboard' : 'Overview Hub', icon: ICONS.home, badge: '' },
        ...(user.role !== 'visitor'
          ? [{ id: 'progress', label: 'Progress & Reminders', icon: ICONS.progress, badge: '' }]
          : []),
        ...(isStaff(user)
          ? [
              {
                id: 'subjects',
                label: superEdit ? 'Subjects & Students' : 'My Subjects & Notes',
                icon: ICONS.toolkit,
                badge: String(getEditableSubjectsForUser(user).length)
              }
            ]
          : []),
        ...(superEdit
          ? [
              {
                id: 'admissions',
                label: 'Admissions & Accounts',
                icon: ICONS.users,
                badge: pendingAdmissions ? `${pendingAdmissions}` : ''
              }
            ]
          : []),
        {
          id: 'assignments',
          label: 'Homework & Media',
          icon: ICONS.assignment,
          badge: String(getVisibleAssignments(user).length)
        },
        {
          id: 'messages',
          label: 'Messages & Groups',
          icon: ICONS.messages,
          badge: unreadCount > 0 ? String(unreadCount) : ''
        },
        { id: 'timetable', label: 'Schedule & Exams', icon: ICONS.timetable, badge: '' },
        { id: 'toolkit', label: 'Study Toolkit', icon: ICONS.toolkit, badge: '' },
        { id: 'broadcasts', label: 'Notices & Attendance', icon: ICONS.broadcast, badge: '' },
        {
          id: 'account',
          label: user.role === 'visitor' ? 'Join / Sign In' : 'My Account & Icon',
          icon: ICONS.user,
          badge: ''
        }
      ];

  let centerHTML = '';
  if (ui.view === 'overview') centerHTML = buildOverviewStage(user);
  else if (ui.view === 'progress') centerHTML = buildProgressStage(user);
  else if (ui.view === 'subjects') centerHTML = buildSubjectStudioStage(user);
  else if (ui.view === 'admissions') centerHTML = buildAdmissionsStage(user);
  else if (ui.view === 'timetable') centerHTML = buildTimetableStage(user);
  else if (ui.view === 'assignments') centerHTML = buildAssignmentsStage(user);
  else if (ui.view === 'toolkit') centerHTML = buildToolkitStage(user);
  else if (ui.view === 'messages') centerHTML = buildMessagesStage(user);
  else if (ui.view === 'broadcasts') centerHTML = buildBroadcastsAttendanceStage(user);
  else if (ui.view === 'tuition') centerHTML = buildTuitionContactsStage(user);
  else if (ui.view === 'account') centerHTML = buildMyAccountStage(user);

  const { primary: primaryNav, more: moreNav } = groupNavigation(navItems, user.role);
  const navButtonsMarkup = (uidSuffix) => {
    const buttonMarkup = (item) => `
      <button class="nav-item-btn ${ui.view === item.id ? 'is-active' : ''}" data-nav="${item.id}" data-nav-src="${uidSuffix}" ${ui.view === item.id ? 'aria-current="page"' : ''}>
        <span class="nav-item-left">${item.icon} <span>${esc(item.label)}</span></span>
        ${item.badge ? `<span class="nav-badge">${esc(item.badge)}</span>` : ''}
      </button>`;
    const expanded = ui.moreNavigationOpen[uidSuffix] ?? moreNav.some(item => item.id === ui.view);
    const hasPendingAdmissions = moreNav.some(item => item.id === 'admissions') && pendingAdmissions > 0;
    return `${primaryNav.map(buttonMarkup).join('')}${moreNav.length ? `
      <details class="nav-more" data-more-navigation="${uidSuffix}" ${expanded ? 'open' : ''}>
        <summary class="nav-more-summary"><span>More sections</span>${hasPendingAdmissions ? `<span class="nav-badge" aria-label="${pendingAdmissions} pending applications">${pendingAdmissions}</span>` : ''}<span class="nav-more-chevron" aria-hidden="true">⌄</span></summary>
        <div class="nav-more-items">${moreNav.map(buttonMarkup).join('')}</div>
      </details>` : ''}`;
  };

  snapshotNavHighlights();
  const prevTabbar = rootEl.querySelector('.mobile-tabbar');
  rootEl.innerHTML = `
    <div class="workspace-shell">
      <!-- ZONE 1: CLEAN DESKTOP LEFT RAIL -->
      <aside class="sidebar-rail">
        <div>
          <button class="brand-header-btn" data-nav="tuition" title="Flyers & Prices">
            <div class="sidebar-emblem-wrap">
              ${renderEmblemSVG({ animated: false, uid: 'sidebar', className: 'brand-emblem-svg' })}
            </div>
            <div>
              <div class="brand-title"><span class="gold-i">i</span>-tutor</div>
              <div class="brand-sub">Confidence in learning</div>
            </div>
          </button>

          <nav class="sidebar-nav" aria-label="Main navigation">
            ${navButtonsMarkup('rail')}
          </nav>
        </div>

        <div class="sidebar-footer">
          <div class="account-rail-card">
            <div class="account-rail-top" data-nav="account" style="cursor:pointer;" title="Edit profile & icon">
              ${renderAvatarHTML(user, { size: 38 })}
              <div style="min-width:0;flex:1;">
                <div style="font-size:0.82rem;font-weight:800;color:#F8F3EC;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                  ${esc(user.name)}
                </div>
                <div style="font-size:0.67rem;color:var(--gold);font-weight:750;text-transform:uppercase;">
                  ${esc(user.role)} · <span class="dot-indicator ${offline ? 'offline' : ''}" style="margin:0 2px;"></span>${
    offline ? 'Offline' : 'Synced'
  }
                </div>
              </div>
            </div>
            <details class="rail-options" data-app-options="rail" ${ui.appOptionsOpen.rail ? 'open' : ''}>
              <summary>Account options <span aria-hidden="true">⌄</span></summary>
              <div class="rail-options-items">
                <button class="rail-mini-btn" data-action-night="1">${isNightActive() ? '☀ Light' : '☾ Night'}</button>
                <button class="rail-mini-btn" data-action-signout="1">${user.role === 'visitor' ? 'Sign In' : 'Switch Account'}</button>
              </div>
            </details>
          </div>
        </div>
      </aside>

      <!-- ZONE 2: CALM, MINIMAL MAIN STAGE -->
      <div class="main-stage ${isMessagesView ? 'is-messages-view' : ''}${isChatLayout ? ' is-chat-layout' : ''}${isMobileChatThreadOpen ? ' is-thread-open' : ''}">
        <header class="stage-topbar">
          <div class="topbar-left-group">
            <button class="mobile-menu-trigger" id="btn-open-mobile-drawer" aria-label="Open workspace menu" aria-controls="mobile-drawer-panel" aria-expanded="${ui.mobileDrawerOpen ? 'true' : 'false'}">
              ${ICONS.menu}
            </button>

            <div class="mobile-brand-cluster" data-nav="tuition" style="cursor:pointer;">
              <div class="mobile-emblem-mini">${renderEmblemSVG({ animated: false, uid: 'mob', className: 'brand-emblem-svg' })}</div>
              <strong class="mobile-brand-word"><span style="color:var(--gold-deep);">i</span>-tutor</strong>
            </div>
          </div>

          <div class="search-box-wrap desktop-only-search">
            <span class="search-icon-pos">${ICONS.search}</span>
            <input
              type="search"
              class="global-search-input"
              id="global-search-input"
              placeholder="${
                isParent
                  ? "Search child's homework, schedule, notices..."
                  : 'Search homework, notes, schedule, accounts...'
              }"
              value="${esc(ui.searchQuery)}"
            />
          </div>

          <div class="topbar-actions">
            <button
              class="mobile-search-toggle ${ui.mobileSearchOpen || ui.searchQuery ? 'is-open' : ''}"
              id="btn-toggle-mobile-search"
              aria-label="Search workspace"
              title="Search"
            >
              ${ICONS.search}
            </button>

            <button class="status-pill-btn" data-action-sync="1" title="Tap to sync live with cloud">
              <span class="dot-indicator ${offline ? 'offline' : ''}"></span>
              <span>${offline ? (outboxCount ? `Offline (${outboxCount})` : 'Offline') : 'Synced'}</span>
            </button>

            ${
              user.role === 'visitor'
                ? `<button class="gold-cta-btn" data-action-signout="1" style="padding:0.38rem 0.72rem;font-size:0.75rem;" title="Sign In or Apply">Sign In</button>`
                : `<button class="topbar-avatar-btn" data-nav="account" title="${esc(
                    user.name
                  )} — Edit My Account & Profile Icon" style="padding:0;overflow:hidden;">${renderAvatarHTML(user, {
                    size: 34,
                    className: 'topbar-avatar-inner'
                  })}</button>`
            }
          </div>
        </header>

        <div class="mobile-search-drawer ${ui.mobileSearchOpen || ui.searchQuery ? 'is-open' : ''}">
          <div class="search-box-wrap">
            <span class="search-icon-pos">${ICONS.search}</span>
            <input
              type="search"
              class="global-search-input"
              id="mobile-search-input"
              placeholder="${
                isParent ? "Search child's homework, schedule..." : 'Search homework, notes, schedule...'
              }"
              value="${esc(ui.searchQuery)}"
            />
          </div>
        </div>

        <main class="stage-body ${shouldAnimateStage ? 'is-entering' : ''}">
          ${centerHTML}
        </main>
        ${isMessagesView && user.role !== 'visitor' ? renderMessagesComposeButton(user) : ''}
      </div>

      <!-- ZONE 3: CALM DESKTOP WIDGET RAIL -->
      <aside class="context-rail">
        ${
          isParent
            ? `
          <section class="widget-card">
            <div class="panel-head">
              <span class="panel-title" style="font-size:0.88rem;">My Child</span>
              <span class="pill-badge">${esc(parentChild ? parentChild.grade || 'Student' : 'Unlinked')}</span>
            </div>
            ${
              parentChild
                ? `
              <div style="display:flex;align-items:center;gap:0.6rem;margin-top:0.2rem;">
                ${renderAvatarHTML(parentChild, { size: 38 })}
                <div style="min-width:0;">
                  <div style="font-size:0.86rem;font-weight:800;">${esc(parentChild.name)}</div>
                  <div class="row-sub">${esc((parentChild.subjects || []).join(', ') || 'Subjects pending')}</div>
                </div>
              </div>
            `
                : `<button type="button" class="outline-btn" data-nav="account" style="width:100%;">Choose Child →</button>`
            }
          </section>

          <section class="widget-card">
            <div class="panel-head">
              <span class="panel-title" style="font-size:0.88rem;">Attendance</span>
              <span class="pill-badge">${parentAtt.length ? `${parentPresentPct}%` : 'On Track'}</span>
            </div>
            <p class="row-sub">${
              parentAtt[0]
                ? `Latest: ${esc(parentAtt[0].subject)} (${esc((parentAtt[0].status || 'present').toUpperCase())})`
                : 'No absences recorded.'
            }</p>
            <button type="button" class="text-link-btn" data-nav="broadcasts" style="align-self:flex-start;">View attendance log →</button>
          </section>

          <section class="widget-card">
            <div class="panel-head">
              <span class="panel-title" style="font-size:0.88rem;">Direct Support</span>
            </div>
            <div class="form-stack" style="gap:0.45rem;">
              <button type="button" class="dark-cta-btn" data-nav="messages" style="width:100%;">${ICONS.messages} Message Teachers</button>
              <button type="button" class="outline-btn" data-nav="tuition" style="width:100%;">${ICONS.tuition} Fees & Flyers</button>
            </div>
          </section>
        `
            : `
          <section class="widget-card">
            <div class="panel-head">
              <span class="panel-title" style="font-size:0.88rem;">Sunrise Confidence</span>
              <span class="pill-badge">${avgConf}%</span>
            </div>
            ${renderSunriseGaugeSVG(avgConf)}
          </section>

          <section class="widget-card">
            <div class="panel-head">
              <span class="panel-title" style="font-size:0.88rem;">Focus Timer</span>
              <button class="text-link-btn" data-timer-action="toggle">${ui.timerRunning ? 'Pause' : 'Start'}</button>
            </div>
            <div class="timer-readout-big js-timer-readout ${ui.timerRunning ? 'is-ticking' : ''}" style="font-size:1.75rem;">${formatClock(
              ui.timerSeconds
            )}</div>
          </section>

          <section class="widget-card">
            <div class="panel-head">
              <span class="panel-title" style="font-size:0.88rem;">Study Checklist</span>
            </div>
            ${(personalState.tasks || [])
              .slice(0, 4)
              .map(
                (c) => `
              <div class="checklist-row ${c.done ? 'done' : ''}" data-check-id="${esc(c.id)}">
                <span class="check-box-sq">${c.done ? '✓' : ''}</span>
                <span>${esc(c.title)}</span>
              </div>
            `
              )
              .join('')}
          </section>
        `
        }
      </aside>
    </div>

    <!-- SLIDE-OUT MENU DRAWER (ALL SECONDARY UTILITIES TUCKED NEATLY HERE) -->
    <div class="mobile-drawer-backdrop ${ui.mobileDrawerOpen ? 'is-open' : ''}" id="mobile-drawer-backdrop"></div>
    <aside class="mobile-drawer-panel ${ui.mobileDrawerOpen ? 'is-open' : ''}" id="mobile-drawer-panel" aria-label="Workspace menu">
      <div>
        <div class="drawer-head-row">
          <div style="display:flex;align-items:center;gap:0.55rem;">
            <div style="width:34px;height:34px;">${renderEmblemSVG({ animated: false, uid: 'drawer', className: 'brand-emblem-svg' })}</div>
            <div>
              <div class="brand-title" style="font-size:1.02rem;"><span class="gold-i">i</span>-tutor</div>
              <div class="brand-sub">Confidence in learning</div>
            </div>
          </div>
          <button class="drawer-close-btn" id="btn-close-mobile-drawer" aria-label="Close menu">${ICONS.close}</button>
        </div>

        <nav class="sidebar-nav" style="margin-top:0.75rem;" aria-label="Drawer navigation">
          ${navButtonsMarkup('drawer')}
        </nav>
      </div>

      <div class="sidebar-footer" style="margin-top:0.85rem;">
        <div class="offline-vault-box">
          <div class="vault-status-row">
            <span><span class="dot-indicator ${offline ? 'offline' : ''}"></span>${
    offline ? 'Offline Mode' : 'Cloud Synced'
  }</span>
            ${outboxCount ? `<span class="nav-badge">${outboxCount} Queued</span>` : ''}
          </div>
          <div class="mini-btn-row">
            <button class="rail-mini-btn" data-action-sync="1">Sync Now</button>
            ${offline ? '<button class="rail-mini-btn" data-action-toggle-offline="1">Go Online</button>' : ''}
          </div>
          <details class="rail-options" data-app-options="drawer" ${ui.appOptionsOpen.drawer ? 'open' : ''}>
            <summary>More app options <span aria-hidden="true">⌄</span></summary>
            <div class="rail-options-items">
              ${!offline ? '<button class="rail-mini-btn" data-action-toggle-offline="1">Test Offline</button>' : ''}
              <button class="rail-mini-btn" data-action-night="1">${isNightActive() ? '☀ Light' : '☾ Night'}</button>
              <button class="rail-mini-btn" data-study-backup-save>⬇ Study backup</button>
              <button class="rail-mini-btn" data-action-replay="1">↻ Replay intro</button>
              <button class="rail-mini-btn" data-action-signout="1">Switch User</button>
            </div>
          </details>
        </div>
      </div>
    </aside>

    <!-- CLEAN 4-TAB MOBILE BOTTOM BAR (NO BOTTOM-CORNER MENU BUTTON) -->
    <nav class="mobile-tabbar liquid-tabbar" aria-label="Mobile bottom navigation">
      ${
        isParent
          ? `
        <button class="mob-tab-btn${ui.view === 'overview' ? ' is-active' : ''}" data-nav="overview" ${ui.view === 'overview' ? 'aria-current="page"' : ''}>
          ${ICONS.home}<span>Hub</span>
        </button>
        <button class="mob-tab-btn${ui.view === 'progress' ? ' is-active' : ''}" data-nav="progress" ${ui.view === 'progress' ? 'aria-current="page"' : ''}>
          ${ICONS.progress}<span>Progress</span>
        </button>
        <button class="mob-tab-btn${ui.view === 'assignments' ? ' is-active' : ''}" data-nav="assignments" ${ui.view === 'assignments' ? 'aria-current="page"' : ''}>
          ${ICONS.assignment}<span>Homework</span>
        </button>
        <button class="mob-tab-btn${ui.view === 'messages' ? ' is-active' : ''}" data-nav="messages" ${ui.view === 'messages' ? 'aria-current="page"' : ''}>
          ${ICONS.messages}<span>Teachers</span>${unreadCount > 0 ? `<span class="mob-tab-badge" aria-label="${unreadCount} unread messages">${unreadCount > 99 ? '99+' : unreadCount}</span>` : ''}
        </button>
      `
          : `
        <button class="mob-tab-btn${ui.view === (user.role === 'visitor' ? 'tuition' : 'progress') ? ' is-active' : ''}" data-nav="${user.role === 'visitor' ? 'tuition' : 'progress'}" ${ui.view === (user.role === 'visitor' ? 'tuition' : 'progress') ? 'aria-current="page"' : ''}>
          ${user.role === 'visitor' ? ICONS.tuition : ICONS.progress}<span>${user.role === 'visitor' ? 'Prices' : 'Progress'}</span>
        </button>
        ${
          user.role === 'teacher'
            ? `
          <button class="mob-tab-btn${ui.view === 'subjects' ? ' is-active' : ''}" data-nav="subjects" ${ui.view === 'subjects' ? 'aria-current="page"' : ''}>
            ${ICONS.toolkit}<span>Subjects</span>
          </button>
        `
            : `
          <button class="mob-tab-btn${ui.view === 'overview' ? ' is-active' : ''}" data-nav="overview" ${ui.view === 'overview' ? 'aria-current="page"' : ''}>
            ${ICONS.home}<span>Hub</span>
          </button>
        `
        }
        <button class="mob-tab-btn${ui.view === 'assignments' ? ' is-active' : ''}" data-nav="assignments" ${ui.view === 'assignments' ? 'aria-current="page"' : ''}>
          ${ICONS.assignment}<span>Homework</span>
        </button>
        <button class="mob-tab-btn${ui.view === 'messages' ? ' is-active' : ''}" data-nav="messages" ${ui.view === 'messages' ? 'aria-current="page"' : ''}>
          ${ICONS.messages}<span>Chats</span>${unreadCount > 0 ? `<span class="mob-tab-badge" aria-label="${unreadCount} unread messages">${unreadCount > 99 ? '99+' : unreadCount}</span>` : ''}
        </button>
      `
      }
    </nav>

    ${renderAddSubjectModalHTML(user)}
    ${renderAudioCallOverlayHTML()}

    <div id="live-toast-host">
      ${ui.toast ? `<div class="toast-banner" role="status">${esc(ui.toast)}</div>` : ''}
    </div>
  `;

  bindWorkspaceEvents(user);
  applyRoomListFilter();
  const freshTabbar = rootEl.querySelector('.mobile-tabbar');
  if (prevTabbar && freshTabbar && tabbarStructureKey(prevTabbar) === tabbarStructureKey(freshTabbar)) {
    // Keep the live dock across re-renders: preserving the lens element avoids the
    // fade-in blink and spring reset that made every tab press feel choppy.
    const freshButtons = [...freshTabbar.querySelectorAll('.mob-tab-btn')];
    const prevButtons = [...prevTabbar.querySelectorAll('.mob-tab-btn')];
    freshButtons.forEach((freshBtn, index) => {
      const prevBtn = prevButtons[index];
      if (!prevBtn) return;
      prevBtn.classList.toggle('is-active', freshBtn.classList.contains('is-active'));
      if (freshBtn.hasAttribute('aria-current')) prevBtn.setAttribute('aria-current', 'page');
      else prevBtn.removeAttribute('aria-current');
      const freshBadge = freshBtn.querySelector('.mob-tab-badge');
      const prevBadge = prevBtn.querySelector('.mob-tab-badge');
      if (freshBadge && !prevBadge) prevBtn.insertAdjacentHTML('beforeend', freshBadge.outerHTML);
      else if (freshBadge && prevBadge && prevBadge.textContent !== freshBadge.textContent) {
        prevBadge.textContent = freshBadge.textContent;
        prevBadge.setAttribute('aria-label', freshBadge.getAttribute('aria-label') || prevBadge.getAttribute('aria-label') || '');
      } else if (!freshBadge && prevBadge) prevBadge.remove();
    });
    freshTabbar.replaceWith(prevTabbar);
    notifyLiquidTabbar();
  } else {
    enhanceLiquidTabbar(rootEl.querySelector('.mobile-tabbar'));
  }
  notifyLiquidHoverLens();
  positionNavHighlights();
  enhanceInAppControls(rootEl);
  configureAttendanceLiveUpdates(user);
  if (ui.qrAttendance.scannerOpen && user.role === 'student') startAttendanceCameraForView(user);

  if (ui.view === 'messages' && !ui.editingMessageId) {
    const currentChat = document.getElementById('chat-messages-scroll');
    const currentRoom = document.getElementById('send-msg-form')?.dataset.roomId;
    if (currentChat && oldRoomId === currentRoom && !oldChatNearBottom) currentChat.scrollTop = oldChatTop;
    else scrollChatToBottom();
    if (oldRoomId === currentRoom && oldChatAccount === user.id) animateNewChatMessages(currentChat, oldMessageIds);
    readReceiptController.scan();
    void readReceiptController.poll();
  }

  if (ui.view === 'messages' && !ui.showGroupCreator && !ui.editingRoomId && window.innerWidth <= 920) {
    window.scrollTo(0, 0);
  } else if (opts.preserveScroll !== false && !shouldAnimateStage && prevScrollY > 0) {
    window.scrollTo(0, prevScrollY);
  }
}

async function signOutToPortal(defaultTab = 'signin') {
  clearAttendanceTimers({ closeCamera: true });
  resetQrAttendanceState('');
  const prevUid = sessionState.currentUserId;
  if (prevUid && prevUid !== 'visitor' && loadOutbox().length) {
    if (isOfflineActive()) {
      showToast('Reconnect and sync queued changes before signing out.');
      return;
    }
    const syncResult = await syncWithServer({ simulateOffline: false });
    if (syncResult.status !== 'synced' || syncResult.pendingCount) {
      showToast('Queued changes could not sync yet. Please retry before signing out.');
      return;
    }
    if (syncResult.vault) vaultState = syncResult.vault;
  }
  try { await disableClosedAppNotifications(); }
  catch { showToast('Could not revoke device alerts. Please retry signing out.'); return; }
  if (prevUid && prevUid !== 'visitor') {
    const prevProfile = (vaultState.profiles || []).find((p) => p.id === prevUid);
    if (prevProfile) prevProfile.last_seen_at = new Date(Date.now() - 120000).toISOString();
    await reportPresenceOffline(prevUid);
    await logoutAccount();
  }
  vaultState = await clearPrivateWorkspace(vaultState);
  personalState = loadPersonal();
  sessionState.currentUserId = null;
  sessionState.simulateOffline = false;
  saveSession(sessionState);
  ui.showAuthPortal = true;
  ui.authTab = defaultTab;
  ui.authError = '';
  ui.authSuccess = '';
  ui.temporaryCredential = null;
  renderApp();
}

async function handleFileSelection(fileList, targetKey, getExistingList, setNextList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  ui.uploadingTarget = targetKey;
  renderApp({ preserveScroll: true });

  const uploaded = [];
  for (const file of files) {
    const att = await uploadAndCacheMediaFile(file, { simulateOffline: isOfflineActive() });
    uploaded.push(att);
  }

  ui.uploadingTarget = '';
  setNextList([...getExistingList(), ...uploaded]);
  renderApp({ preserveScroll: true });
  showToast(`${uploaded.length} ${uploaded.length === 1 ? 'file' : 'files'} attached & ready!`);
}

function bindChatBubbleEventsOnly() {
  const scrollHost = document.getElementById('chat-messages-scroll');
  if (!scrollHost) return;

  scrollHost.querySelectorAll('.row-more-menu').forEach((menuEl) => {
    if (menuEl.dataset.boundChatMenu === '1') return;
    menuEl.dataset.boundChatMenu = '1';
    menuEl.addEventListener('toggle', () => {
      if (menuEl.open) {
        document.querySelectorAll('.row-more-menu[open]').forEach((other) => {
          if (other !== menuEl) other.open = false;
        });
      }
    });
  });

  scrollHost.querySelectorAll('[data-open-media]').forEach((btn) => {
    if (btn.dataset.boundChatMedia === '1') return;
    btn.dataset.boundChatMedia = '1';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      try {
        const att = JSON.parse(btn.getAttribute('data-open-media') || '{}');
        openInAppMediaViewer(att);
      } catch {
        showToast('Could not open attachment.');
      }
    });
  });

  scrollHost.querySelectorAll('[data-edit-msg]').forEach((btn) => {
    if (btn.dataset.boundChatEdit === '1') return;
    btn.dataset.boundChatEdit = '1';
    btn.addEventListener('click', () => {
      ui.editingMessageId = btn.getAttribute('data-edit-msg');
      renderApp({ preserveScroll: true });
    });
  });

  scrollHost.querySelectorAll('[data-cancel-msg-edit]').forEach((btn) => {
    if (btn.dataset.boundChatCancel === '1') return;
    btn.dataset.boundChatCancel = '1';
    btn.addEventListener('click', () => {
      ui.editingMessageId = null;
      renderApp({ preserveScroll: true });
    });
  });

  scrollHost.querySelectorAll('.edit-msg-form').forEach((form) => {
    if (form.dataset.boundChatForm === '1') return;
    form.dataset.boundChatForm = '1';
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const id = form.getAttribute('data-msg-id');
      const prev = (vaultState.messages || []).find((m) => m.id === id);
      const fd = new FormData(form);
      ui.editingMessageId = null;
      if (prev) {
        performActionAndSync('UPSERT_MESSAGE', { ...prev, body: fd.get('body') }, 'Message updated!');
      }
    });
  });

  scrollHost.querySelectorAll('[data-del-msg]').forEach((btn) => {
    if (btn.dataset.boundChatDel === '1') return;
    btn.dataset.boundChatDel = '1';
    btn.addEventListener('click', () => {
      performActionAndSync('DELETE_MESSAGE', { id: btn.getAttribute('data-del-msg') }, 'Message deleted.');
    });
  });
}

function downloadTextFile(fileName, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let activeChatDialogCleanup = null;

function closeChatActionDialog() {
  if (activeChatDialogCleanup) activeChatDialogCleanup();
}

function openChatActionDialog({ title, subtitle = '', bodyHtml = '', footerHtml = '' }) {
  closeChatActionDialog();
  const activeElement = document.activeElement;
  const previousFocus = activeElement?.closest?.('.chat-room-more-menu')
    ?.querySelector('.row-more-trigger') || activeElement;
  const previousOverflow = document.body.style.overflow;
  const overlay = document.createElement('div');
  overlay.className = 'chat-action-backdrop';
  overlay.innerHTML = `
    <section class="chat-action-card" role="dialog" aria-modal="true" aria-labelledby="chat-action-dialog-title">
      <header class="chat-action-header">
        <div class="chat-action-heading">
          <h2 id="chat-action-dialog-title">${esc(title)}</h2>
          ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
        </div>
        <button type="button" class="chat-action-close" data-chat-dialog-close aria-label="Close dialog">${ICONS.close}</button>
      </header>
      <div class="chat-action-body">${bodyHtml}</div>
      ${footerHtml ? `<footer class="chat-action-footer">${footerHtml}</footer>` : ''}
    </section>
  `;
  document.body.appendChild(overlay);
  document.body.style.overflow = 'hidden';

  let open = true;
  const getFocusableElements = () => [...overlay.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )].filter((element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true');
  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = getFocusableElements();
    if (!focusable.length) {
      event.preventDefault();
      overlay.querySelector('.chat-action-card')?.focus?.();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !overlay.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !overlay.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  };
  const close = () => {
    if (!open) return;
    open = false;
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
    document.body.style.overflow = previousOverflow;
    if (activeChatDialogCleanup === close) activeChatDialogCleanup = null;
    if (previousFocus?.isConnected) previousFocus.focus?.({ preventScroll: true });
  };
  activeChatDialogCleanup = close;
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  overlay.querySelectorAll('[data-chat-dialog-close]').forEach((button) => {
    button.addEventListener('click', close);
  });
  window.addEventListener('keydown', onKeyDown);
  requestAnimationFrame(() => {
    const initialFocus = overlay.querySelector('[autofocus]') || overlay.querySelector('.chat-action-close');
    initialFocus?.focus?.({ preventScroll: true });
  });
  return { overlay, close };
}

function getChatInfoMembers(room) {
  const profiles = vaultState.profiles || [];
  if (room?.room_type !== 'group') {
    const participantIds = new Set((room?.participant_ids || []).map(String));
    return profiles.filter((profile) => participantIds.has(String(profile.id)) && profile.status === 'active');
  }
  const participantIds = new Set((room.participant_ids || []).map(String));
  return profiles.filter((profile) =>
    profile.status === 'active' &&
    profile.role !== 'visitor' &&
    !isRoomLeftForUser(room, profile.id) &&
    (participantIds.has(String(profile.id)) ||
      (room.subject && ['student', 'teacher'].includes(profile.role) && matchesUserSubject(profile, room.subject)))
  );
}

function openChatInfoDialog(room) {
  const isGroup = room?.room_type === 'group';
  const members = getChatInfoMembers(room);
  const owner = (vaultState.profiles || []).find((profile) => profile.id === room?.created_by_id);
  const memberRows = members.length
    ? members.slice(0, 80).map((member) => `
        <li class="chat-info-member">
          <span class="chat-info-member-avatar">${esc(initials(member.name || 'IT'))}</span>
          <span><strong>${esc(member.name || 'Member')}</strong><small>${esc(formatRoleLabel(member.role))}</small></span>
        </li>
      `).join('')
    : '<li class="chat-info-empty">Member details are not available on this device.</li>';
  const moreMembers = members.length > 80 ? `<li class="chat-info-empty">And ${members.length - 80} more members</li>` : '';
  const bodyHtml = `
    <div class="chat-info-summary">
      <div class="chat-info-field"><span>${isGroup ? 'Subject' : 'Conversation'}</span><strong>${esc(room?.subject || room?.members_label || (isGroup ? 'Study group' : 'Direct chat'))}</strong></div>
      ${room?.members_label ? `<div class="chat-info-field"><span>About</span><strong>${esc(room.members_label)}</strong></div>` : ''}
      <div class="chat-info-field"><span>Created by</span><strong>${esc(room?.created_by_name || owner?.name || 'i-tutor')}</strong></div>
      <div class="chat-info-field"><span>Members</span><strong>${members.length}</strong></div>
    </div>
    <h3 class="chat-dialog-section-title">${isGroup ? 'Group members' : 'People in this chat'}</h3>
    <ul class="chat-info-member-list">${memberRows}${moreMembers}</ul>
  `;
  openChatActionDialog({
    title: isGroup ? 'Group info' : 'Chat info',
    subtitle: room?.name || 'Conversation details',
    bodyHtml
  });
}

function openChatMediaDialog(room, messages) {
  const media = messages.flatMap((message) =>
    (Array.isArray(message.attachments) ? message.attachments : []).map((attachment) => ({ message, attachment }))
  );
  const title = room?.room_type === 'group' ? 'Group media' : 'Chat media';
  if (!media.length) {
    openChatActionDialog({
      title,
      subtitle: 'Shared photos, videos and files',
      bodyHtml: '<div class="chat-dialog-empty">No media or files have been shared in this chat yet.</div>'
    });
    return;
  }
  const rows = media.map(({ message, attachment }, index) => {
    const name = attachment?.name || (attachment?.kind === 'image' ? 'Photo' : 'Attachment');
    const sender = message.sender_name || 'Member';
    const time = formatChatTime(message.created_at);
    const kind = String(attachment?.kind || attachment?.mime || 'File').split('/').pop().toUpperCase();
    return `
      <button type="button" class="chat-media-row" data-chat-media-index="${index}" aria-label="Open ${esc(name)}">
        <span class="chat-media-icon">${ICONS.paperclip}</span>
        <span class="chat-media-copy"><strong>${esc(name)}</strong><small>${esc(sender)}${time ? ` · ${esc(time)}` : ''}</small></span>
        <span class="chat-media-kind">${esc(kind)}</span>
      </button>
    `;
  }).join('');
  const dialog = openChatActionDialog({
    title,
    subtitle: `${media.length} ${media.length === 1 ? 'item' : 'items'} shared`,
    bodyHtml: `<div class="chat-media-list">${rows}</div>`
  });
  dialog.overlay.querySelectorAll('[data-chat-media-index]').forEach((button) => {
    button.addEventListener('click', () => {
      const item = media[Number(button.dataset.chatMediaIndex)];
      if (!item) return;
      dialog.close();
      void openInAppMediaViewer(item.attachment);
    });
  });
}

function openChatSearchDialog(room, messages) {
  const title = room?.room_type === 'group' ? 'Search group' : 'Search chat';
  const dialog = openChatActionDialog({
    title,
    subtitle: room?.name || 'Search messages and attachment names',
    bodyHtml: `
      <label class="chat-search-dialog-label" for="chat-search-dialog-input">Search messages
        <input id="chat-search-dialog-input" class="field-input" type="search" placeholder="Search this chat…" autocomplete="off" autofocus />
      </label>
      <p class="chat-search-result-count" id="chat-search-result-count" aria-live="polite">Enter a word or phrase to search.</p>
      <div class="chat-search-results" id="chat-search-results"></div>
    `
  });
  const input = dialog.overlay.querySelector('#chat-search-dialog-input');
  const count = dialog.overlay.querySelector('#chat-search-result-count');
  const results = dialog.overlay.querySelector('#chat-search-results');
  const renderResults = () => {
    const query = String(input?.value || '').trim().toLocaleLowerCase();
    if (!query) {
      if (count) count.textContent = 'Enter a word or phrase to search.';
      if (results) results.innerHTML = '';
      return;
    }
    const matches = messages.filter((message) => {
      const attachments = (Array.isArray(message.attachments) ? message.attachments : []).map((item) => item?.name || '').join(' ');
      return `${message.body || ''} ${message.sender_name || ''} ${attachments}`.toLocaleLowerCase().includes(query);
    }).reverse();
    if (count) count.textContent = matches.length
      ? `${matches.length} ${matches.length === 1 ? 'result' : 'results'}${matches.length > 50 ? ' · showing newest 50' : ''}`
      : 'No matching messages.';
    if (!results) return;
    results.innerHTML = matches.slice(0, 50).map((message) => {
      const attachments = (Array.isArray(message.attachments) ? message.attachments : []).map((item) => item?.name || 'Attachment');
      const excerpt = String(message.body || attachments.map((name) => `📎 ${name}`).join(', ') || 'Attachment')
        .replace(/\s+/g, ' ').trim();
      const summary = Array.from(excerpt).slice(0, 140).join('');
      const time = formatChatTime(message.created_at);
      return `<button type="button" class="chat-search-result" data-chat-search-result="${esc(message.id)}">
        <span class="chat-search-result-heading"><strong>${esc(message.sender_name || 'Member')}</strong><small>${esc(time || '')}</small></span>
        <span>${esc(summary)}${summary.length < excerpt.length ? '…' : ''}</span>
      </button>`;
    }).join('');
  };
  input?.addEventListener('input', renderResults);
  results?.addEventListener('click', (event) => {
    const result = event.target?.closest?.('[data-chat-search-result]');
    if (!result) return;
    const messageId = result.dataset.chatSearchResult;
    dialog.close();
    const scroll = document.getElementById('chat-messages-scroll');
    const target = [...(scroll?.querySelectorAll('.msg-bubble[data-message-id]') || [])]
      .find((bubble) => bubble.dataset.messageId === messageId);
    if (target) {
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target.classList.add('is-search-highlight');
      setTimeout(() => target.classList.remove('is-search-highlight'), 2200);
    }
  });
}

function openChatThemeDialog(room, user) {
  const current = getChatRoomPrefs(user.id, room.id).theme;
  const dialog = openChatActionDialog({
    title: 'Chat theme',
    subtitle: 'Choose a colour for this conversation. Only you will see it.',
    bodyHtml: `<div class="chat-theme-options" role="group" aria-label="Chat theme">
      ${CHAT_THEMES.map((theme) => `
        <button type="button" class="chat-theme-option" data-chat-theme-choice="${theme.id}" aria-pressed="${theme.id === current}">
          <span class="chat-theme-swatch" style="--chat-theme-swatch:${theme.color}"></span>
          <span>${esc(theme.label)}</span>
          ${theme.id === current ? '<span class="chat-theme-check" aria-hidden="true">✓</span>' : ''}
        </button>
      `).join('')}
    </div>`
  });
  dialog.overlay.querySelectorAll('[data-chat-theme-choice]').forEach((button) => {
    button.addEventListener('click', () => {
      const themeId = button.dataset.chatThemeChoice;
      const theme = CHAT_THEMES.find((item) => item.id === themeId);
      if (!theme) return;
      updateChatRoomPrefs(user.id, room.id, { theme: theme.id });
      document.querySelector('.chat-stage-pane')?.setAttribute('data-chat-theme', theme.id);
      dialog.overlay.querySelectorAll('[data-chat-theme-choice]').forEach((option) => {
        const selected = option.dataset.chatThemeChoice === theme.id;
        option.setAttribute('aria-pressed', String(selected));
        option.querySelector('.chat-theme-check')?.remove();
        if (selected) option.insertAdjacentHTML('beforeend', '<span class="chat-theme-check" aria-hidden="true">✓</span>');
      });
      showToast(`${theme.label} chat theme applied.`);
    });
  });
}

function openClearChatConfirmation(room, user, messages) {
  if (!messages.length) {
    showToast('This chat is already clear.');
    return;
  }
  const dialog = openChatActionDialog({
    title: 'Clear chat?',
    subtitle: room?.name || 'Conversation',
    bodyHtml: `<div class="chat-dialog-warning">This clears ${messages.length} ${messages.length === 1 ? 'message' : 'messages'} from your view on this device. Messages and attachments are not deleted for anyone else. New messages will still appear.</div>`,
    footerHtml: '<button type="button" class="outline-btn" data-chat-dialog-close>Cancel</button><button type="button" class="chat-dialog-danger-btn" data-chat-confirm-clear>Clear chat</button>'
  });
  dialog.overlay.querySelector('[data-chat-confirm-clear]')?.addEventListener('click', () => {
    const prefs = getChatRoomPrefs(user.id, room.id);
    const clearedMessageIds = [...new Set([...prefs.clearedMessageIds, ...messages.map((message) => String(message.id))])];
    updateChatRoomPrefs(user.id, room.id, { clearedAt: new Date().toISOString(), clearedMessageIds });
    markRoomRead(room.id);
    dialog.close();
    renderApp({ preserveScroll: false });
    showToast('Chat cleared on this device.');
  });
}

function openLeaveGroupConfirmation(room, user) {
  const dialog = openChatActionDialog({
    title: 'Leave group?',
    subtitle: room?.name || 'Study group',
    bodyHtml: '<div class="chat-dialog-warning">You will stop receiving messages and the group will disappear from your conversations. The group and its history remain available to everyone else.</div>',
    footerHtml: '<button type="button" class="outline-btn" data-chat-dialog-close>Cancel</button><button type="button" class="chat-dialog-danger-btn" data-chat-confirm-leave>Leave group</button>'
  });
  dialog.overlay.querySelector('[data-chat-confirm-leave]')?.addEventListener('click', () => {
    dialog.close();
    ui.selectedRoomId = null;
    ui.mobileChatThreadOpen = false;
    void performActionAndSync('LEAVE_ROOM', { id: room.id, user_id: user.id }, 'You left the group.')
      .catch((error) => showToast(error.message || 'Could not leave this group.'));
  });
}

function openChatReportDialog(room, user, roomTitle) {
  const reasons = ['Spam or unwanted messages', 'Harassment or bullying', 'Inappropriate content', 'Something else'];
  const dialog = openChatActionDialog({
    title: 'Report chat',
    subtitle: 'Contact i-tutor support',
    bodyHtml: `
      <p class="chat-report-note">This opens your email app. Nothing is sent until you review and send the email. Chat messages and attachments are not included.</p>
      <fieldset class="chat-report-reasons"><legend>Why are you reporting this chat?</legend>
        ${reasons.map((reason, index) => `<label><input type="radio" name="chat-report-reason" value="${esc(reason)}" ${index === 0 ? 'checked' : ''} /><span>${esc(reason)}</span></label>`).join('')}
      </fieldset>
      <label class="chat-search-dialog-label" for="chat-report-details">Details (optional)
        <textarea id="chat-report-details" class="field-input" rows="4" maxlength="1200" placeholder="Tell support what happened…"></textarea>
      </label>
    `,
    footerHtml: '<button type="button" class="outline-btn" data-chat-dialog-close>Cancel</button><button type="button" class="dark-cta-btn" data-chat-report-submit>Open email app</button>'
  });
  dialog.overlay.querySelector('[data-chat-report-submit]')?.addEventListener('click', () => {
    const support = String(vaultState.tuitionInfo?.contacts?.email || 'i-tutor@gmail.com').trim();
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(support) ? support : 'i-tutor@gmail.com';
    const reason = dialog.overlay.querySelector('[name="chat-report-reason"]:checked')?.value || 'Something else';
    const details = String(dialog.overlay.querySelector('#chat-report-details')?.value || '').trim().slice(0, 1200);
    const subject = `i-tutor chat report: ${roomTitle}`;
    const body = [
      'Please review this chat report.',
      '',
      `Chat: ${roomTitle}`,
      `Chat ID: ${room.id}`,
      `Reported by: ${user.name} (${user.id})`,
      `Reason: ${reason}`,
      `Details: ${details || '(none supplied)'}`
    ].join('\n');
    const mail = document.createElement('a');
    mail.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    mail.hidden = true;
    document.body.appendChild(mail);
    mail.click();
    mail.remove();
    dialog.close();
    showToast('Your email app should open with the report ready to send.');
  });
}

function attendanceScreenIsActive(user = getActiveUser()) {
  return Boolean(user && user.role !== 'visitor' && ui.view === 'broadcasts' && ui.broadcastSubtab === 'attendance');
}

function clearAttendanceTimers({ closeCamera = false } = {}) {
  if (attendanceStatusTimer) clearInterval(attendanceStatusTimer);
  if (attendanceChallengeTimer) clearInterval(attendanceChallengeTimer);
  if (attendanceCountdownTimer) clearInterval(attendanceCountdownTimer);
  attendanceStatusTimer = null;
  attendanceChallengeTimer = null;
  attendanceCountdownTimer = null;
  if (closeCamera) stopAttendanceCamera();
}

function updateAttendanceCountdown() {
  if (document.hidden) return;
  const countdown = document.getElementById('attendance-qr-countdown');
  const progress = document.getElementById('attendance-qr-progress');
  if (!countdown) return;
  const expires = Date.parse(countdown.dataset.expires || '');
  const remaining = Math.max(0, expires - Date.now());
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  countdown.textContent = seconds ? `Changes in ${seconds}s` : 'Changing now…';
  if (progress) progress.style.width = `${Math.min(100, (remaining / 15000) * 100)}%`;
}

async function refreshAttendanceStatus({ forceRender = false } = {}) {
  const user = getActiveUser();
  if (document.hidden || !attendanceScreenIsActive(user) || attendanceRequestPending) return;
  const state = qrAttendanceState(user);
  attendanceRequestPending = true;
  state.loading = !state.status;
  try {
    const data = await attendanceApi.status();
    if (getActiveUser()?.id !== user.id) return;
    const changed = JSON.stringify(state.status?.sessions || []) !== JSON.stringify(data?.sessions || []);
    state.status = data;
    if (state.lastScan?.id) {
      const saved = flattenAttendanceCheckins(data).find((item) => item.id === state.lastScan.id);
      if (saved) state.lastScan = saved;
    }
    state.error = '';
    state.loading = false;
    const selected = (data?.sessions || []).find((session) => session.id === state.activeSessionId);
    if (state.activeSessionId && (!selected || selected.status !== 'open')) {
      state.activeSessionId = '';
      state.challenge = null;
    }
    if ((changed || forceRender) && !state.scannerOpen && attendanceScreenIsActive(user)) {
      renderApp({ preserveScroll: true });
    }
  } catch (err) {
    if (getActiveUser()?.id !== user.id) return;
    state.loading = false;
    state.error = err.message || 'Attendance is temporarily unavailable.';
    if (!state.scannerOpen && attendanceScreenIsActive(user)) renderApp({ preserveScroll: true });
  } finally {
    attendanceRequestPending = false;
  }
}

async function refreshAttendanceChallenge(sessionId, { forceRender = false } = {}) {
  const user = getActiveUser();
  if (document.hidden || !attendanceScreenIsActive(user) || !isStaff(user) || attendanceChallengePending || !sessionId) return;
  const state = qrAttendanceState(user);
  attendanceChallengePending = true;
  try {
    const result = await attendanceApi.challenge(sessionId);
    if (getActiveUser()?.id !== user.id || state.activeSessionId !== sessionId) return;
    const next = { ...result.challenge, sessionId };
    const changed = state.challenge?.id !== next.id || state.challenge?.expiresAt !== next.expiresAt;
    state.challenge = next;
    state.error = '';
    state.loading = false;
    if ((changed || forceRender) && attendanceScreenIsActive(user)) renderApp({ preserveScroll: true });
  } catch (err) {
    if (getActiveUser()?.id !== user.id) return;
    state.loading = false;
    state.error = err.message || 'Could not refresh the live QR.';
    if (attendanceScreenIsActive(user)) renderApp({ preserveScroll: true });
  } finally {
    attendanceChallengePending = false;
  }
}

function configureAttendanceLiveUpdates(user) {
  clearAttendanceTimers({ closeCamera: !attendanceScreenIsActive(user) });
  if (!attendanceScreenIsActive(user)) return;
  const state = qrAttendanceState(user);
  if (!state.status && !attendanceRequestPending) void refreshAttendanceStatus({ forceRender: true });
  attendanceStatusTimer = setInterval(() => void refreshAttendanceStatus(), 2500);
  attendanceCountdownTimer = setInterval(updateAttendanceCountdown, 250);
  updateAttendanceCountdown();

  if (isStaff(user)) {
    const sessions = state.status?.sessions || [];
    const active = sessions.find((item) => item.id === state.activeSessionId && item.status === 'open') ||
      sessions.find((item) => item.status === 'open' && item.host_id === user.id);
    if (active?.host_id === user.id) {
      state.activeSessionId = active.id;
      if (state.challenge?.sessionId !== active.id && !attendanceChallengePending) {
        state.loading = true;
        void refreshAttendanceChallenge(active.id, { forceRender: true });
      }
      attendanceChallengeTimer = setInterval(() => void refreshAttendanceChallenge(active.id), 3000);
    }
  }
}

async function submitAttendanceQr(value) {
  const user = getActiveUser();
  if (!user || user.role !== 'student') return;
  const state = qrAttendanceState(user);
  if (state.scannerBusy) return;
  state.scannerBusy = true;
  state.scanError = '';
  state.scanMessage = '';
  const cameraStatus = document.getElementById('attendance-camera-status');
  if (cameraStatus) cameraStatus.textContent = 'Saving securely to attendance…';
  try {
    const result = await attendanceApi.scan(value);
    state.lastScan = { ...result.checkin, session: result.session };
    state.scanMessage = result.message || 'Scan saved. Awaiting staff confirmation.';
    state.scannerOpen = false;
    stopAttendanceCamera();
    await refreshAttendanceStatus();
  } catch (err) {
    state.scanError = err.message || 'The QR scan could not be saved.';
    state.scannerOpen = false;
    stopAttendanceCamera();
  } finally {
    state.scannerBusy = false;
    if (attendanceScreenIsActive(user)) renderApp({ preserveScroll: true });
  }
}

function startAttendanceCameraForView(user) {
  const state = qrAttendanceState(user);
  const video = document.getElementById('attendance-camera-preview');
  if (!state.scannerOpen || !video || state.scannerBusy) return;
  void startAttendanceCamera(video, (value) => void submitAttendanceQr(value)).catch((err) => {
    if (getActiveUser()?.id !== user.id) return;
    state.scannerOpen = false;
    state.scanError = err.message || 'Camera permission was not available. Choose a QR photo instead.';
    renderApp({ preserveScroll: true });
  });
}

function installDrawerFeel() {
  const panel = document.getElementById('mobile-drawer-panel');
  if (!panel || panel.dataset.feelInstalled === '1') return;
  panel.dataset.feelInstalled = '1';

  // Pull-to-close: grab the header or panel padding and drag the drawer shut.
  let drag = null;
  panel.addEventListener('pointerdown', (event) => {
    if (!ui.mobileDrawerOpen) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.target?.closest?.(CONTAINER_SELECTOR)) return;
    if (event.target?.closest?.('button, a[href], input, select, textarea, summary')) return;
    drag = {
      id: event.pointerId,
      x0: event.clientX,
      y0: event.clientY,
      decided: false,
      startX: 0,
      lastX: event.clientX,
      lastT: performance.now(),
      v: 0,
      ticked: false,
    };
    try { drag.startX = new DOMMatrix(getComputedStyle(panel).transform).m41 || 0; } catch { drag.startX = 0; }
  });
  panel.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x0;
    const dy = event.clientY - drag.y0;
    if (!drag.decided) {
      if (Math.abs(dy) > 14 && Math.abs(dy) >= Math.abs(dx)) { drag = null; return; }
      if (Math.abs(dx) < 14) return;
      drag.decided = true;
      document.body.style.userSelect = 'none';
      try { panel.setPointerCapture(event.pointerId); } catch {}
    }
    const width = panel.offsetWidth;
    const x = drawerPullRubber(drag.startX + dx, -width, 0);
    const now = performance.now();
    const dt = (now - drag.lastT) / 1000;
    if (dt > 0.008) {
      drag.v = (event.clientX - drag.lastX) / dt;
      drag.lastX = event.clientX;
      drag.lastT = now;
    }
    const stretch = 1 + Math.min(Math.abs(drag.v) / 5000, 0.05);
    panel.style.transform = `translateX(${x.toFixed(2)}px) scaleX(${stretch.toFixed(4)})`;
    const backdrop = document.getElementById('mobile-drawer-backdrop');
    if (backdrop) backdrop.style.opacity = String(Math.max(0.3, 1 - (Math.abs(x) / width) * 0.7));
    if (!drag.ticked && x < -width * 0.35) {
      drag.ticked = true;
      drawerBuzz(9);
    }
  });
  const endPull = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    document.body.style.removeProperty('user-select');
    if (!d.decided) return;
    const width = panel.offsetWidth;
    let x = 0;
    try { x = new DOMMatrix(getComputedStyle(panel).transform).m41 || 0; } catch { x = 0; }
    const shouldClose = x < -width * 0.3 || (d.v < -700 && x < -width * 0.08);
    panel.dataset.launch = String(shouldClose ? Math.min(d.v, -150) : Math.max(d.v, 150));
    setMobileDrawerState(!shouldClose);
  };
  panel.addEventListener('pointerup', endPull);
  panel.addEventListener('pointercancel', endPull);

  // More-section height: grow/collapse the items list instead of snapping.
  // Delegated on the panel — renderApp replaces the nav markup, the panel survives.
  panel.addEventListener('click', (event) => {
    const summary = event.target?.closest?.('summary');
    if (!summary) return;
    const navMore = summary.closest('details.nav-more');
    if (!navMore || !panel.contains(navMore)) return;
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    const items = navMore.querySelector('.nav-more-items');
    if (!items) return;
    event.preventDefault();
    {
      const settleStyles = () => {
        items.style.removeProperty('height');
        items.style.removeProperty('overflow');
        items.style.removeProperty('transition');
        items.style.removeProperty('opacity');
      };
      if (!navMore.open) {
        navMore.open = true;
        const target = items.scrollHeight;
        items.style.overflow = 'hidden';
        items.style.height = '0px';
        items.style.opacity = '0';
        requestAnimationFrame(() => {
          items.style.transition = 'height 0.34s var(--ease-spring), opacity 0.3s ease';
          items.style.height = `${target}px`;
          items.style.opacity = '1';
        });
        setTimeout(settleStyles, 420);
      } else {
        // Mirror the open branch's shape (transition + target together in rAF) —
        // setting the transition one tick earlier stalls the animation.
        items.style.overflow = 'hidden';
        requestAnimationFrame(() => {
          items.style.transition = 'height 0.34s var(--ease-spring), opacity 0.26s ease';
          items.style.height = '0px';
          items.style.opacity = '0';
        });
        setTimeout(() => {
          navMore.open = false;
          settleStyles();
        }, 440);
      }
    }
  });
}

function bindWorkspaceEvents(user) {
  installDrawerFeel();
  document.querySelectorAll('[data-more-navigation]').forEach((panel) => {
    panel.addEventListener('toggle', () => {
      if (!panel.isConnected) return;
      ui.moreNavigationOpen[panel.dataset.moreNavigation] = panel.open;
      positionNavHighlights();
    });
  });
  document.querySelectorAll('[data-app-options]').forEach((panel) => {
    panel.addEventListener('toggle', () => {
      if (!panel.isConnected) return;
      ui.appOptionsOpen[panel.dataset.appOptions] = panel.open;
      // The drawer sits flush at the bottom of the screen; reveal the freshly
      // expanded options instead of leaving them below the fold.
      if (panel.open && panel.dataset.appOptions === 'drawer') {
        const scroller = panel.closest('.mobile-drawer-panel');
        scroller?.scrollTo?.({ top: scroller.scrollHeight, behavior: 'smooth' });
      }
    });
  });
  document.querySelectorAll('[data-account-panel]').forEach((panel) => {
    panel.addEventListener('toggle', () => { ui.accountPanels[panel.dataset.accountPanel] = panel.open; });
  });
  document.getElementById('check-app-update')?.addEventListener('click', () => void androidUpdateController.checkNow());
  document.getElementById('install-app-update')?.addEventListener('click', () => void androidUpdateController.installNow());
  document.getElementById('progress-student-select')?.addEventListener('change', (event) => {
    ui.progressStudentId = event.target.value;
    renderApp({ preserveScroll: true });
  });

  const getCurrentProgressSummary = () => {
    const student = getProgressStudentForUser(user);
    return student
      ? buildProgressSummary({
          student,
          assignments: vaultState.assignments || [],
          submissions: vaultState.submissions || [],
          attendance: vaultState.attendance || [],
          timetables: vaultState.timetables || []
        })
      : null;
  };

  document.getElementById('download-progress-report')?.addEventListener('click', () => {
    const summary = getCurrentProgressSummary();
    if (!summary) return;
    const safeName = summary.student.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'student';
    downloadTextFile(`i-tutor-progress-${safeName}.txt`, buildProgressReportText(summary));
    showToast('Weekly progress report downloaded.');
  });

  document.getElementById('download-homework-calendar')?.addEventListener('click', () => {
    const summary = getCurrentProgressSummary();
    if (!summary) return;
    if (!summary.pending.some((item) => item.due_date) && !summary.nextClass) {
      showToast('There are no class or homework dates to add yet.');
      return;
    }
    downloadTextFile('i-tutor-study-reminders.ics', buildHomeworkCalendar(summary), 'text/calendar;charset=utf-8');
    showToast('Class and homework reminders downloaded. Open the file to add them to your phone calendar.');
  });

  document.querySelectorAll('[data-alert-setting]').forEach((input) => {
    input.addEventListener('change', async () => {
      const settings = getAlertSettings(user.id);
      const key = input.dataset.alertSetting;
      let enabled = input.checked;
      input.disabled = true;
      try {
        if (key === 'browser') {
          if (enabled) {
            await enableClosedAppNotifications(user, { sound: settings.sound });
            settings.enabled = true;
          } else {
            await disableClosedAppNotifications();
          }
        } else if (key === 'enabled' && !enabled) {
          await disableClosedAppNotifications();
          settings.browser = false;
        } else if (key === 'sound' && getPushDevice()?.userId === user.id) {
          await enableClosedAppNotifications(user, { sound: enabled });
        }
      } catch (err) {
        enabled = key === 'browser' && input.checked ? false : settings[key];
        showToast(err.message || 'Could not update notification settings.');
      } finally {
        input.disabled = false;
      }
      // An async permission dialog must not re-bind a device after account switch.
      if (getActiveUser()?.id !== user.id) {
        await disableClosedAppNotifications().catch(() => {});
        return;
      }
      input.checked = enabled;
      settings[key] = enabled;
      if (!getPushDevice()) settings.browser = false;
      saveAlertSettings(user.id, settings);
      document.querySelectorAll('[data-alert-setting]').forEach((field) => {
        field.checked = Boolean(settings[field.dataset.alertSetting]);
      });
    });
  });
  document.getElementById('test-notification-sound')?.addEventListener('click', () => {
    unlockNotificationAudio();
    setTimeout(playNotificationSound, 100);
  });

  // Close any open ⋯ row menus when clicking outside
  document.querySelectorAll('.row-more-menu').forEach((menuEl) => {
    menuEl.addEventListener('toggle', () => {
      if (menuEl.open) {
        document.querySelectorAll('.row-more-menu[open]').forEach((other) => {
          if (other !== menuEl) other.open = false;
        });
        if (menuEl.classList.contains('chat-room-more-menu')) {
          requestAnimationFrame(() => positionChatRoomMenu(menuEl));
        }
      }
    });
  });

  // Built-In In-App Media Opener triggers (PDFs, Photos, Videos anywhere in Homework or Chats!)
  document.querySelectorAll('[data-open-media]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      try {
        const att = JSON.parse(btn.getAttribute('data-open-media') || '{}');
        openInAppMediaViewer(att);
      } catch {
        showToast('Could not open attachment.');
      }
    });
  });

  // Remove staged media attachment before sending/saving
  document.querySelectorAll('[data-remove-staged]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const prefix = btn.getAttribute('data-remove-staged');
      const idx = Number(btn.getAttribute('data-remove-idx'));
      if (prefix === 'assign') {
        ui.stagedAssignAttachments.splice(idx, 1);
      } else if (prefix === 'chat') {
        ui.stagedChatAttachments.splice(idx, 1);
      } else if (prefix === 'studio-note') {
        ui.stagedNoteAttachments.splice(idx, 1);
      } else if (prefix?.startsWith('sub:')) {
        const asgId = prefix.slice(4);
        const cur = [...(ui.stagedSubmissionAttachments[asgId] || [])];
        cur.splice(idx, 1);
        ui.stagedSubmissionAttachments[asgId] = cur;
      }
      renderApp({ preserveScroll: true });
    });
  });

  // Mobile Slide-Out Drawer controls
  const openDrawer = () => setMobileDrawerState(true);
  const closeDrawer = () => setMobileDrawerState(false);

  document.getElementById('btn-open-mobile-drawer')?.addEventListener('click', openDrawer);
  document.getElementById('btn-close-mobile-drawer')?.addEventListener('click', closeDrawer);
  document.getElementById('mobile-drawer-backdrop')?.addEventListener('click', closeDrawer);

  // Mobile Expandable Search toggle
  document.getElementById('btn-toggle-mobile-search')?.addEventListener('click', () => {
    ui.mobileSearchOpen = !ui.mobileSearchOpen;
    renderApp({ preserveScroll: true });
    if (ui.mobileSearchOpen) {
      document.getElementById('mobile-search-input')?.focus();
    }
  });

  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => {
      const nextView = el.getAttribute('data-nav');
      if (nextView === 'account' && ui.view !== 'account') {
        ui.stagedMyAvatar = null;
        ui.stagedMyAvatarAttachment = null;
      }
      ui.view = nextView;
      ui.mobileDrawerOpen = false;
      renderApp({ preserveScroll: false });
      window.scrollTo(0, 0);
    });
  });

  document.querySelectorAll('[data-open-toolkit]').forEach((el) => {
    el.addEventListener('click', () => {
      ui.view = 'toolkit';
      ui.toolkitTab = el.getAttribute('data-open-toolkit');
      ui.mobileDrawerOpen = false;
      renderApp({ preserveScroll: false });
    });
  });

  document.querySelectorAll('[data-jump-assign]').forEach((el) => {
    el.addEventListener('click', () => {
      ui.view = 'assignments';
      ui.searchQuery = '';
      ui.expandedAssignmentId = el.getAttribute('data-jump-assign');
      ui.mobileDrawerOpen = false;
      renderApp({ preserveScroll: false });
    });
  });

  // Sign out / Switch account / Visitor apply buttons
  document.querySelectorAll('[data-action-signout]').forEach((el) => {
    el.addEventListener('click', () => {
      ui.mobileDrawerOpen = false;
      signOutToPortal('signin');
    });
  });

  ['btn-signout-main', 'btn-go-signin-portal', 'visitor-signin-tuition'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', () => signOutToPortal('signin'));
  });

  ['btn-go-join-portal', 'visitor-apply-cta', 'visitor-apply-tuition', 'visitor-apply-chat'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', () => signOutToPortal('join'));
  });

  document.getElementById('quick-new-assign-btn')?.addEventListener('click', () => {
    ui.view = 'assignments';
    ui.editingAssignmentId = null;
    ui.stagedAssignAttachments = [];
    ui.showAssignCreator = true;
    renderApp({ preserveScroll: false });
  });

  // Global search
  ['global-search-input', 'mobile-search-input'].forEach((inputId) => {
    const searchInput = document.getElementById(inputId);
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        ui.searchQuery = e.target.value;
        const pos = e.target.selectionStart;
        if (ui.view === 'overview' && ui.searchQuery.trim().length > 1) {
          ui.view = 'assignments';
        }
        renderApp({ preserveScroll: true });
        const nextInput = document.getElementById(inputId);
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      });
    }
  });

  // Sync & Offline controls
  document.querySelectorAll('[data-action-sync]').forEach((syncBtn) => {
    syncBtn.addEventListener('click', async () => {
      ui.mobileDrawerOpen = false;
      if (sessionState.simulateOffline && navigator.onLine !== false) {
        sessionState.simulateOffline = false;
        saveSession(sessionState);
      }
      const setSyncState = (cls) => {
        document.querySelectorAll('[data-action-sync]').forEach((b) => {
          b.classList.remove('is-syncing', 'is-sync-ok', 'is-sync-offline', 'is-sync-err');
          if (cls) b.classList.add(cls);
        });
      };
      setSyncState('is-syncing');
      try {
        const res = await syncWithServer({ simulateOffline: sessionState.simulateOffline });
        if (res.vault) vaultState = res.vault;
        renderApp({ preserveScroll: true });
        setSyncState(res.status === 'synced' ? 'is-sync-ok' : 'is-sync-offline');
        setTimeout(() => setSyncState(null), 2400);
        showToast(res.status === 'synced' ? 'Synced with cloud database!' : 'Offline mode active — stored locally.');
      } catch (err) {
        setSyncState('is-sync-err');
        setTimeout(() => setSyncState(null), 2800);
        showToast('Sync failed — check your connection and try again.');
      }
    });
  });

  // Directory inline search
  const dirSearchInput = document.getElementById('directory-search-input');
  if (dirSearchInput) {
    dirSearchInput.addEventListener('input', (e) => {
      ui.directorySearch = e.target.value;
      const pos = e.target.selectionStart;
      renderApp({ preserveScroll: true });
      const next = document.getElementById('directory-search-input');
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    });
  }

  // Subject Picker Chips (inside Create/Edit Account & My Account)
  document.querySelectorAll('[data-toggle-subj-chip]').forEach((chipBtn) => {
    chipBtn.addEventListener('click', () => {
      const subj = chipBtn.getAttribute('data-toggle-subj-chip') || '';
      const box = chipBtn.closest('[data-subj-picker-box]');
      const inputEl = box?.querySelector('input[name="subjectsRaw"]');
      if (!subj || !inputEl) return;
      const list = String(inputEl.value || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const idx = list.findIndex((s) => s.toLowerCase() === subj.toLowerCase());
      if (idx >= 0) {
        list.splice(idx, 1);
        chipBtn.classList.remove('is-selected');
      } else {
        list.push(subj);
        chipBtn.classList.add('is-selected');
      }
      inputEl.value = list.join(', ');
    });
  });

  // Add Subject Modal controls
  document.querySelectorAll('[data-open-add-subject]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.showAddSubjectModal = true;
      renderApp({ preserveScroll: true });
      document.getElementById('new-subject-name-input')?.focus();
    });
  });

  const closeAddSubjModal = () => {
    ui.showAddSubjectModal = false;
    renderApp({ preserveScroll: true });
  };
  document.getElementById('btn-close-add-subject')?.addEventListener('click', closeAddSubjModal);
  document.getElementById('btn-cancel-add-subject')?.addEventListener('click', closeAddSubjModal);
  document.getElementById('add-subject-modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'add-subject-modal-backdrop') closeAddSubjModal();
  });

  document.querySelectorAll('[data-suggest-subj]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const s = btn.getAttribute('data-suggest-subj') || '';
      const inp = document.getElementById('new-subject-name-input');
      if (inp) {
        inp.value = s;
        inp.focus();
      }
    });
  });

  const createSubjModalForm = document.getElementById('create-subject-modal-form');
  if (createSubjModalForm) {
    createSubjModalForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(createSubjModalForm);
      const rawName = String(fd.get('subject_name') || '').trim();
      if (!rawName) return;
      const cleanName = rawName.replace(/\s+/g, ' ');
      const existingMatch = getAllKnownSubjects().find((s) => s.toLowerCase() === cleanName.toLowerCase());
      const finalSubj = existingMatch || cleanName;

      const prevCustom = Array.isArray(vaultState.tuitionInfo?.custom_subjects)
        ? vaultState.tuitionInfo.custom_subjects
        : [];
      const nextCustom = Array.from(new Set([...prevCustom, finalSubj]));

      ui.showAddSubjectModal = false;
      ui.studioSubject = finalSubj;

      await performActionAndSync('UPDATE_TUITION_INFO', { custom_subjects: nextCustom });

      // If teacher created it, add to their own subjects automatically
      if (user.role === 'teacher') {
        const nextMySubjs = Array.from(new Set([...(user.subjects || []), finalSubj]));
        await performActionAndSync('UPSERT_ACCOUNT', { ...user, subjects: nextMySubjs });
      } else {
        const pickedTeacherId = String(fd.get('teacher_id') || '').trim();
        if (pickedTeacherId) {
          const tch = (vaultState.profiles || []).find((p) => p.id === pickedTeacherId);
          if (tch) {
            const nextTchSubjs = Array.from(new Set([...(tch.subjects || []), finalSubj]));
            await performActionAndSync('UPSERT_ACCOUNT', { ...tch, subjects: nextTchSubjs });
          }
        }
      }

      showToast(`Subject "${finalSubj}" added!`);
    });
  }

  document.querySelectorAll('[data-delete-custom-subj]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetSubj = btn.getAttribute('data-delete-custom-subj') || '';
      if (!targetSubj) return;
      const prevCustom = Array.isArray(vaultState.tuitionInfo?.custom_subjects)
        ? vaultState.tuitionInfo.custom_subjects
        : [];
      const nextCustom = prevCustom.filter((s) => s !== targetSubj);
      if (ui.studioSubject === targetSubj) ui.studioSubject = '';
      await performActionAndSync(
        'UPDATE_TUITION_INFO',
        { custom_subjects: nextCustom },
        `Removed "${targetSubj}" from custom subjects.`
      );
    });
  });

  document.querySelectorAll('[data-action-toggle-offline]').forEach((el) => {
    el.addEventListener('click', async () => {
      sessionState.simulateOffline = !sessionState.simulateOffline;
      saveSession(sessionState);
      if (!sessionState.simulateOffline) {
        const res = await syncWithServer({ simulateOffline: false });
        if (res.vault) vaultState = res.vault;
        renderApp({ preserveScroll: true });
        showToast('Back Online! Queued changes & media synced.');
      } else {
        renderApp({ preserveScroll: true });
        showToast('Offline Mode ON: Uploads & edits save to device.');
      }
    });
  });

  document.querySelectorAll('[data-action-night]').forEach((nightBtn) => {
    nightBtn.addEventListener('click', () => {
      sessionState.theme = isNightActive() ? 'light' : 'night';
      saveSession(sessionState);
      renderApp({ preserveScroll: true });
    });
  });

  document.querySelectorAll('[data-action-replay]').forEach((replayBtn) => {
    replayBtn.addEventListener('click', () => {
      ui.mobileDrawerOpen = false;
      const rootEl = document.getElementById('app');
      runAnimatedSplash(rootEl, () => renderApp({ preserveScroll: false }));
    });
  });

  document.querySelectorAll('[data-study-backup-save]').forEach((button) => {
    button.addEventListener('click', async () => {
      const active = getActiveUser();
      if (!active || active.role === 'visitor' || !hasSecureSession()) { showToast('Sign in to save a study backup.'); return; }
      if (!window.confirm('This unencrypted file contains your private study notes and drafts. It does not include messages, attachments, cloud records or unsynced changes. Save it somewhere private?')) return;
      try {
        const text = makeStudyBackup(active.id, personalState);
        const result = await saveStudyBackupFile(text, isNativeApp());
        if (result.saved) showToast('Study backup saved to your chosen file.');
        else if (result.started) showToast('Save the study backup file somewhere private.');
        else showToast('Study backup was not saved.');
      } catch (error) { showToast(error.message || 'Could not save your study backup.'); }
    });
  });
  document.getElementById('study-backup-restore')?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const active = getActiveUser();
    try {
      if (!active || active.role === 'visitor' || !hasSecureSession()) throw new Error('Sign in before restoring a study backup.');
      if (file.size > 2 * 1024 * 1024) throw new Error('Study backup exceeds 2 MB.');
      const personal = readStudyBackup(await file.text(), active.id);
      if (getActiveUser()?.id !== active.id || !hasSecureSession()) throw new Error('Account changed. Sign in again before restoring.');
      if (!window.confirm('Replace your current local study notes, drafts and checklist with this backup? Messages, attachments and unsynced changes will not be changed.')) return;
      savePersonalChecked(personal);
      personalState = personal;
      renderApp({ preserveScroll: true });
      showToast('Study data restored on this device.');
    } catch (error) { showToast(error.message || 'Could not restore this study backup.'); }
  });

  // --- PROFILE ICON / AVATAR PICKER EVENTS (SELF & ADMIN) ---
  document.querySelectorAll('[data-avatar-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const icon = btn.getAttribute('data-avatar-pick') || '';
      const scope = btn.getAttribute('data-avatar-scope') || 'self';
      if (scope === 'admin') {
        ui.stagedAccAvatar = icon;
        ui.stagedAccAvatarAttachment = null;
      } else {
        ui.stagedMyAvatar = icon;
        ui.stagedMyAvatarAttachment = null;
      }
      renderApp({ preserveScroll: true });
    });
  });

  document.querySelectorAll('[data-avatar-clear]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const scope = btn.getAttribute('data-avatar-clear') || 'self';
      if (scope === 'admin') {
        ui.stagedAccAvatar = '';
        ui.stagedAccAvatarAttachment = null;
      } else {
        ui.stagedMyAvatar = '';
        ui.stagedMyAvatarAttachment = null;
      }
      renderApp({ preserveScroll: true });
    });
  });

  document.getElementById('avatar-file-self')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    ui.uploadingTarget = 'avatar:self';
    renderApp({ preserveScroll: true });
    const uploaded = await uploadAndCacheMediaFile(file, { simulateOffline: isOfflineActive() });
    ui.uploadingTarget = '';
    ui.stagedMyAvatar = uploaded.thumbUrl || uploaded.url || '';
    ui.stagedMyAvatarAttachment = uploaded;
    renderApp({ preserveScroll: true });
    showToast('Profile photo ready — tap Save Changes to apply!');
  });

  document.getElementById('avatar-file-admin')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    ui.uploadingTarget = 'avatar:admin';
    renderApp({ preserveScroll: true });
    const uploaded = await uploadAndCacheMediaFile(file, { simulateOffline: isOfflineActive() });
    ui.uploadingTarget = '';
    ui.stagedAccAvatar = uploaded.thumbUrl || uploaded.url || '';
    ui.stagedAccAvatarAttachment = uploaded;
    renderApp({ preserveScroll: true });
    showToast('Account profile photo ready — tap Save Account!');
  });

  // --- ADMISSIONS & ACCOUNT EVENTS ---
  bindParentChildPickerEvents(document);

  document.getElementById('role-filter-select')?.addEventListener('change', (e) => {
    ui.roleFilter = e.target.value;
    renderApp();
  });

  document.getElementById('btn-toggle-new-account')?.addEventListener('click', () => {
    if (ui.editingAccountId || ui.showNewAccountForm) {
      ui.editingAccountId = null;
      ui.showNewAccountForm = false;
      ui.stagedAccAvatar = null;
      ui.stagedAccAvatarAttachment = null;
      ui.accFormDraft = null;
    } else {
      ui.showNewAccountForm = true;
      ui.stagedAccAvatar = null;
      ui.stagedAccAvatarAttachment = null;
      ui.accFormDraft = null;
    }
    renderApp();
  });

  document.getElementById('btn-cancel-account-edit')?.addEventListener('click', () => {
    ui.editingAccountId = null;
    ui.showNewAccountForm = false;
    ui.stagedAccAvatar = null;
    ui.stagedAccAvatarAttachment = null;
    ui.accFormDraft = null;
    renderApp();
  });

  document.querySelectorAll('[data-edit-acc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.editingAccountId = btn.getAttribute('data-edit-acc');
      ui.showNewAccountForm = false;
      ui.stagedAccAvatar = null;
      ui.stagedAccAvatarAttachment = null;
      ui.accFormDraft = null;
      renderApp();
      scrollToFormTop();
    });
  });

  document.querySelectorAll('[data-approve-acc]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-approve-acc');
      const target = (vaultState.profiles || []).find((p) => p.id === id);
      if (!target) return;
      const updated = { ...target, status: 'active' };
      await performActionAndSync('UPSERT_ACCOUNT', updated);
      await enrollAcceptedUserInRooms(updated);
      showToast(`Accepted & activated ${target.name}!`);
    });
  });

  document.querySelectorAll('[data-decline-acc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-decline-acc');
      const target = (vaultState.profiles || []).find((p) => p.id === id);
      if (!target) return;
      performActionAndSync('UPSERT_ACCOUNT', { ...target, status: 'declined' }, 'Application declined.');
    });
  });

  document.querySelectorAll('[data-del-acc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      performActionAndSync('DELETE_ACCOUNT', { id: btn.getAttribute('data-del-acc') }, 'Account removed.');
    });
  });

  const upsertAccForm = document.getElementById('upsert-account-form');
  if (upsertAccForm) {
    upsertAccForm.querySelector('select[name="role"]')?.addEventListener('change', () => {
      const fd = new FormData(upsertAccForm);
      const prev = ui.accFormDraft || {};
      ui.accFormDraft = {
        ...prev,
        name: String(fd.get('name') ?? prev.name ?? ''),
        role: String(fd.get('role') ?? 'student'),
        email: String(fd.get('email') ?? prev.email ?? ''),
        phone: String(fd.get('phone') ?? prev.phone ?? ''),
        new_password: String(fd.get('new_password') ?? prev.new_password ?? ''),
        status: String(fd.get('status') ?? prev.status ?? 'active'),
        grade: fd.has('grade') ? String(fd.get('grade') || '') : String(prev.grade || ''),
        subtitle: String(fd.get('subtitle') ?? prev.subtitle ?? ''),
        subjectsRaw: fd.has('subjectsRaw') ? String(fd.get('subjectsRaw') || '') : String(prev.subjectsRaw || ''),
        selected_plan: fd.has('selected_plan')
          ? String(fd.get('selected_plan') || '')
          : String(prev.selected_plan || ''),
        linked_student_id: fd.has('linked_student_id')
          ? String(fd.get('linked_student_id') || '')
          : String(prev.linked_student_id || ''),
        child_unlisted_name: fd.has('child_unlisted_name')
          ? String(fd.get('child_unlisted_name') || '')
          : String(prev.child_unlisted_name || ''),
        notes: String(fd.get('notes') ?? prev.notes ?? '')
      };
      renderApp({ preserveScroll: true });
    });

    upsertAccForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(upsertAccForm);
      const existingId = fd.get('id');
      const prev = existingId ? (vaultState.profiles || []).find((p) => p.id === existingId) : null;
      const role = String(fd.get('role') || 'student');
      let subjects = String(fd.get('subjectsRaw') || '')
        .split(',')
        .map((s) => normalizeSubjectLabel(s))
        .filter(Boolean);
      let resolvedGrade = String(fd.get('grade') || prev?.grade || '').trim();
      let resolvedPlan = String(fd.get('selected_plan') || prev?.selected_plan || '').trim();
      let resolvedLinkedStudentId = String(prev?.linked_student_id || '');
      let resolvedSubtitle = String(fd.get('subtitle') || '').trim();

      if (role === 'parent') {
        const pickedChildId = String(fd.get('linked_student_id') || '').trim();
        const unlistedChild = String(fd.get('child_unlisted_name') || '').trim();
        if (pickedChildId === '__unlisted__') {
          resolvedLinkedStudentId = '';
          resolvedGrade = 'Parent';
          subjects = [];
          resolvedPlan = unlistedChild ? `Child: ${unlistedChild}` : 'Linked to Child';
          if (!resolvedSubtitle) {
            resolvedSubtitle = unlistedChild ? `Parent of ${unlistedChild}` : 'Parent Account';
          }
        } else if (pickedChildId) {
          const childProfile = (vaultState.profiles || []).find((p) => p.id === pickedChildId);
          resolvedLinkedStudentId = pickedChildId;
          resolvedGrade = childProfile?.grade || 'Parent';
          subjects = Array.isArray(childProfile?.subjects) ? [...childProfile.subjects] : [];
          resolvedPlan = childProfile?.selected_plan || 'Linked to Child';
          if (!resolvedSubtitle) {
            resolvedSubtitle = childProfile
              ? `Parent of ${childProfile.name}${childProfile.grade ? ` (${childProfile.grade})` : ''}`
              : 'Parent Account';
          }
        }
      } else {
        resolvedLinkedStudentId = '';
        if (!resolvedSubtitle) {
          resolvedSubtitle = `${resolvedGrade} · ${role}`;
        }
      }

      if (isOfflineActive()) {
        showToast('Connect to the internet to create or edit secure accounts.');
        return;
      }
      const newPassword = String(fd.get('new_password') || '');
      const resolvedAvatar =
        ui.stagedAccAvatar !== null ? ui.stagedAccAvatar : String(prev?.avatar || '');
      const profile = {
        ...(prev || {}),
        id: existingId || `acc-${Date.now()}`,
        name: fd.get('name'),
        role,
        email: fd.get('email'),
        phone: fd.get('phone'),
        status: fd.get('status') || 'active',
        grade: resolvedGrade,
        subtitle: resolvedSubtitle,
        subjects,
        selected_plan: resolvedPlan,
        linked_student_id: resolvedLinkedStudentId,
        notes: fd.get('notes'),
        avatar: ui.stagedAccAvatarAttachment?.url || resolvedAvatar,
        ...(ui.stagedAccAvatarAttachment ? { avatarAttachment: ui.stagedAccAvatarAttachment } : {})
      };
      ui.editingAccountId = null;
      ui.showNewAccountForm = false;
      ui.stagedAccAvatar = null;
      ui.stagedAccAvatarAttachment = null;
      ui.accFormDraft = null;
      try {
        if (!existingId) {
          await resetAccountPassword(profile.id, newPassword, profile);
          await performActionAndSync('UPSERT_ACCOUNT', profile);
        } else {
          await performActionAndSync('UPSERT_ACCOUNT', profile);
          if (newPassword) await resetAccountPassword(profile.id, newPassword);
        }
        if (newPassword) ui.temporaryCredential = { name: profile.name, password: newPassword };
        if (profile.status === 'active') {
          await enrollAcceptedUserInRooms(profile);
        }
        showToast(`Account saved securely for ${profile.name}!`);
      } catch (err) {
        showToast(err.message || 'Account could not be saved.');
      }
    });
  }

  document.querySelector('[data-copy-temp-password]')?.addEventListener('click', async () => {
    const password = ui.temporaryCredential?.password || '';
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      showToast('Temporary password copied.');
    } catch {
      showToast('Select and copy the temporary password shown above.');
    }
  });

  document.querySelector('[data-dismiss-temp-password]')?.addEventListener('click', () => {
    ui.temporaryCredential = null;
    renderApp({ preserveScroll: true });
  });

  document.querySelectorAll('[data-convert-eq]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const eq = (vaultState.enquiries || []).find((x) => x.id === btn.getAttribute('data-convert-eq'));
      if (!eq) return;
      if (isOfflineActive()) {
        showToast('Connect to the internet to create a secure account.');
        return;
      }
      const isEmail = (eq.contact_detail || '').includes('@');
      const temporaryPassword = generateTemporaryPassword();
      const newAcc = {
        id: `acc-${Date.now()}`,
        name: eq.full_name,
        role: eq.role_requested || 'student',
        subtitle: `${eq.student_grade || 'Learner'} · Enrolled via Admissions`,
        grade: eq.student_grade || 'Grade 12',
        email: isEmail ? eq.contact_detail : `${eq.full_name.toLowerCase().replace(/[^a-z0-9]/g, '.')}@student.i-tutor.academy`,
        phone: isEmail ? '' : eq.contact_detail,
        status: 'active',
        subjects: ['Mathematics', 'Physical Sciences'],
        selected_plan: eq.selected_plan || '3-Subject Core Package',
        linked_student_id: '',
        notes: eq.message || ''
      };
      try {
        await resetAccountPassword(newAcc.id, temporaryPassword, newAcc);
        await performActionAndSync('UPSERT_ACCOUNT', newAcc);
        await performActionAndSync('UPSERT_ENQUIRY', { ...eq, status: 'accepted' });
        await enrollAcceptedUserInRooms(newAcc);
        ui.temporaryCredential = { name: newAcc.name, password: temporaryPassword };
        renderApp({ preserveScroll: false });
        showToast(`Enrolled ${newAcc.name} securely.`);
      } catch (err) {
        showToast(err.message || 'Could not create this account.');
      }
    });
  });

  document.querySelectorAll('[data-edit-eq]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.editingEnquiryId = btn.getAttribute('data-edit-eq');
      renderApp();
    });
  });

  document.querySelectorAll('[data-cancel-eq]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.editingEnquiryId = null;
      renderApp();
    });
  });

  document.querySelectorAll('.edit-enquiry-form').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const id = form.getAttribute('data-eq-id');
      const prev = (vaultState.enquiries || []).find((x) => x.id === id);
      const fd = new FormData(form);
      ui.editingEnquiryId = null;
      performActionAndSync(
        'UPSERT_ENQUIRY',
        {
          ...(prev || {}),
          id,
          full_name: fd.get('full_name'),
          contact_detail: fd.get('contact_detail'),
          student_grade: fd.get('student_grade'),
          selected_plan: fd.get('selected_plan'),
          message: fd.get('message')
        },
        'Enquiry updated!'
      );
    });
  });

  document.querySelectorAll('[data-del-eq]').forEach((btn) => {
    btn.addEventListener('click', () => {
      performActionAndSync('DELETE_ENQUIRY', { id: btn.getAttribute('data-del-eq') }, 'Enquiry deleted.');
    });
  });

  // My Account self-update (including Profile Icon / Photo)
  const myProfileForm = document.getElementById('my-profile-form');
  if (myProfileForm) {
    myProfileForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(myProfileForm);
      let subjects = String(fd.get('subjectsRaw') || '')
        .split(',')
        .map((s) => normalizeSubjectLabel(s))
        .filter(Boolean);
      let nextGrade = fd.has('grade') ? String(fd.get('grade') || '') : String(user.grade || '');
      let nextSubtitle = String(fd.get('subtitle') || '');
      let nextLinkedStudentId = String(user.linked_student_id || '');

      if (user.role === 'parent') {
        const pickedChildId = String(fd.get('linked_student_id') || '').trim();
        if (pickedChildId) {
          const childProfile = (vaultState.profiles || []).find((p) => p.id === pickedChildId);
          nextLinkedStudentId = pickedChildId;
          nextGrade = childProfile?.grade || nextGrade;
          subjects = Array.isArray(childProfile?.subjects) ? [...childProfile.subjects] : user.subjects || [];
          if (!nextSubtitle && childProfile) {
            nextSubtitle = `Parent of ${childProfile.name}${childProfile.grade ? ` (${childProfile.grade})` : ''}`;
          }
        }
      }

      const nextAvatar =
        ui.stagedMyAvatarAttachment?.url ||
        (ui.stagedMyAvatar !== null ? ui.stagedMyAvatar : String(user.avatar || ''));
      const avatarAtt = ui.stagedMyAvatarAttachment;
      ui.stagedMyAvatar = null;
      ui.stagedMyAvatarAttachment = null;
      performActionAndSync(
        'UPSERT_ACCOUNT',
        {
          ...user,
          name: fd.get('name'),
          email: fd.get('email'),
          phone: fd.get('phone'),
          grade: nextGrade,
          subtitle: nextSubtitle,
          subjects,
          linked_student_id: nextLinkedStudentId,
          avatar: nextAvatar,
          ...(avatarAtt ? { avatarAttachment: avatarAtt } : {})
        },
        'Profile & icon saved!'
      );
    });
  }

  const changePasswordForm = document.getElementById('change-password-form');
  if (changePasswordForm) {
    changePasswordForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (isOfflineActive()) {
        showToast('Connect to the internet to change your password securely.');
        return;
      }
      const fd = new FormData(changePasswordForm);
      const currentPassword = String(fd.get('current_password') || '');
      const newPassword = String(fd.get('new_password') || '');
      const confirmPassword = String(fd.get('confirm_password') || '');
      if (newPassword !== confirmPassword) {
        showToast('The new passwords do not match.');
        return;
      }
      const submitButton = changePasswordForm.querySelector('button[type="submit"]');
      if (submitButton) submitButton.disabled = true;
      try {
        await changeAccountPassword(currentPassword, newPassword);
        const active = (vaultState.profiles || []).find((profile) => profile.id === user.id);
        if (active) active.must_change_password = false;
        saveVault(vaultState);
        renderApp({ preserveScroll: true });
        showToast('Password updated. Other signed-in devices were logged out.');
      } catch (err) {
        if (submitButton) submitButton.disabled = false;
        showToast(err.message || 'Password could not be changed.');
      }
    });
  }

  // --- TEACHER & ADMIN SUBJECT STUDIO EVENTS ---
  document.querySelectorAll('[data-studio-subj]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.studioSubject = btn.getAttribute('data-studio-subj') || '';
      ui.studioGroupFilter = 'All';
      ui.editingStudentNoteId = null;
      ui.showEnrollStudentBar = false;
      ui.showStudioNoteForm = false;
      ui.editingStudioNoteId = null;
      ui.stagedNoteAttachments = [];
      renderApp({ preserveScroll: true });
    });
  });

  document.getElementById('studio-group-filter')?.addEventListener('change', (e) => {
    ui.studioGroupFilter = e.target.value;
    renderApp({ preserveScroll: true });
  });

  document.getElementById('teacher-claim-subj-select')?.addEventListener('change', async (e) => {
    const subj = e.target.value;
    if (!subj) return;
    const nextSubjs = Array.from(new Set([...(user.subjects || []), subj]));
    ui.studioSubject = subj;
    await performActionAndSync(
      'UPSERT_ACCOUNT',
      { ...user, subjects: nextSubjs },
      `Added ${subj} to your subjects!`
    );
  });

  document.getElementById('admin-assign-teacher-select')?.addEventListener('change', async (e) => {
    const tchId = e.target.value;
    if (!tchId) return;
    const tch = (vaultState.profiles || []).find((p) => p.id === tchId);
    if (!tch) return;
    const activeSubj = ui.studioSubject || SUBJECT_LIST[0];
    const nextSubjs = Array.from(new Set([...(tch.subjects || []), activeSubj]));
    await performActionAndSync(
      'UPSERT_ACCOUNT',
      { ...tch, subjects: nextSubjs },
      `Assigned ${tch.name} to ${activeSubj}!`
    );
  });

  document.querySelectorAll('[data-unassign-teacher]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const tchId = btn.getAttribute('data-unassign-teacher');
      const tch = (vaultState.profiles || []).find((p) => p.id === tchId);
      if (!tch) return;
      const activeSubj = ui.studioSubject || SUBJECT_LIST[0];
      const nextSubjs = (tch.subjects || []).filter((s) => s !== activeSubj);
      await performActionAndSync(
        'UPSERT_ACCOUNT',
        { ...tch, subjects: nextSubjs },
        `Removed ${tch.name} from ${activeSubj}.`
      );
    });
  });

  document.getElementById('btn-toggle-enroll-student')?.addEventListener('click', () => {
    ui.showEnrollStudentBar = !ui.showEnrollStudentBar;
    renderApp({ preserveScroll: true });
  });

  const assignExistingStuForm = document.getElementById('assign-existing-student-form');
  if (assignExistingStuForm) {
    assignExistingStuForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(assignExistingStuForm);
      const stuId = fd.get('student_id');
      const groupTag = String(fd.get('group_tag') || '').trim();
      const stu = (vaultState.profiles || []).find((p) => p.id === stuId);
      if (!stu) return;
      const activeSubj = ui.studioSubject || SUBJECT_LIST[0];
      const nextSubjs = Array.from(new Set([...(stu.subjects || []), activeSubj]));
      const nextSubjNotes = { ...(stu.subject_notes || {}) };
      if (groupTag) {
        nextSubjNotes[activeSubj] = { ...(nextSubjNotes[activeSubj] || {}), group: groupTag };
      }
      ui.showEnrollStudentBar = false;
      await performActionAndSync(
        'UPSERT_ACCOUNT',
        { ...stu, subjects: nextSubjs, subject_notes: nextSubjNotes },
        `Added ${stu.name} to ${activeSubj}!`
      );
    });
  }

  const quickCreateStuSubjForm = document.getElementById('quick-create-student-subj-form');
  if (quickCreateStuSubjForm) {
    quickCreateStuSubjForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(quickCreateStuSubjForm);
      const activeSubj = ui.studioSubject || SUBJECT_LIST[0];
      const name = String(fd.get('name') || '').trim();
      const grade = String(fd.get('grade') || 'Student').trim();
      const groupTag = String(fd.get('group_tag') || '').trim();
      if (isOfflineActive()) {
        showToast('Connect to the internet to create a secure student account.');
        return;
      }
      const newPassword = String(fd.get('new_password') || '');
      const newStu = {
        id: `stu-${Date.now()}`,
        name,
        role: 'student',
        subtitle: `${grade} · ${activeSubj}`,
        grade,
        email: String(fd.get('email') || '').trim(),
        phone: String(fd.get('phone') || '').trim(),
        status: 'active',
        subjects: [activeSubj],
        selected_plan: 'Enrolled',
        linked_student_id: '',
        notes: '',
        avatar: '🎓',
        subject_notes: groupTag ? { [activeSubj]: { group: groupTag, note: '' } } : {}
      };
      ui.showEnrollStudentBar = false;
      try {
        await resetAccountPassword(newStu.id, newPassword, newStu);
        await performActionAndSync('UPSERT_ACCOUNT', newStu);
        await enrollAcceptedUserInRooms(newStu);
        ui.temporaryCredential = { name: newStu.name, password: newPassword };
        ui.view = 'admissions';
        renderApp({ preserveScroll: false });
        showToast(`Created & added ${newStu.name} to ${activeSubj}!`);
      } catch (err) {
        showToast(err.message || 'Could not create this student account.');
      }
    });
  }

  document.querySelectorAll('[data-org-stu]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.editingStudentNoteId = btn.getAttribute('data-org-stu');
      renderApp({ preserveScroll: true });
    });
  });

  document.querySelectorAll('[data-cancel-org-stu]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.editingStudentNoteId = null;
      renderApp({ preserveScroll: true });
    });
  });

  document.querySelectorAll('.org-student-subj-form').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const stuId = form.getAttribute('data-stu-id');
      const stu = (vaultState.profiles || []).find((p) => p.id === stuId);
      if (!stu) return;
      const fd = new FormData(form);
      const activeSubj = ui.studioSubject || SUBJECT_LIST[0];
      const nextSubjNotes = {
        ...(stu.subject_notes || {}),
        [activeSubj]: {
          group: String(fd.get('group') || '').trim(),
          note: String(fd.get('note') || '').trim()
        }
      };
      ui.editingStudentNoteId = null;
      await performActionAndSync(
        'UPSERT_ACCOUNT',
        { ...stu, subject_notes: nextSubjNotes },
        `Saved ${activeSubj} notes for ${stu.name}!`
      );
    });
  });

  document.querySelectorAll('[data-unassign-stu]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const stuId = btn.getAttribute('data-unassign-stu');
      const stu = (vaultState.profiles || []).find((p) => p.id === stuId);
      if (!stu) return;
      const activeSubj = ui.studioSubject || SUBJECT_LIST[0];
      const nextSubjs = (stu.subjects || []).filter((s) => s !== activeSubj);
      await performActionAndSync(
        'UPSERT_ACCOUNT',
        { ...stu, subjects: nextSubjs },
        `Removed ${stu.name} from ${activeSubj}.`
      );
    });
  });

  document.querySelectorAll('[data-jump-edit-acc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.editingAccountId = btn.getAttribute('data-jump-edit-acc');
      ui.showNewAccountForm = false;
      ui.stagedAccAvatar = null;
      ui.stagedAccAvatarAttachment = null;
      ui.view = 'admissions';
      renderApp({ preserveScroll: false });
      window.scrollTo(0, 0);
    });
  });

  // Subject Studio Note Creator / Editor + Media Attachments
  document.getElementById('btn-toggle-studio-note')?.addEventListener('click', () => {
    if (ui.showStudioNoteForm || ui.editingStudioNoteId) {
      ui.showStudioNoteForm = false;
      ui.editingStudioNoteId = null;
      ui.stagedNoteAttachments = [];
    } else {
      ui.showStudioNoteForm = true;
      ui.editingStudioNoteId = null;
      ui.stagedNoteAttachments = [];
    }
    renderApp({ preserveScroll: true });
  });

  document.getElementById('btn-cancel-studio-note')?.addEventListener('click', () => {
    ui.showStudioNoteForm = false;
    ui.editingStudioNoteId = null;
    ui.stagedNoteAttachments = [];
    renderApp({ preserveScroll: true });
  });

  document.querySelectorAll('[data-edit-studio-note]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const noteId = btn.getAttribute('data-edit-studio-note');
      const target = (vaultState.notes || []).find((n) => n.id === noteId);
      ui.editingStudioNoteId = noteId;
      ui.showStudioNoteForm = false;
      ui.stagedNoteAttachments = [...(target?.attachments || [])];
      renderApp({ preserveScroll: true });
    });
  });

  document.getElementById('studio-note-media-input')?.addEventListener('change', (e) => {
    handleFileSelection(
      e.target.files,
      'studio-note',
      () => ui.stagedNoteAttachments,
      (next) => {
        ui.stagedNoteAttachments = next;
      }
    );
  });

  const upsertStudioNoteForm = document.getElementById('upsert-studio-note-form');
  if (upsertStudioNoteForm) {
    upsertStudioNoteForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(upsertStudioNoteForm);
      const existingId = fd.get('id');
      const prev = existingId ? (vaultState.notes || []).find((n) => n.id === existingId) : null;
      const formulas = String(fd.get('formulasRaw') || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const atts = [...ui.stagedNoteAttachments];
      ui.showStudioNoteForm = false;
      ui.editingStudioNoteId = null;
      ui.stagedNoteAttachments = [];
      performActionAndSync(
        'UPSERT_STUDY_NOTE',
        {
          id: existingId || `note-${Date.now()}`,
          subject: fd.get('subject') || ui.studioSubject || SUBJECT_LIST[0],
          title: fd.get('title'),
          grade_group: fd.get('grade_group') || 'All Levels',
          summary: fd.get('summary'),
          formulas,
          author_name: prev?.author_name || user.name,
          author_id: prev?.author_id || user.id,
          attachments: atts
        },
        existingId ? 'Subject note updated!' : 'Subject note saved!'
      );
    });
  }

  // --- TIMETABLE & EXAM EVENTS ---
  document.querySelectorAll('[data-tt-day]').forEach((el) => {
    el.addEventListener('click', () => {
      ui.timetableDay = el.getAttribute('data-tt-day');
      renderApp();
    });
  });

  document.getElementById('btn-toggle-slot-creator')?.addEventListener('click', () => {
    if (ui.editingTimetableId || ui.showSlotCreator) {
      ui.editingTimetableId = null;
      ui.showSlotCreator = false;
    } else {
      ui.showSlotCreator = true;
    }
    renderApp();
  });

  document.querySelectorAll('[data-edit-tt]').forEach((el) => {
    el.addEventListener('click', () => {
      ui.editingTimetableId = el.getAttribute('data-edit-tt');
      ui.showSlotCreator = false;
      renderApp();
      scrollToFormTop();
    });
  });

  document.getElementById('cancel-tt-edit')?.addEventListener('click', () => {
    ui.editingTimetableId = null;
    ui.showSlotCreator = false;
    renderApp();
  });

  document.querySelectorAll('[data-del-tt]').forEach((el) => {
    el.addEventListener('click', () => {
      performActionAndSync('DELETE_TIMETABLE', { id: el.getAttribute('data-del-tt') }, 'Slot removed.');
    });
  });

  const upsertTtForm = document.getElementById('upsert-tt-form');
  if (upsertTtForm) {
    upsertTtForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(upsertTtForm);
      const existingId = fd.get('id');
      const official = isStaff(user);
      ui.editingTimetableId = null;
      ui.showSlotCreator = false;
      performActionAndSync(
        'UPSERT_TIMETABLE',
        {
          id: existingId || `tt-${Date.now()}`,
          day_of_week: fd.get('day_of_week'),
          start_time: fd.get('start_time'),
          end_time: fd.get('end_time'),
          subject: fd.get('subject'),
          topic: fd.get('topic'),
          teacher_name: fd.get('teacher_name'),
          location_mode: fd.get('location_mode'),
          grade_group: fd.get('grade_group'),
          owner_id: official ? null : user.id,
          is_official: official
        },
        existingId ? 'Slot updated!' : 'Saved to schedule!'
      );
    });
  }

  document.getElementById('btn-toggle-exam-creator')?.addEventListener('click', () => {
    if (ui.editingExamId || ui.showExamCreator) {
      ui.editingExamId = null;
      ui.showExamCreator = false;
    } else {
      ui.showExamCreator = true;
    }
    renderApp();
  });

  document.querySelectorAll('[data-edit-exam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.editingExamId = btn.getAttribute('data-edit-exam');
      ui.showExamCreator = false;
      renderApp();
    });
  });

  document.querySelectorAll('[data-del-exam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      personalState.exams = (personalState.exams || []).filter((x) => x.id !== btn.getAttribute('data-del-exam'));
      savePersonal(personalState);
      renderApp();
    });
  });

  const upsertExamForm = document.getElementById('upsert-exam-form');
  if (upsertExamForm) {
    upsertExamForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(upsertExamForm);
      const id = fd.get('id');
      if (id) {
        const idx = personalState.exams.findIndex((x) => x.id === id);
        if (idx >= 0) {
          personalState.exams[idx] = {
            id,
            title: fd.get('title'),
            subject: fd.get('subject'),
            daysAway: Number(fd.get('daysAway')) || 14
          };
        }
      } else {
        personalState.exams.push({
          id: `ex-${Date.now()}`,
          title: fd.get('title'),
          subject: fd.get('subject'),
          daysAway: Number(fd.get('daysAway')) || 14
        });
      }
      ui.editingExamId = null;
      ui.showExamCreator = false;
      savePersonal(personalState);
      showToast('Exam countdown saved!');
      renderApp();
    });
  }

  // --- HOMEWORK / ASSIGNMENTS & MEDIA UPLOAD EVENTS ---
  document.getElementById('toggle-assign-creator')?.addEventListener('click', () => {
    if (ui.editingAssignmentId || ui.showAssignCreator) {
      ui.editingAssignmentId = null;
      ui.showAssignCreator = false;
      ui.stagedAssignAttachments = [];
    } else {
      ui.showAssignCreator = true;
      ui.stagedAssignAttachments = [];
    }
    renderApp();
  });

  document.getElementById('cancel-assign-edit')?.addEventListener('click', () => {
    ui.editingAssignmentId = null;
    ui.showAssignCreator = false;
    ui.stagedAssignAttachments = [];
    renderApp();
  });

  document.querySelectorAll('[data-edit-assign]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-edit-assign');
      const target = (vaultState.assignments || []).find((a) => a.id === id);
      ui.editingAssignmentId = id;
      ui.showAssignCreator = false;
      ui.stagedAssignAttachments = [...(target?.attachments || [])];
      renderApp();
      scrollToFormTop();
    });
  });

  document.querySelectorAll('[data-del-assign]').forEach((btn) => {
    btn.addEventListener('click', () => {
      performActionAndSync('DELETE_ASSIGNMENT', { id: btn.getAttribute('data-del-assign') }, 'Homework deleted.');
    });
  });

  // Homework Photo / PDF / Video file picker (Admin, Admissions, Teacher)
  const assignMediaInput = document.getElementById('assign-media-input');
  if (assignMediaInput) {
    assignMediaInput.addEventListener('change', (e) => {
      handleFileSelection(
        e.target.files,
        'assign',
        () => ui.stagedAssignAttachments,
        (next) => {
          ui.stagedAssignAttachments = next;
        }
      );
    });
  }

  const upsertAssignForm = document.getElementById('upsert-assign-form');
  if (upsertAssignForm) {
    upsertAssignForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(upsertAssignForm);
      const existingId = fd.get('id');
      const newId = existingId || `asg-${Date.now()}`;
      const attachments = [...ui.stagedAssignAttachments];
      const instructions = String(fd.get('instructions') || '').trim();
      const packText = String(fd.get('offline_pack_content') || '').trim();

      if (!attachments.length && !instructions && !packText) {
        showToast('Please attach a Photo/PDF/Video or enter homework instructions.');
        return;
      }

      ui.editingAssignmentId = null;
      ui.showAssignCreator = false;
      ui.stagedAssignAttachments = [];
      ui.expandedAssignmentId = newId;

      performActionAndSync(
        'UPSERT_ASSIGNMENT',
        {
          id: newId,
          title: fd.get('title'),
          subject: fd.get('subject'),
          grade_group: fd.get('grade_group'),
          teacher_id: user.id,
          teacher_name: fd.get('teacher_name'),
          due_date: fd.get('due_date'),
          max_marks: Number(fd.get('max_marks')) || 30,
          instructions: instructions || 'Open the attached homework media pack below.',
          offline_pack_content: packText,
          attachments
        },
        existingId ? 'Homework updated!' : 'Homework published & sent!'
      );
    });
  }

  document.querySelectorAll('[data-toggle-assign]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-toggle-assign');
      ui.expandedAssignmentId = ui.expandedAssignmentId === id ? null : id;
      renderApp();
    });
  });

  document.querySelectorAll('.draft-textarea').forEach((area) => {
    area.addEventListener('input', (e) => {
      personalState.assignmentDrafts[area.getAttribute('data-draft-id')] = e.target.value;
      savePersonal(personalState);
    });
  });

  // Student Homework Submission Photo / PDF / Video picker
  document.querySelectorAll('.sub-media-input').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      const asgId = inp.getAttribute('data-sub-assign-id');
      const mySub = (vaultState.submissions || []).find(
        (s) => s.assignment_id === asgId && s.student_id === user.id
      );
      handleFileSelection(
        e.target.files,
        `sub:${asgId}`,
        () => ui.stagedSubmissionAttachments[asgId] ?? (mySub?.attachments || []),
        (next) => {
          ui.stagedSubmissionAttachments[asgId] = next;
        }
      );
    });
  });

  document.querySelectorAll('.submit-work-form').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const assignId = form.getAttribute('data-assign-id');
      const fd = new FormData(form);
      const existing = (vaultState.submissions || []).find(
        (s) => s.assignment_id === assignId && s.student_id === user.id
      );
      const answerText = String(fd.get('answer_text') || '').trim();
      const attachments = ui.stagedSubmissionAttachments[assignId] ?? (existing?.attachments || []);

      if (!answerText && !attachments.length) {
        showToast('Write your answer or attach a photo/PDF of your work.');
        return;
      }

      delete ui.stagedSubmissionAttachments[assignId];
      performActionAndSync(
        'SUBMIT_ASSIGNMENT',
        {
          id: existing ? existing.id : `subm-${Date.now()}`,
          assignment_id: assignId,
          student_id: user.id,
          student_name: user.name,
          answer_text: answerText || 'Attached homework working.',
          attachments,
          status: 'submitted',
          submitted_at: new Date().toISOString()
        },
        'Homework submitted!'
      );
    });
  });

  document.querySelectorAll('.grade-sub-form').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      performActionAndSync(
        'GRADE_SUBMISSION',
        {
          id: form.getAttribute('data-sub-id'),
          marks_awarded: Number(fd.get('marks_awarded')),
          teacher_feedback: fd.get('teacher_feedback')
        },
        'Mark & feedback saved!'
      );
    });
  });

  document.querySelectorAll('[data-del-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      performActionAndSync('DELETE_SUBMISSION', { id: btn.getAttribute('data-del-sub') }, 'Submission deleted.');
    });
  });

  // --- STUDY TOOLKIT EVENTS ---
  document.querySelectorAll('[data-tk-tab]').forEach((el) => {
    el.addEventListener('click', () => {
      ui.toolkitTab = el.getAttribute('data-tk-tab');
      renderApp();
    });
  });

  document.getElementById('notes-subj-select')?.addEventListener('change', (e) => {
    ui.subjectFilter = e.target.value;
    renderApp();
  });

  document.querySelectorAll('[data-bookmark-note]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-bookmark-note');
      const idx = personalState.bookmarkedNoteIds.indexOf(id);
      if (idx >= 0) personalState.bookmarkedNoteIds.splice(idx, 1);
      else personalState.bookmarkedNoteIds.push(id);
      savePersonal(personalState);
      renderApp();
    });
  });

  document.getElementById('toggle-note-modal')?.addEventListener('click', () => {
    if (ui.editingNoteId || ui.showNoteModal) {
      ui.editingNoteId = null;
      ui.showNoteModal = false;
    } else {
      ui.showNoteModal = true;
    }
    renderApp();
  });

  document.getElementById('cancel-note-edit')?.addEventListener('click', () => {
    ui.editingNoteId = null;
    ui.showNoteModal = false;
    renderApp();
  });

  document.querySelectorAll('[data-edit-note]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.editingNoteId = btn.getAttribute('data-edit-note');
      ui.showNoteModal = false;
      renderApp();
    });
  });

  document.querySelectorAll('[data-del-note]').forEach((btn) => {
    btn.addEventListener('click', () => {
      performActionAndSync('DELETE_STUDY_NOTE', { id: btn.getAttribute('data-del-note') }, 'Study note deleted.');
    });
  });

  const upsertNoteForm = document.getElementById('upsert-note-form');
  if (upsertNoteForm) {
    upsertNoteForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(upsertNoteForm);
      const existingId = fd.get('id');
      const formulas = String(fd.get('formulasRaw') || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      ui.editingNoteId = null;
      ui.showNoteModal = false;
      performActionAndSync(
        'UPSERT_STUDY_NOTE',
        {
          id: existingId || `note-${Date.now()}`,
          subject: fd.get('subject'),
          title: fd.get('title'),
          summary: fd.get('summary'),
          formulas,
          author_name: user.name
        },
        'Study note saved!'
      );
    });
  }

  // Quizzes
  document.getElementById('toggle-quiz-modal')?.addEventListener('click', () => {
    if (ui.editingQuizId || ui.showQuizModal) {
      ui.editingQuizId = null;
      ui.showQuizModal = false;
    } else {
      ui.showQuizModal = true;
    }
    renderApp();
  });

  document.getElementById('cancel-quiz-edit')?.addEventListener('click', () => {
    ui.editingQuizId = null;
    ui.showQuizModal = false;
    renderApp();
  });

  document.querySelectorAll('[data-edit-quiz]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.editingQuizId = btn.getAttribute('data-edit-quiz');
      ui.showQuizModal = false;
      renderApp();
    });
  });

  document.querySelectorAll('[data-del-quiz]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.quizState.index = 0;
      ui.quizState.picked = null;
      performActionAndSync('DELETE_QUIZ', { id: btn.getAttribute('data-del-quiz') }, 'Question deleted.');
    });
  });

  const upsertQuizForm = document.getElementById('upsert-quiz-form');
  if (upsertQuizForm) {
    upsertQuizForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(upsertQuizForm);
      const existingId = fd.get('id');
      const ci = Number(fd.get('correct_index') || 0);
      ui.editingQuizId = null;
      ui.showQuizModal = false;
      performActionAndSync(
        'UPSERT_QUIZ',
        {
          id: existingId || `q-${Date.now()}`,
          subject: fd.get('subject'),
          topic: fd.get('topic'),
          question: fd.get('question'),
          options: [fd.get('opt0'), fd.get('opt1'), fd.get('opt2'), fd.get('opt3')],
          correct_index: ci,
          correctIndex: ci,
          explanation: fd.get('explanation')
        },
        'Quiz question saved!'
      );
    });
  }

  document.getElementById('quiz-subj-select')?.addEventListener('change', (e) => {
    ui.quizState = {
      subject: e.target.value,
      index: 0,
      picked: null,
      correctCount: 0,
      finished: false
    };
    renderApp();
  });

  document.querySelectorAll('[data-quiz-pick]').forEach((el) => {
    el.addEventListener('click', () => {
      if (ui.quizState.picked !== null) return;
      const picked = Number(el.getAttribute('data-quiz-pick'));
      const allQuizzes = getVisibleQuizzes(user);
      const pool =
        ui.quizState.subject === 'All' ? allQuizzes : allQuizzes.filter((q) => q.subject === ui.quizState.subject);
      const safePool = pool.length ? pool : allQuizzes;
      if (!safePool.length) return;
      const current = safePool[ui.quizState.index % safePool.length];
      ui.quizState.picked = picked;
      if (picked === Number(current.correct_index ?? current.correctIndex ?? 0)) {
        ui.quizState.correctCount += 1;
      }
      renderApp();
    });
  });

  document.getElementById('next-quiz-btn')?.addEventListener('click', () => {
    const allQuizzes = getVisibleQuizzes(user);
    const pool =
      ui.quizState.subject === 'All' ? allQuizzes : allQuizzes.filter((q) => q.subject === ui.quizState.subject);
    const total = (pool.length ? pool : allQuizzes).length;
    if (!total) return;
    if (ui.quizState.index + 1 >= total) {
      ui.quizState.finished = true;
      const targetSubj = ui.quizState.subject === 'All' ? 'Mathematics' : ui.quizState.subject;
      const prev = Number(personalState.subjectConfidence[targetSubj] || 75);
      const pct = Math.round((ui.quizState.correctCount / Math.max(1, total)) * 100);
      personalState.subjectConfidence[targetSubj] = Math.min(100, Math.round(prev * 0.65 + pct * 0.35 + 3));
      savePersonal(personalState);
    } else {
      ui.quizState.index += 1;
      ui.quizState.picked = null;
    }
    renderApp();
  });

  document.getElementById('restart-quiz-btn')?.addEventListener('click', () => {
    ui.quizState = { ...ui.quizState, index: 0, picked: null, correctCount: 0, finished: false };
    renderApp();
  });

  // Flashcards
  const flipStage = document.getElementById('flip-card-stage');
  if (flipStage) {
    const doFlip = () => {
      ui.cardState.flipped = !ui.cardState.flipped;
      document.getElementById('flashcard-3d-inner')?.classList.toggle('is-flipped', ui.cardState.flipped);
    };
    flipStage.addEventListener('click', doFlip);
    flipStage.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        doFlip();
      }
    });
  }

  document.getElementById('prev-card-btn')?.addEventListener('click', () => {
    const len = Math.max(1, getVisibleFlashcards(user).length);
    ui.cardState = { index: (ui.cardState.index - 1 + len) % len, flipped: false };
    renderApp();
  });

  document.getElementById('next-card-btn')?.addEventListener('click', () => {
    const len = Math.max(1, getVisibleFlashcards(user).length);
    ui.cardState = { index: (ui.cardState.index + 1) % len, flipped: false };
    renderApp();
  });

  document.querySelectorAll('[data-master-card]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-master-card');
      const idx = personalState.masteredCardIds.indexOf(id);
      if (idx >= 0) personalState.masteredCardIds.splice(idx, 1);
      else personalState.masteredCardIds.push(id);
      savePersonal(personalState);
      renderApp();
    });
  });

  document.getElementById('toggle-card-modal')?.addEventListener('click', () => {
    if (ui.editingCardId || ui.showCardModal) {
      ui.editingCardId = null;
      ui.showCardModal = false;
    } else {
      ui.showCardModal = true;
    }
    renderApp();
  });

  document.getElementById('cancel-card-edit')?.addEventListener('click', () => {
    ui.editingCardId = null;
    ui.showCardModal = false;
    renderApp();
  });

  document.querySelectorAll('[data-edit-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.editingCardId = btn.getAttribute('data-edit-card');
      ui.showCardModal = false;
      renderApp();
    });
  });

  document.querySelectorAll('[data-del-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.cardState.index = 0;
      performActionAndSync('DELETE_FLASHCARD', { id: btn.getAttribute('data-del-card') }, 'Card deleted.');
    });
  });

  const upsertCardForm = document.getElementById('upsert-card-form');
  if (upsertCardForm) {
    upsertCardForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(upsertCardForm);
      const existingId = fd.get('id');
      ui.editingCardId = null;
      ui.showCardModal = false;
      performActionAndSync(
        'UPSERT_FLASHCARD',
        {
          id: existingId || `fc-${Date.now()}`,
          subject: fd.get('subject'),
          front: fd.get('front'),
          back: fd.get('back')
        },
        'Flashcard saved!'
      );
    });
  }

  // Focus Timer, Checklist & Scratchpad
  document.querySelectorAll('[data-timer-action="toggle"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.timerRunning = !ui.timerRunning;
      if (ui.timerRunning && !timerHandle) {
        timerHandle = setInterval(() => {
          if (ui.timerSeconds > 0) {
            ui.timerSeconds -= 1;
            updateTimerReadoutsOnly();
          } else {
            ui.timerRunning = false;
            clearInterval(timerHandle);
            timerHandle = null;
            personalState.focusMinutesToday = (personalState.focusMinutesToday || 0) + 25;
            savePersonal(personalState);
            renderApp({ preserveScroll: true });
            showToast('Focus sprint complete! +25m logged.');
          }
        }, 1000);
      } else if (!ui.timerRunning && timerHandle) {
        clearInterval(timerHandle);
        timerHandle = null;
      }
      renderApp({ preserveScroll: true });
    });
  });

  document.getElementById('timer-preset-select')?.addEventListener('change', (e) => {
    const mins = Number(e.target.value);
    ui.timerRunning = false;
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
    ui.timerSeconds = mins * 60;
    renderApp();
  });

  document.querySelectorAll('[data-check-id]').forEach((row) => {
    row.addEventListener('click', () => {
      const item = (personalState.tasks || []).find((t) => t.id === row.getAttribute('data-check-id'));
      if (item) {
        item.done = !item.done;
        savePersonal(personalState);
        renderApp();
      }
    });
  });

  document.querySelectorAll('[data-del-task]').forEach((btn) => {
    btn.addEventListener('click', () => {
      personalState.tasks = (personalState.tasks || []).filter((t) => t.id !== btn.getAttribute('data-del-task'));
      savePersonal(personalState);
      renderApp();
    });
  });

  document.getElementById('add-checklist-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    personalState.tasks.unshift({
      id: `tk-${Date.now()}`,
      title: fd.get('title'),
      subject: 'Study',
      done: false
    });
    savePersonal(personalState);
    renderApp();
  });

  document.getElementById('scratchpad-area')?.addEventListener('input', (e) => {
    personalState.scratchpad = e.target.value;
    savePersonal(personalState);
  });

  document.getElementById('quick-calc-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = String(new FormData(e.target).get('expr') || '');
    if (/^[0-9+\-*/().\s%]+$/.test(raw)) {
      try {
        const val = Function(`"use strict"; return (${raw});`)();
        ui.calcOutput = Number.isFinite(val) ? String(Math.round(val * 10000) / 10000) : 'Invalid expression';
      } catch {
        ui.calcOutput = 'Check syntax';
      }
    } else {
      ui.calcOutput = 'Use numbers & + - * / ( )';
    }
    renderApp();
  });

  // --- MESSENGER & CHAT MEDIA UPLOAD EVENTS ---
  document.querySelectorAll('.room-btn[data-room-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.selectedRoomId = btn.getAttribute('data-room-id');
      ui.mobileChatThreadOpen = true;
      ui.mobileSearchOpen = false;
      ui.editingMessageId = null;
      renderApp({ preserveScroll: false });
      scrollChatToBottom();
      if (window.innerWidth <= 920) {
        requestAnimationFrame(() => document.getElementById('chat-header-title')?.focus({ preventScroll: true }));
      }
    });
  });

  document.querySelectorAll('[data-chat-shortcut]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.selectedRoomId = btn.dataset.chatShortcut;
      ui.mobileChatThreadOpen = true;
      ui.mobileSearchOpen = false;
      ui.editingMessageId = null;
      renderApp({ preserveScroll: false });
      scrollChatToBottom();
      if (window.innerWidth <= 920) {
        requestAnimationFrame(() => document.getElementById('chat-header-title')?.focus({ preventScroll: true }));
      }
    });
  });

  document.querySelectorAll('[data-chat-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const room = (vaultState.rooms || []).find((item) => item.id === (document.getElementById('send-msg-form')?.dataset.roomId || ui.selectedRoomId));
      if (!room || !user || user.role === 'visitor') return;
      const roomTitle = getRoomDisplayMeta(room, user)?.title || room.name || 'Chat';
      const messages = getChatRoomMessages(room.id, user.id);
      const prefs = getChatRoomPrefs(user.id, room.id);
      const action = btn.dataset.chatAction;
      btn.closest('.chat-room-more-menu')?.removeAttribute('open');
      if (action === 'toggle-list') {
        const saved = !prefs.saved;
        updateChatRoomPrefs(user.id, room.id, { saved });
        renderApp({ preserveScroll: true });
        showToast(saved ? 'Added to your Saved chats list.' : 'Removed from your Saved chats list.');
      } else if (action === 'shortcut') {
        const shortcut = !prefs.shortcut;
        updateChatRoomPrefs(user.id, room.id, { shortcut });
        renderApp({ preserveScroll: true });
        showToast(shortcut ? 'Chat shortcut added to Quick access.' : 'Chat shortcut removed.');
      } else if (action === 'mute') {
        const muted = !isRoomMutedForUser(room, user.id);
        void performActionAndSync('MUTE_ROOM', { id: room.id, user_id: user.id, muted }, muted ? 'Notifications muted for this chat.' : 'Notifications unmuted for this chat.')
          .catch((error) => showToast(error.message || 'Could not update notification settings.'));
      } else if (action === 'info') {
        openChatInfoDialog(room);
      } else if (action === 'media') {
        openChatMediaDialog(room, messages);
      } else if (action === 'search') {
        openChatSearchDialog(room, messages);
      } else if (action === 'theme') {
        openChatThemeDialog(room, user);
      } else if (action === 'clear') {
        openClearChatConfirmation(room, user, messages);
      } else if (action === 'export') {
        const slug = roomTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'chat';
        downloadTextFile(`${slug}-chat-export.txt`, buildChatExportText(roomTitle, messages));
        showToast('Chat export downloaded.');
      } else if (action === 'report') {
        openChatReportDialog(room, user, roomTitle);
      } else if (action === 'leave' && room.room_type === 'group') {
        openLeaveGroupConfirmation(room, user);
      }
    });
  });

  document.getElementById('mobile-chat-back-btn')?.addEventListener('click', () => {
    ui.mobileChatThreadOpen = false;
    renderApp({ preserveScroll: false });
    if (window.innerWidth <= 920) {
      requestAnimationFrame(() => document.querySelector('.messages-page-heading h1')?.focus({ preventScroll: true }));
    }
  });

  document.getElementById('empty-start-chat-btn')?.addEventListener('click', () => {
    ui.showGroupCreator = true;
    ui.newChatKind = 'direct';
    renderApp();
  });

  document.querySelectorAll('[data-chat-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.newChatKind = btn.getAttribute('data-chat-kind') || 'direct';
      renderApp();
    });
  });

  document.getElementById('toggle-group-creator')?.addEventListener('click', () => {
    if (ui.editingRoomId || ui.showGroupCreator) {
      ui.editingRoomId = null;
      ui.showGroupCreator = false;
    } else {
      ui.showGroupCreator = true;
      if (!isStaff(user)) ui.newChatKind = 'direct';
    }
    renderApp();
  });

  document.getElementById('cancel-room-edit')?.addEventListener('click', () => {
    ui.editingRoomId = null;
    ui.showGroupCreator = false;
    renderApp();
  });

  document.getElementById('direct-recipient-search')?.addEventListener('input', (event) => {
    const query = String(event.currentTarget.value || '').trim().toLowerCase();
    const recipients = [...document.querySelectorAll('[data-direct-recipient]')];
    let visibleCount = 0;
    recipients.forEach((recipient) => {
      const matches = !query || String(recipient.dataset.recipientSearch || '').includes(query);
      recipient.hidden = !matches;
      const radio = recipient.querySelector('input[name="target_user_id"]');
      if (!matches && radio?.checked) radio.checked = false;
      if (matches) visibleCount += 1;
    });
    const noResults = document.getElementById('direct-recipient-no-results');
    if (noResults) noResults.hidden = !query || visibleCount > 0;
  });

  document.querySelectorAll('[data-edit-room]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.editingRoomId = btn.getAttribute('data-edit-room');
      ui.showGroupCreator = false;
      renderApp();
    });
  });

  document.querySelectorAll('[data-del-room]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.selectedRoomId = null;
      ui.mobileChatThreadOpen = false;
      performActionAndSync('DELETE_ROOM', { id: btn.getAttribute('data-del-room') }, 'Channel deleted.');
    });
  });

  const upsertRoomForm = document.getElementById('upsert-room-form');
  if (upsertRoomForm) {
    upsertRoomForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(upsertRoomForm);
      const existingId = String(fd.get('id') || '').trim();
      const chatKind = String(fd.get('chat_kind') || 'direct');

      // Direct 1:1 conversation creation (all roles: Parent, Student, Teacher, Admissions, Admin)
      if (!existingId && chatKind === 'direct') {
        const targetId = String(fd.get('target_user_id') || fd.get('target_staff_id') || '').trim();
        if (!targetId) {
          showToast('Choose a person from the list to start a chat.');
          const firstVisibleRecipient = upsertRoomForm.querySelector('.direct-recipient-option:not([hidden]) input[name="target_user_id"]');
          if (firstVisibleRecipient) firstVisibleRecipient.focus();
          else document.getElementById('direct-recipient-search')?.focus();
          return;
        }
        const targetProfile = (vaultState.profiles || []).find((p) => p.id === targetId);
        const openingMsg = String(fd.get('opening_message') || '').trim();

        // Check for an existing dedicated 1:1 direct room between user.id and targetId
        const existingDirect = (vaultState.rooms || []).find((r) => {
          if (r.room_type === 'group') return false;
          const pids = r.participant_ids || [];
          if (!pids.includes(user.id) || !pids.includes(targetId)) return false;
          const extraMembers = pids.filter(
            (pid) => pid !== user.id && pid !== targetId && pid !== 'admin-itutor' && pid !== 'admin-1'
          );
          return extraMembers.length === 0;
        });

        const roomId = existingDirect
          ? existingDirect.id
          : `room-dir-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

        ui.selectedRoomId = roomId;
        ui.mobileChatThreadOpen = true;
        ui.editingRoomId = null;
        ui.showGroupCreator = false;

        if (!existingDirect) {
          const child = user.role === 'parent' ? getParentLinkedChild(user) : null;
          const noteTopic = String(fd.get('initial_note') || '').trim();
          const roomName =
            user.role === 'parent' && child
              ? `${targetProfile?.name || 'Educator'} · ${child.name}`
              : `${user.name} & ${targetProfile?.name || 'Member'}`;

          await performActionAndSync(
            'UPSERT_ROOM',
            {
              id: roomId,
              room_type: 'direct',
              name: roomName,
              subject:
                noteTopic ||
                (child
                  ? `${child.name} (${child.grade || 'Student'})`
                  : `${formatRoleLabel(user.role)}–${formatRoleLabel(targetProfile?.role || 'teacher')} Direct`),
              participant_ids: Array.from(new Set([user.id, targetId, 'admin-itutor'])),
              members_label: `Direct 1:1 · ${user.name} & ${targetProfile?.name || 'Member'}`,
              created_by_name: user.name
            },
            openingMsg ? '' : `Direct chat open with ${targetProfile?.name || 'member'}!`
          );
        } else if (!openingMsg) {
          renderApp({ preserveScroll: false });
          scrollChatToBottom();
          showToast(`Opened chat with ${targetProfile?.name || 'member'}`);
        }

        if (openingMsg) {
          await performActionAndSync(
            'SEND_MESSAGE',
            {
              id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              room_id: roomId,
              sender_id: user.id,
              sender_name: user.name,
              sender_role: user.role,
              body: openingMsg,
              attachments: [],
              created_at: new Date().toISOString()
            },
            'Message sent!'
          );
        }
        return;
      }

      // Subject Study Group creation or Room editing
      const prev = existingId ? (vaultState.rooms || []).find((r) => r.id === existingId) : null;
      const newId = existingId || `room-grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const subj = String(fd.get('subject') || 'Mathematics').trim();
      const roomName = String(fd.get('name') || `${subj} Study Group`).trim();

      let participantIds = prev?.participant_ids;
      if (!participantIds) {
        const subjectMembers = (vaultState.profiles || [])
          .filter(
            (p) =>
              p.status === 'active' &&
              (p.role === 'student' || p.role === 'teacher') &&
              matchesUserSubject(p, subj)
          )
          .map((p) => p.id);
        participantIds = Array.from(new Set([...subjectMembers, user.id, 'admin-itutor']));
      }

      ui.selectedRoomId = newId;
      ui.mobileChatThreadOpen = true;
      ui.editingRoomId = null;
      ui.showGroupCreator = false;
      performActionAndSync(
        'UPSERT_ROOM',
        {
          id: newId,
          room_type: prev?.room_type || 'group',
          name: roomName,
          subject: subj,
          participant_ids: participantIds,
          members_label: String(fd.get('members_label') || '').trim() || `${subj} · Created by ${user.name}`,
          created_by_name: prev?.created_by_name || user.name
        },
        existingId ? 'Channel updated!' : `${roomName} created!`
      );
    });
  }

  bindChatBubbleEventsOnly();

  // Preserve chat draft text while attaching Photos/PDFs/Videos
  document.getElementById('chat-text-input')?.addEventListener('input', (e) => {
    ui.chatDraftText = e.target.value;
  });

  // Chat Photo / PDF / Video file picker
  document.querySelector('[data-chat-attach]')?.addEventListener('click', () => {
    document.getElementById('chat-media-input')?.click();
  });
  document.getElementById('chat-media-input')?.addEventListener('change', (e) => {
    handleFileSelection(
      e.target.files,
      'chat',
      () => ui.stagedChatAttachments,
      (next) => {
        ui.stagedChatAttachments = next;
      }
    );
  });

  const sendMsgForm = document.getElementById('send-msg-form');
  if (sendMsgForm) {
    sendMsgForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(sendMsgForm);
      const text = String(fd.get('body') || '').trim();
      const attachments = [...ui.stagedChatAttachments];
      if (!text && !attachments.length) {
        showToast('Type a message or attach a PDF, photo, or video.');
        return;
      }
      const roomId = sendMsgForm.getAttribute('data-room-id');
      ui.stagedChatAttachments = [];
      ui.chatDraftText = '';
      const msgPayload = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        room_id: roomId,
        sender_id: user.id,
        sender_name: user.name,
        sender_role: user.role,
        body: text,
        attachments,
        created_at: new Date().toISOString()
      };
      dispatchOfflineAction(vaultState, { type: 'SEND_MESSAGE', payload: msgPayload });
      vaultState = loadVault();
      renderApp({ preserveScroll: true });
      scrollChatToBottom();
      // Keep desktop focus ready for rapid back-to-back messages
      if (window.innerWidth > 920) {
        document.getElementById('chat-text-input')?.focus();
      }
      if (!isOfflineActive()) {
        const res = await syncWithServer({ simulateOffline: false });
        if (res.vault) vaultState = res.vault;
        updateActiveViewWithoutDroppingInput();
      }
    });
  }

  // --- BROADCASTS & ATTENDANCE EVENTS ---
  document.querySelectorAll('[data-bc-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.broadcastSubtab = btn.getAttribute('data-bc-tab');
      renderApp();
    });
  });

  document.getElementById('retry-attendance-status')?.addEventListener('click', () => {
    const state = qrAttendanceState(user);
    state.error = '';
    state.loading = true;
    renderApp({ preserveScroll: true });
    void refreshAttendanceStatus({ forceRender: true });
  });

  const createQrAttendanceForm = document.getElementById('create-qr-attendance-form');
  createQrAttendanceForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const state = qrAttendanceState(user);
    const form = new FormData(createQrAttendanceForm);
    state.loading = true;
    state.error = '';
    createQrAttendanceForm.querySelector('button[type="submit"]')?.setAttribute('disabled', 'disabled');
    try {
      const result = await attendanceApi.createSession({
        attendanceType: form.get('attendanceType'),
        title: form.get('title'),
        subject: form.get('subject'),
        className: form.get('className'),
        locationHint: form.get('locationHint')
      });
      state.activeSessionId = result.session.id;
      state.challenge = { ...result.challenge, sessionId: result.session.id };
      state.loading = false;
      await refreshAttendanceStatus();
      if (attendanceScreenIsActive(user)) renderApp({ preserveScroll: true });
      showToast(`${attendanceTypeLabel(result.session.attendance_type)} QR is live.`);
    } catch (err) {
      state.loading = false;
      state.error = err.message || 'Could not create this attendance session.';
      renderApp({ preserveScroll: true });
    }
  });

  document.querySelectorAll('[data-host-attendance]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const state = qrAttendanceState(user);
      const sessionId = btn.getAttribute('data-host-attendance');
      state.activeSessionId = sessionId;
      state.challenge = null;
      state.loading = true;
      renderApp({ preserveScroll: true });
      await refreshAttendanceChallenge(sessionId, { forceRender: true });
    });
  });

  document.querySelectorAll('[data-refresh-attendance-qr]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const state = qrAttendanceState(user);
      state.challenge = null;
      state.loading = true;
      renderApp({ preserveScroll: true });
      void refreshAttendanceChallenge(btn.getAttribute('data-refresh-attendance-qr'), { forceRender: true });
    });
  });

  document.querySelectorAll('[data-close-attendance]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const sessionId = btn.getAttribute('data-close-attendance');
      if (!window.confirm('Close this QR session? Its current code will stop working immediately.')) return;
      btn.disabled = true;
      try {
        await attendanceApi.closeSession(sessionId);
        const state = qrAttendanceState(user);
        if (state.activeSessionId === sessionId) {
          state.activeSessionId = '';
          state.challenge = null;
        }
        await refreshAttendanceStatus({ forceRender: true });
        if (attendanceScreenIsActive(user)) renderApp({ preserveScroll: true });
        showToast('Attendance session closed.');
      } catch (err) {
        btn.disabled = false;
        qrAttendanceState(user).error = err.message || 'Could not close attendance.';
        renderApp({ preserveScroll: true });
      }
    });
  });

  document.querySelectorAll('[data-attendance-decision]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const checkinId = btn.getAttribute('data-checkin-id');
      const decision = btn.getAttribute('data-attendance-decision');
      btn.disabled = true;
      try {
        const result = await attendanceApi.decide(checkinId, decision);
        const state = qrAttendanceState(user);
        for (const session of state.status?.sessions || []) {
          const index = (session.checkins || []).findIndex((item) => item.id === checkinId);
          if (index >= 0) session.checkins[index] = { ...session.checkins[index], ...result.checkin };
        }
        renderApp({ preserveScroll: true });
        showToast(decision === 'confirmed' ? 'Physical presence confirmed.' : 'Scan rejected — learner not present.');
        // Confirmation is mirrored into the established attendance collection.
        // Refresh it in the background without delaying the live roster response.
        void syncWithServer({ simulateOffline: false }).then((syncResult) => {
          if (syncResult.vault) vaultState = syncResult.vault;
        }).catch(() => {});
      } catch (err) {
        btn.disabled = false;
        qrAttendanceState(user).error = err.message || 'Could not save this decision.';
        renderApp({ preserveScroll: true });
      }
    });
  });

  document.getElementById('open-attendance-camera')?.addEventListener('click', () => {
    const state = qrAttendanceState(user);
    state.scannerOpen = true;
    state.scanError = '';
    state.scanMessage = '';
    renderApp({ preserveScroll: true });
  });

  document.getElementById('close-attendance-camera')?.addEventListener('click', () => {
    const state = qrAttendanceState(user);
    state.scannerOpen = false;
    stopAttendanceCamera();
    renderApp({ preserveScroll: true });
  });

  document.getElementById('attendance-qr-photo')?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const state = qrAttendanceState(user);
    state.scanError = '';
    state.scanMessage = 'Reading QR photo…';
    renderApp({ preserveScroll: true });
    try {
      const value = await decodeAttendanceImage(file);
      state.scanMessage = '';
      await submitAttendanceQr(value);
    } catch (err) {
      state.scanMessage = '';
      state.scanError = err.message || 'No readable QR was found in that photo.';
      renderApp({ preserveScroll: true });
    }
  });

  document.getElementById('attendance-paste-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void submitAttendanceQr(form.get('qrValue'));
  });

  document.getElementById('btn-toggle-bc-creator')?.addEventListener('click', () => {
    if (ui.editingBroadcastId || ui.showBroadcastCreator) {
      ui.editingBroadcastId = null;
      ui.showBroadcastCreator = false;
    } else {
      ui.showBroadcastCreator = true;
    }
    renderApp();
  });

  document.querySelectorAll('[data-edit-bc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.editingBroadcastId = btn.getAttribute('data-edit-bc');
      ui.showBroadcastCreator = false;
      renderApp();
    });
  });

  document.getElementById('cancel-bc-edit')?.addEventListener('click', () => {
    ui.editingBroadcastId = null;
    ui.showBroadcastCreator = false;
    renderApp();
  });

  document.querySelectorAll('[data-del-bc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      performActionAndSync('DELETE_BROADCAST', { id: btn.getAttribute('data-del-bc') }, 'Notice deleted.');
    });
  });

  const upsertBroadcastForm = document.getElementById('upsert-broadcast-form');
  if (upsertBroadcastForm) {
    upsertBroadcastForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(upsertBroadcastForm);
      const existingId = fd.get('id');
      ui.editingBroadcastId = null;
      ui.showBroadcastCreator = false;
      performActionAndSync(
        'UPSERT_BROADCAST',
        {
          id: existingId || `bc-${Date.now()}`,
          title: fd.get('title'),
          body: fd.get('body'),
          audience: fd.get('audience'),
          author_name: `${user.name} (${user.role})`,
          author_role: user.role,
          priority: 'important',
          created_at: new Date().toISOString()
        },
        existingId ? 'Notice updated!' : 'Notice published!'
      );
    });
  }

  document.getElementById('btn-toggle-att-creator')?.addEventListener('click', () => {
    if (ui.editingAttendanceId || ui.showAttendanceCreator) {
      ui.editingAttendanceId = null;
      ui.showAttendanceCreator = false;
    } else {
      ui.showAttendanceCreator = true;
    }
    renderApp();
  });

  document.querySelectorAll('[data-edit-att]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.editingAttendanceId = btn.getAttribute('data-edit-att');
      ui.showAttendanceCreator = false;
      renderApp();
    });
  });

  document.getElementById('cancel-att-edit')?.addEventListener('click', () => {
    ui.editingAttendanceId = null;
    ui.showAttendanceCreator = false;
    renderApp();
  });

  document.querySelectorAll('[data-del-att]').forEach((btn) => {
    btn.addEventListener('click', () => {
      performActionAndSync('DELETE_ATTENDANCE', { id: btn.getAttribute('data-del-att') }, 'Attendance removed.');
    });
  });

  const upsertAttForm = document.getElementById('upsert-attendance-form');
  if (upsertAttForm) {
    upsertAttForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(upsertAttForm);
      const existingId = fd.get('id');
      const stuId = fd.get('student_id');
      const stuObj = (vaultState.profiles || []).find((p) => p.id === stuId);
      const previousAttendance = existingId
        ? (vaultState.attendance || []).find((item) => item.id === existingId)
        : null;
      ui.editingAttendanceId = null;
      ui.showAttendanceCreator = false;
      performActionAndSync(
        'UPSERT_ATTENDANCE',
        {
          id: existingId || `att-${Date.now()}`,
          session_date: fd.get('session_date'),
          subject: fd.get('subject'),
          student_id: stuId,
          student_name: stuObj ? stuObj.name : 'Student',
          status: fd.get('status'),
          teacher_name: user.name,
          lesson_note: fd.get('lesson_note'),
          attendance_type: fd.get('attendance_type') === 'school' ? 'school' : 'itutor',
          source: existingId && previousAttendance?.source === 'qr' ? 'qr' : 'manual',
          ...(existingId && previousAttendance?.qr_checkin_id ? { qr_checkin_id: previousAttendance.qr_checkin_id } : {})
        },
        existingId ? 'Attendance updated!' : 'Attendance logged!'
      );
    });
  }

  // --- FLYERS, BOTSWANA PULA PRICES & CONTACTS EVENTS ---
  document.getElementById('calc-rate-select')?.addEventListener('change', (e) => {
    ui.feeCalcOptionIdx = Number(e.target.selectedIndex) || 0;
    ui.feeCalcMonthly = Number(e.target.value) || 500;
    renderApp({ preserveScroll: true });
  });

  document.getElementById('calc-include-reg')?.addEventListener('change', (e) => {
    ui.feeCalcIncludeReg = Boolean(e.target.checked);
    renderApp({ preserveScroll: true });
  });

  document.querySelectorAll('[data-visitor-signin]').forEach((el) => {
    el.addEventListener('click', () => signOutToPortal('signin'));
  });
  document.querySelectorAll('[data-visitor-join]').forEach((el) => {
    el.addEventListener('click', () => signOutToPortal('join'));
  });

  // Flyer Upload / Edit / Delete (Admin & Admissions)
  document.querySelectorAll('[data-toggle-flyer-form]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (ui.editingFlyerId || ui.showFlyerForm) {
        ui.editingFlyerId = null;
        ui.showFlyerForm = false;
        ui.stagedFlyerAttachment = null;
      } else {
        ui.showFlyerForm = true;
        ui.showNewPlanForm = false;
        ui.showTuitionEditor = false;
        ui.stagedFlyerAttachment = null;
      }
      renderApp({ preserveScroll: false });
      window.scrollTo(0, 0);
    });
  });

  document.getElementById('cancel-flyer-edit')?.addEventListener('click', () => {
    ui.editingFlyerId = null;
    ui.showFlyerForm = false;
    ui.stagedFlyerAttachment = null;
    renderApp({ preserveScroll: true });
  });

  document.getElementById('flyer-media-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    ui.uploadingTarget = 'flyer';
    renderApp({ preserveScroll: true });
    const uploaded = await uploadAndCacheMediaFile(file, { simulateOffline: isOfflineActive() });
    ui.uploadingTarget = '';
    ui.stagedFlyerAttachment = uploaded;
    renderApp({ preserveScroll: true });
    showToast('Flyer file ready to publish!');
  });

  document.querySelectorAll('[data-edit-flyer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-edit-flyer');
      const target = (vaultState.tuitionInfo.flyers || []).find((f) => f.id === id);
      ui.editingFlyerId = id;
      ui.showFlyerForm = false;
      ui.stagedFlyerAttachment = target?.attachment || null;
      renderApp();
      scrollToFormTop();
    });
  });

  document.querySelectorAll('[data-del-flyer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-del-flyer');
      const nextFlyers = (vaultState.tuitionInfo.flyers || []).filter((f) => f.id !== id);
      performActionAndSync(
        'UPDATE_TUITION_INFO',
        { flyers: nextFlyers },
        'Flyer removed!'
      );
    });
  });

  const upsertFlyerForm = document.getElementById('upsert-flyer-form');
  if (upsertFlyerForm) {
    upsertFlyerForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(upsertFlyerForm);
      const existingId = fd.get('id');
      const prev = existingId ? (vaultState.tuitionInfo.flyers || []).find((f) => f.id === existingId) : null;
      const att = ui.stagedFlyerAttachment || prev?.attachment;
      if (!att) {
        showToast('Please select a flyer image or PDF first.');
        return;
      }
      const flyerObj = {
        id: existingId || `flyer-${Date.now()}`,
        title: fd.get('title'),
        badge: fd.get('badge') || 'Official Flyer',
        subtitle: fd.get('subtitle') || '',
        attachment: att,
        created_at: prev?.created_at || new Date().toISOString()
      };
      const currentFlyers = [...(vaultState.tuitionInfo.flyers || [])];
      const idx = currentFlyers.findIndex((f) => f.id === flyerObj.id);
      if (idx >= 0) currentFlyers[idx] = flyerObj;
      else currentFlyers.unshift(flyerObj);

      ui.editingFlyerId = null;
      ui.showFlyerForm = false;
      ui.stagedFlyerAttachment = null;
      performActionAndSync(
        'UPDATE_TUITION_INFO',
        { flyers: currentFlyers },
        existingId ? 'Flyer updated!' : 'New flyer published live!'
      );
    });
  }

  document.getElementById('toggle-tuition-editor')?.addEventListener('click', () => {
    ui.showTuitionEditor = !ui.showTuitionEditor;
    if (ui.showTuitionEditor) {
      ui.showFlyerForm = false;
      ui.showNewPlanForm = false;
    }
    renderApp({ preserveScroll: true });
  });

  document.getElementById('cancel-tuition-editor')?.addEventListener('click', () => {
    ui.showTuitionEditor = false;
    renderApp({ preserveScroll: true });
  });

  document.getElementById('toggle-new-plan-btn')?.addEventListener('click', () => {
    if (ui.editingPlanId || ui.showNewPlanForm) {
      ui.editingPlanId = null;
      ui.showNewPlanForm = false;
    } else {
      ui.showNewPlanForm = true;
      ui.showFlyerForm = false;
      ui.showTuitionEditor = false;
    }
    renderApp({ preserveScroll: true });
  });

  document.getElementById('cancel-plan-edit')?.addEventListener('click', () => {
    ui.editingPlanId = null;
    ui.showNewPlanForm = false;
    renderApp({ preserveScroll: true });
  });

  document.querySelectorAll('[data-edit-plan]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.editingPlanId = btn.getAttribute('data-edit-plan');
      ui.showNewPlanForm = false;
      ui.showFlyerForm = false;
      renderApp();
      scrollToFormTop();
    });
  });

  document.querySelectorAll('[data-del-plan]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-del-plan');
      const nextPlans = (vaultState.tuitionInfo.plans || []).filter((p) => p.id !== id);
      performActionAndSync(
        'UPDATE_TUITION_INFO',
        { plans: nextPlans },
        'Price package removed!'
      );
    });
  });

  const upsertPlanForm = document.getElementById('upsert-plan-form');
  if (upsertPlanForm) {
    upsertPlanForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(upsertPlanForm);
      const existingId = fd.get('id');
      const features = String(fd.get('featuresRaw') || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const planObj = {
        id: existingId || `plan-${Date.now()}`,
        name: fd.get('name'),
        price: fd.get('price'),
        numericRate: Number(fd.get('numericRate')) || 500,
        badge: fd.get('badge'),
        features
      };
      const currentPlans = [...(vaultState.tuitionInfo.plans || [])];
      const idx = currentPlans.findIndex((p) => p.id === planObj.id);
      if (idx >= 0) currentPlans[idx] = planObj;
      else currentPlans.push(planObj);

      ui.editingPlanId = null;
      ui.showNewPlanForm = false;
      performActionAndSync(
        'UPDATE_TUITION_INFO',
        { plans: currentPlans },
        existingId ? 'Price package updated!' : 'New price package added!'
      );
    });
  }

  const updateTuitionForm = document.getElementById('update-tuition-form');
  if (updateTuitionForm) {
    updateTuitionForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(updateTuitionForm);
      ui.showTuitionEditor = false;
      performActionAndSync(
        'UPDATE_TUITION_INFO',
        {
          headline: fd.get('headline'),
          registration_fee: fd.get('registration_fee') || 'P100',
          promo_banner: fd.get('promo_banner') || '',
          intro: fd.get('intro'),
          contacts: {
            phone: fd.get('phone'),
            whatsapp: fd.get('whatsapp'),
            email: fd.get('email'),
            hours: fd.get('hours'),
            address: fd.get('address')
          }
        },
        'Registration fee & contacts updated!'
      );
    });
  }

  const enquiryForm = document.getElementById('public-enquiry-form');
  if (enquiryForm) {
    enquiryForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isOfflineActive()) {
        showToast('Connect to the internet to send your enquiry.');
        return;
      }
      const fd = new FormData(enquiryForm);
      const submitButton = enquiryForm.querySelector('button[type="submit"]');
      if (submitButton) submitButton.disabled = true;
      try {
        await submitPublicEnquiry({
          full_name: fd.get('full_name'),
          contact_detail: fd.get('contact_detail'),
          student_grade: fd.get('student_grade'),
          selected_plan: fd.get('selected_plan'),
          message: fd.get('message')
        });
        enquiryForm.reset();
        showToast('Enquiry sent! Admissions will contact you.');
      } catch (err) {
        showToast(err.message || 'Could not send this enquiry.');
      } finally {
        if (submitButton) submitButton.disabled = false;
      }
    });
  }
}

/* ==========================================================================
   ZERO PHONE SYSTEM POP-UPS: IN-APP SELECT MENUS, MINI CALENDAR & VALIDATION
   ========================================================================== */

let activeFloatingPopover = null;
let activeFloatingTrigger = null;

function closeActiveInAppPopover() {
  if (activeFloatingPopover) {
    activeFloatingPopover.remove();
    activeFloatingPopover = null;
  }
  if (activeFloatingTrigger) {
    activeFloatingTrigger.classList.remove('is-open');
    activeFloatingTrigger.setAttribute('aria-expanded', 'false');
    activeFloatingTrigger = null;
  }
}

function positionFloatingPopover(popoverEl, anchorEl, minWidth = 210, maxHeightCap = 252) {
  const rect = anchorEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(vw - 24, Math.max(rect.width, minWidth));
  const left = Math.max(12, Math.min(rect.left, vw - width - 12));

  popoverEl.style.width = `${Math.round(width)}px`;
  popoverEl.style.left = `${Math.round(left)}px`;

  const spaceBelow = vh - rect.bottom - 14;
  const spaceAbove = rect.top - 14;
  if (spaceBelow >= 200 || spaceBelow >= spaceAbove) {
    popoverEl.style.top = `${Math.round(rect.bottom + 6)}px`;
    popoverEl.style.bottom = 'auto';
    popoverEl.style.maxHeight = `${Math.round(Math.min(maxHeightCap, Math.max(140, spaceBelow)))}px`;
  } else {
    popoverEl.style.top = 'auto';
    popoverEl.style.bottom = `${Math.round(vh - rect.top + 6)}px`;
    popoverEl.style.maxHeight = `${Math.round(Math.min(maxHeightCap, Math.max(140, spaceAbove)))}px`;
  }
}

function enhanceInAppControls(root) {
  if (!root) return;

  // 1. Replace every native <select> with an in-app dropdown (eliminates OS picker sheets)
  root.querySelectorAll('select:not(.is-itutor-upgraded)').forEach((selectEl) => {
    selectEl.classList.add('is-itutor-upgraded');
    selectEl.tabIndex = -1;
    selectEl.setAttribute('aria-hidden', 'true');

    const isCompact = selectEl.classList.contains('compact-select');
    const wrap = document.createElement('div');
    wrap.className = `itutor-select-wrap${isCompact ? ' is-compact' : ''}`;

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'itutor-select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');

    const getSelectedText = () => {
      const opt = selectEl.options[selectEl.selectedIndex] || selectEl.options[0];
      return opt ? opt.textContent.trim() : 'Select...';
    };

    const labelSpan = document.createElement('span');
    labelSpan.className = 'itutor-select-label';
    labelSpan.textContent = getSelectedText();
    const updateTrigger = () => {
      labelSpan.textContent = getSelectedText();
      const labels = Array.from(selectEl.labels || []).map((label) => {
        const copy = label.cloneNode(true);
        copy.querySelectorAll('select, .itutor-select-wrap').forEach((child) => child.remove());
        return copy.textContent.trim().replace(/\s+/g, ' ');
      }).filter(Boolean);
      const name = selectEl.getAttribute('aria-label') || labels.join(' ');
      if (name) trigger.setAttribute('aria-label', `${name}: ${labelSpan.textContent}`);
      trigger.disabled = selectEl.disabled;
    };
    updateTrigger();
    selectEl.addEventListener('change', updateTrigger);

    const chevSpan = document.createElement('span');
    chevSpan.className = 'itutor-select-chevron';
    chevSpan.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>';

    trigger.appendChild(labelSpan);
    trigger.appendChild(chevSpan);
    wrap.appendChild(trigger);
    selectEl.insertAdjacentElement('afterend', wrap);

    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();

      if (activeFloatingTrigger === trigger) {
        closeActiveInAppPopover();
        return;
      }

      closeActiveInAppPopover();
      trigger.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      activeFloatingTrigger = trigger;

      const pop = document.createElement('div');
      pop.className = 'itutor-floating-popover';
      pop.setAttribute('role', 'listbox');

      Array.from(selectEl.options).forEach((opt, idx) => {
        const optBtn = document.createElement('button');
        optBtn.type = 'button';
        const isSel = idx === selectEl.selectedIndex;
        optBtn.className = `itutor-select-option${isSel ? ' is-selected' : ''}`;
        optBtn.setAttribute('role', 'option');
        optBtn.setAttribute('aria-selected', isSel ? 'true' : 'false');
        optBtn.disabled = opt.disabled || Boolean(opt.closest('optgroup')?.disabled);

        const textEl = document.createElement('span');
        textEl.textContent = opt.textContent.trim();
        optBtn.appendChild(textEl);

        if (isSel) {
          const checkEl = document.createElement('span');
          checkEl.className = 'itutor-opt-check';
          checkEl.textContent = '✓';
          optBtn.appendChild(checkEl);
        }

        optBtn.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (optBtn.disabled) return;
          selectEl.selectedIndex = idx;
          selectEl.value = opt.value;
          labelSpan.textContent = getSelectedText();
          trigger.classList.remove('is-field-invalid');
          closeActiveInAppPopover();
          trigger.focus();
          selectEl.dispatchEvent(new Event('change', { bubbles: true }));
        });

        pop.appendChild(optBtn);
      });

      document.body.appendChild(pop);
      activeFloatingPopover = pop;
      positionFloatingPopover(pop, trigger, 210, 256);

      const selItem = pop.querySelector('.itutor-select-option.is-selected:not(:disabled)') || pop.querySelector('.itutor-select-option:not(:disabled)');
      selItem?.scrollIntoView({ block: 'nearest' });
      selItem?.focus({ preventScroll: true });
      pop.addEventListener('keydown', (event) => {
        const options = Array.from(pop.querySelectorAll('.itutor-select-option:not(:disabled)'));
        if (!options.length) return;
        const current = options.indexOf(document.activeElement);
        let next = current;
        if (event.key === 'ArrowDown') next = Math.min(current + 1, options.length - 1);
        else if (event.key === 'ArrowUp') next = Math.max(current - 1, 0);
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = options.length - 1;
        else if (event.key === 'Tab') { closeActiveInAppPopover(); trigger.focus(); return; }
        else return;
        event.preventDefault();
        options[next]?.focus();
      });
    });
  });

  // 2. Replace every native <input type="date"> with an in-app calendar card
  const MONTH_NAMES = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December'
  ];

  root.querySelectorAll('input[type="date"]').forEach((dateInput) => {
    dateInput.type = 'text';
    dateInput.readOnly = true;
    dateInput.inputMode = 'none';
    dateInput.autocomplete = 'off';
    dateInput.classList.add('itutor-date-trigger');
    dateInput.setAttribute('aria-haspopup', 'dialog');
    dateInput.setAttribute('aria-expanded', 'false');
    dateInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        dateInput.click();
      }
    });
    if (!dateInput.placeholder) dateInput.placeholder = 'YYYY-MM-DD';

    dateInput.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();

      if (activeFloatingTrigger === dateInput) {
        closeActiveInAppPopover();
        return;
      }

      closeActiveInAppPopover();
      dateInput.classList.add('is-open');
      dateInput.setAttribute('aria-expanded', 'true');
      activeFloatingTrigger = dateInput;

      const parseISO = (str) => {
        const m = String(str || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) return new Date();
        return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      };

      const curDate = parseISO(dateInput.value);
      let viewYear = curDate.getFullYear();
      let viewMonth = curDate.getMonth();

      const cal = document.createElement('div');
      cal.className = 'itutor-calendar-popover';
      cal.setAttribute('role', 'dialog');
      cal.setAttribute('aria-label', 'Choose date');

      const renderCalendarGrid = () => {
        const firstDay = new Date(viewYear, viewMonth, 1).getDay();
        const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
        const pad2 = (n) => String(n).padStart(2, '0');
        const selectedVal = dateInput.value;

        let cells = '';
        for (let i = 0; i < firstDay; i += 1) {
          cells += `<span class="itutor-cal-day is-muted"></span>`;
        }
        for (let d = 1; d <= daysInMonth; d += 1) {
          const iso = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(d)}`;
          cells += `<button type="button" class="itutor-cal-day ${
            selectedVal === iso ? 'is-selected' : ''
          }" data-pick-iso="${iso}" aria-label="${MONTH_NAMES[viewMonth]} ${d}, ${viewYear}">${d}</button>`;
        }

        cal.innerHTML = `
          <div class="itutor-cal-head">
            <button type="button" class="itutor-cal-nav-btn" data-cal-prev="1" aria-label="Previous month">‹</button>
            <span class="itutor-cal-title">${MONTH_NAMES[viewMonth]} ${viewYear}</span>
            <button type="button" class="itutor-cal-nav-btn" data-cal-next="1" aria-label="Next month">›</button>
          </div>
          <div class="itutor-cal-weekdays">
            <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
          </div>
          <div class="itutor-cal-days">${cells}</div>
          <div style="display:flex;justify-content:space-between;gap:0.4rem;padding-top:0.2rem;">
            <button type="button" class="outline-btn" style="padding:0.32rem 0.65rem;font-size:0.74rem;" data-cal-today="1">Today</button>
            <button type="button" class="outline-btn" style="padding:0.32rem 0.65rem;font-size:0.74rem;" data-cal-close="1">Done</button>
          </div>
        `;

        cal.querySelector('[data-cal-prev]')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          viewMonth -= 1;
          if (viewMonth < 0) {
            viewMonth = 11;
            viewYear -= 1;
          }
          renderCalendarGrid();
          cal.querySelector('[data-cal-prev]')?.focus();
        });

        cal.querySelector('[data-cal-next]')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          viewMonth += 1;
          if (viewMonth > 11) {
            viewMonth = 0;
            viewYear += 1;
          }
          renderCalendarGrid();
          cal.querySelector('[data-cal-next]')?.focus();
        });

        cal.querySelector('[data-cal-today]')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const now = new Date();
          const iso = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
          dateInput.value = iso;
          dateInput.classList.remove('is-field-invalid');
          closeActiveInAppPopover();
          dateInput.focus();
          dateInput.dispatchEvent(new Event('change', { bubbles: true }));
        });

        cal.querySelector('[data-cal-close]')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          closeActiveInAppPopover();
          dateInput.focus();
        });

        cal.querySelectorAll('[data-pick-iso]').forEach((dayBtn) => {
          dayBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            dateInput.value = dayBtn.getAttribute('data-pick-iso') || '';
            dateInput.classList.remove('is-field-invalid');
            closeActiveInAppPopover();
            dateInput.focus();
            dateInput.dispatchEvent(new Event('change', { bubbles: true }));
          });
        });
      };

      renderCalendarGrid();
      document.body.appendChild(cal);
      activeFloatingPopover = cal;
      positionFloatingPopover(cal, dateInput, 290, 340);
      (cal.querySelector('.itutor-cal-day.is-selected') || cal.querySelector('[data-cal-prev]'))?.focus({ preventScroll: true });
    });
  });

  // 3. Replace browser native HTML5 validation bubbles with clean in-app validation
  root.querySelectorAll('form').forEach((formEl) => {
    if (formEl.dataset.itutorValidated === '1') return;
    formEl.dataset.itutorValidated = '1';
    formEl.noValidate = true;
    formEl.setAttribute('autocomplete', 'off');

    formEl.querySelectorAll('input[type="email"]').forEach((em) => {
      em.type = 'text';
      em.inputMode = 'email';
      em.autocapitalize = 'none';
      em.autocorrect = 'off';
    });

    formEl.addEventListener(
      'submit',
      (e) => {
        let firstInvalid = null;
        let invalidLabel = '';
        formEl.querySelectorAll('[required]').forEach((field) => {
          const val = String(field.value || '').trim();
          const proxyBtn =
            field.tagName === 'SELECT' ? field.nextElementSibling?.querySelector('.itutor-select-trigger') : null;
          if (!val) {
            (proxyBtn || field).classList.add('is-field-invalid');
            if (!firstInvalid) {
              firstInvalid = proxyBtn || field;
              invalidLabel = field.getAttribute('placeholder') || field.getAttribute('name') || 'required field';
            }
          } else {
            (proxyBtn || field).classList.remove('is-field-invalid');
          }
        });

        if (firstInvalid) {
          e.preventDefault();
          e.stopImmediatePropagation();
          firstInvalid.focus?.();
          showToast(`Please complete: ${invalidLabel}`);
        }
      },
      true
    );

    formEl.querySelectorAll('input, textarea').forEach((inp) => {
      inp.addEventListener('input', () => inp.classList.remove('is-field-invalid'));
    });
  });
}

/* Global listeners to close open ⋯ menus & custom in-app popovers cleanly */
document.addEventListener('click', (e) => {
  const actionMenu = e.target.closest('.secondary-actions');
  document.querySelectorAll('.secondary-actions[open]').forEach((menu) => {
    if (menu !== actionMenu || e.target.closest('.secondary-actions-list button')) menu.open = false;
  });
  if (!e.target.closest('.row-more-menu')) {
    document.querySelectorAll('.row-more-menu[open]').forEach((el) => {
      el.open = false;
    });
  }
  if (
    activeFloatingPopover &&
    !activeFloatingPopover.contains(e.target) &&
    (!activeFloatingTrigger || !activeFloatingTrigger.contains(e.target))
  ) {
    closeActiveInAppPopover();
  }
});

window.addEventListener(
  'scroll',
  (e) => {
    if (activeFloatingPopover && !activeFloatingPopover.contains(e.target)) {
      closeActiveInAppPopover();
    }
  },
  true
);

window.addEventListener('resize', () => {
  if (activeFloatingPopover) closeActiveInAppPopover();
  const chatMenu = document.querySelector('.chat-room-more-menu[open]');
  if (chatMenu) positionChatRoomMenu(chatMenu);
  positionNavHighlights();
});

// The drawer is a modal surface: do not let touch or wheel movement on its
// backdrop scroll the page still shown underneath it.
const blockDrawerBackdropScroll = (event) => {
  if (!ui.mobileDrawerOpen) return;
  if (event.target === document.getElementById('mobile-drawer-backdrop')) event.preventDefault();
};
document.addEventListener('touchmove', blockDrawerBackdropScroll, { passive: false });
document.addEventListener('wheel', blockDrawerBackdropScroll, { passive: false });

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const menu = e.target.closest?.('.secondary-actions[open]');
    if (menu) { menu.open = false; menu.querySelector('summary')?.focus(); }
  }
  if (e.key === 'Escape' && activeFloatingPopover) {
    const trigger = activeFloatingTrigger;
    closeActiveInAppPopover();
    trigger?.focus();
  }
});

/* ==========================================================================
   BOOT SEQUENCE
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
  });

  document.addEventListener('pointerdown', unlockNotificationAudio, { passive: true });
  document.addEventListener('keydown', unlockNotificationAudio);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && ui.mobileDrawerOpen) {
      setMobileDrawerState(false);
      document.getElementById('btn-open-mobile-drawer')?.focus();
    }
  });
  const device = getPushDevice();
  if (device && device.userId !== sessionState.currentUserId) {
    void disableClosedAppNotifications().catch(() => {});
  }
  const trackMessages = createMessageTracker();
  let alertTimer;
  const openAlertChat = (roomId) => {
    if (!getActiveUser() || getActiveUser().role === 'visitor') return;
    ui.view = 'messages';
    if (roomId) ui.selectedRoomId = roomId;
    ui.mobileChatThreadOpen = true;
    document.getElementById('message-alert')?.remove();
    renderApp();
  };
  if (!isNativeApp()) navigator.serviceWorker?.addEventListener('message', (event) => {
    if (event.data?.type === 'OPEN_MESSAGES') openAlertChat();
    if (event.data?.type === 'itutor-call-offer') window.dispatchEvent(new CustomEvent('itutor:call-offer-poke'));
  });
  if (new URLSearchParams(location.search).get('view') === 'messages') ui.view = 'messages';
  window.addEventListener('itutor:session-expired', async () => {
    sessionState = loadSession();
    vaultState = await clearPrivateWorkspace(vaultState, { preserveOutbox: loadOutbox().length > 0 });
    personalState = loadPersonal();
    ui.showAuthPortal = true;
    ui.authTab = 'signin';
    ui.authError = 'Your secure session expired. Please sign in again.';
    ui.authSuccess = '';
    renderApp({ preserveScroll: false });
  });

  window.addEventListener('itutor:synced', (event) => {
    const snapshot = event.detail;
    const user = getActiveUser();
    const userId = user && user.role !== 'visitor' ? user.id : null;
    const visibleRooms = getVisibleRooms(user, snapshot);
    const mutedRoomIds = new Set(visibleRooms.filter((room) => isRoomMutedForUser(room, userId)).map((room) => room.id));
    const trackedIncoming = trackMessages(userId, snapshot.messages || [], new Set(visibleRooms.map((room) => room.id)));
    const incoming = trackedIncoming.filter((message) => !mutedRoomIds.has(message.room_id));
    const settings = getAlertSettings(userId);
    if (!incoming.length || !settings.enabled) return;
    const latest = incoming[incoming.length - 1];
    if (settings.sound && !(document.hidden && getPushDevice()?.userId === userId)) playNotificationSound();
    if (document.hidden && settings.browser && getPushDevice()?.userId !== userId) void showBrowserMessageAlert(incoming.length);
    document.getElementById('message-alert')?.remove();
    const alert = document.createElement('div');
    alert.id = 'message-alert';
    alert.dataset.account = userId;
    alert.className = 'message-notification';
    alert.setAttribute('role', 'status');
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'message-notification-open';
    open.textContent = incoming.length > 1 ? `${incoming.length} new messages · Open chats` : `New message from ${latest.sender_name || 'a member'} · Open chat`;
    const alertUserId = userId;
    open.onclick = () => {
      if (getActiveUser()?.id === alertUserId) {
        vaultState = loadVault();
        openAlertChat(latest.room_id);
      } else alert.remove();
    };
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.textContent = '×';
    dismiss.setAttribute('aria-label', 'Dismiss notification');
    dismiss.onclick = () => alert.remove();
    alert.append(open, dismiss);
    document.body.append(alert);
    clearTimeout(alertTimer);
    alertTimer = setTimeout(() => alert.remove(), 7000);
  });

  applyTheme();
  const updateChatViewport = () => {
    const height = window.visualViewport?.height || window.innerHeight;
    if (height) document.documentElement.style.setProperty('--chat-viewport-height', `${Math.round(height)}px`);
  };
  updateChatViewport();
  window.addEventListener('resize', updateChatViewport, { passive: true });
  window.visualViewport?.addEventListener('resize', updateChatViewport, { passive: true });
  const rootEl = document.getElementById('app');
  if (!rootEl) return;

  if (!isNativeApp() && 'serviceWorker' in navigator) {
    let swRefreshed = false;
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !swRefreshed) {
        swRefreshed = true;
        window.location.reload();
      }
    });
    navigator.serviceWorker
      .register('/sw.js?v=43', { updateViaCache: 'none' })
      .then((reg) => reg.update().catch(() => {}))
      .catch(() => {});
  }

  const refreshPresenceBadgesInPlace = () => {
    if (ui.showAuthPortal || ui.view !== 'messages' || document.hidden) return;
    const user = getActiveUser();
    if (!user || user.role === 'visitor') return;
    const rooms = getVisibleRooms(user);
    const activeRoom = getActiveRoom(user);
    if (!activeRoom) return;
    const activeMeta = getRoomDisplayMeta(activeRoom, user);
    const headerTitleEl = document.getElementById('chat-header-title');
    if (headerTitleEl) headerTitleEl.textContent = activeMeta?.title || activeRoom.name || 'Chat';
    const headerPresEl = document.getElementById('chat-header-presence');
    if (headerPresEl) {
      updateRenderedMarkup(headerPresEl, renderActiveRoomHeaderSubtitleHTML(activeRoom, activeMeta));
    }
    const headerAvatarEl = document.getElementById('chat-header-avatar-slot');
    if (headerAvatarEl) {
      updateRenderedMarkup(headerAvatarEl, renderRoomAvatarWithPresenceHTML(activeRoom, activeMeta, 46));
    }
    const roomListContainer = document.getElementById('chat-room-list-items');
    if (roomListContainer && rooms.length && updateRenderedMarkup(roomListContainer, renderRoomListButtonsHTML(rooms, activeRoom, user))) {
      applyRoomListFilter();
      roomListContainer.querySelectorAll('[data-room-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.selectedRoomId = btn.getAttribute('data-room-id');
          ui.mobileChatThreadOpen = true;
          ui.mobileSearchOpen = false;
          ui.editingMessageId = null;
          renderApp();
          if (window.innerWidth <= 920) {
            requestAnimationFrame(() => document.getElementById('chat-header-title')?.focus({ preventScroll: true }));
          }
        });
      });
    }
  };

  let backgroundSyncRunning = false;
  const runLiveBackgroundSync = async (forcePresence = false) => {
    if (backgroundSyncRunning) return;
    if (isOfflineActive() || document.getElementById('splash-screen')) return;
    backgroundSyncRunning = true;
    try {
      const syncUserId = getActiveUser()?.id;
      const res = await syncWithServer({ simulateOffline: false, forcePresence });
      const activeUser = getActiveUser();
      if (['synced', 'pending'].includes(res.status) && res.vault && activeUser && activeUser.id === syncUserId && activeUser.role !== 'visitor' && !ui.showAuthPortal && !document.hidden) {
        void acknowledgeDeliveries(activeUser.id, res.vault.messages);
      }
      // Compare against current state; a send may have updated it during the request.
      const prevSig = getVaultSyncSignature(vaultState);
      if (!res.vault) return;
      const nextSig = getVaultSyncSignature(res.vault);
      if (nextSig === prevSig) {
        refreshPresenceBadgesInPlace();
        return;
      }

      vaultState = res.vault;
      if (ui.showAuthPortal) return;

      const activeEl = document.activeElement;
      const isTypingInField =
        activeEl &&
        (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT');

      if (ui.view === 'messages' && activeEl && activeEl.id === 'chat-text-input') {
        updateActiveViewWithoutDroppingInput();
      } else if (!isTypingInField && !activeFloatingPopover && !ui.editingMessageId) {
        renderApp({ preserveScroll: true });
      } else {
        refreshPresenceBadgesInPlace();
      }
    } finally {
      backgroundSyncRunning = false;
    }
  };

  void initializeNativeApp({
    onResume: () => {
      runLiveBackgroundSync(true);
      void refreshNativeNotifications(getActiveUser()).catch(() => {});
    },
    onBack: (minimize) => {
      if (ui.mobileChatThreadOpen && ui.view === 'messages') {
        ui.mobileChatThreadOpen = false;
        renderApp();
        requestAnimationFrame(() => document.querySelector('.messages-page-heading h1')?.focus({ preventScroll: true }));
      } else if (ui.view !== 'overview' && !ui.showAuthPortal) {
        ui.view = 'overview';
        renderApp();
      } else {
        minimize();
      }
    }
  }).catch(() => {});

  void refreshNativeNotifications(getActiveUser()).catch(() => {});
  window.addEventListener('itutor:call-offer-poke', () => {
    runLiveBackgroundSync(true);
  });
  window.addEventListener('online', () => {
    void refreshNativeNotifications(getActiveUser()).catch(() => {});
    runLiveBackgroundSync(true);
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      runLiveBackgroundSync(true);
      if (attendanceScreenIsActive()) {
        void refreshAttendanceStatus();
        const state = qrAttendanceState(getActiveUser());
        if (isStaff(getActiveUser()) && state.activeSessionId) void refreshAttendanceChallenge(state.activeSessionId);
        updateAttendanceCountdown();
      }
    }
  });

  window.addEventListener('focus', () => {
    runLiveBackgroundSync(false);
  });

  // Avoid continuous polling when the page is hidden, and reduce phone workload.
  let lastBgPollAt = Date.now();
  setInterval(() => {
    if (document.hidden || ui.showAuthPortal || !getActiveUser() || getActiveUser().role === 'visitor') return;
    const intervalMs = ui.view === 'messages' ? 5000 : 15000;
    if (Date.now() - lastBgPollAt >= intervalMs) {
      lastBgPollAt = Date.now();
      if (ui.view === 'messages' && !document.hidden) { readReceiptController.scan(); void readReceiptController.poll(); }
      runLiveBackgroundSync();
    }
  }, 1000);

  runAnimatedSplash(rootEl, () => {
    renderApp();
  });
});

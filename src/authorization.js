import { sanitizeProfile, authError } from './authService.js';

const MANAGER_ROLES = new Set(['admin', 'admissions']);
const STAFF_ROLES = new Set(['admin', 'admissions', 'teacher']);
const STAFF_CONTENT_ACTIONS = new Set([
  'CREATE_ASSIGNMENT', 'UPSERT_ASSIGNMENT', 'DELETE_ASSIGNMENT', 'GRADE_SUBMISSION', 'DELETE_SUBMISSION',
  'LOG_ATTENDANCE', 'UPSERT_ATTENDANCE', 'DELETE_ATTENDANCE',
  'ADD_STUDY_NOTE', 'UPSERT_STUDY_NOTE', 'DELETE_STUDY_NOTE',
  'UPSERT_QUIZ', 'DELETE_QUIZ', 'UPSERT_FLASHCARD', 'DELETE_FLASHCARD',
  'SEND_BROADCAST', 'UPSERT_BROADCAST', 'DELETE_BROADCAST'
]);
const MANAGER_ACTIONS = new Set([
  'DELETE_ACCOUNT', 'UPSERT_ENQUIRY', 'DELETE_ENQUIRY', 'UPDATE_TUITION_INFO'
]);
const TEACHER_SUBJECT_ACTIONS = new Set([
  'CREATE_ASSIGNMENT', 'UPSERT_ASSIGNMENT', 'DELETE_ASSIGNMENT', 'GRADE_SUBMISSION', 'DELETE_SUBMISSION',
  'LOG_ATTENDANCE', 'UPSERT_ATTENDANCE', 'DELETE_ATTENDANCE',
  'ADD_STUDY_NOTE', 'UPSERT_STUDY_NOTE', 'DELETE_STUDY_NOTE',
  'UPSERT_QUIZ', 'DELETE_QUIZ', 'UPSERT_FLASHCARD', 'DELETE_FLASHCARD'
]);

const normalize = (value) => String(value || '').trim().toLowerCase();
const DIRECTORY_ROLES = new Set(['student', 'parent', 'teacher', 'admissions', 'admin']);

function sanitizeDirectoryProfile(profile) {
  if (!profile || !String(profile.id || '').trim() || !DIRECTORY_ROLES.has(profile.role) || profile.status !== 'active') return null;
  return {
    id: String(profile.id || ''),
    name: String(profile.name || 'Unnamed account'),
    role: profile.role,
    status: 'active',
    avatar: typeof profile.avatar === 'string' ? profile.avatar : '',
    ...(profile.last_seen_at ? { last_seen_at: String(profile.last_seen_at) } : {})
  };
}

const subjectMatches = (profile, subject) => {
  const wanted = normalize(subject);
  const subjects = profile?.subjects || [];
  return !wanted || subjects.some((item) => ['all subjects', wanted].includes(normalize(item)));
};

export function canAccessRoom(actor, room) {
  if (!actor || !room) return false;
  if (Array.isArray(room.left_user_ids) && room.left_user_ids.map(String).includes(String(actor.id))) return false;
  if (MANAGER_ROLES.has(actor.role)) return true;
  const member = Array.isArray(room.participant_ids) && room.participant_ids.includes(actor.id);
  if (actor.role === 'parent') return member && room.room_type !== 'group';
  if (room.room_type === 'group') return member || subjectMatches(actor, room.subject) || ['general', 'all subjects'].includes(normalize(room.subject));
  return member;
}

function actionSubject(type, payload, snapshot) {
  if (payload.subject) return payload.subject;
  const byId = (rows = []) => rows.find((row) => row.id === payload.id);
  if (type === 'DELETE_ASSIGNMENT') return byId(snapshot.assignments)?.subject;
  if (['GRADE_SUBMISSION', 'DELETE_SUBMISSION'].includes(type)) {
    const submission = byId(snapshot.submissions);
    return (snapshot.assignments || []).find((assignment) => assignment.id === submission?.assignment_id)?.subject;
  }
  if (type === 'DELETE_ATTENDANCE') return byId(snapshot.attendance)?.subject;
  if (type === 'DELETE_STUDY_NOTE') return byId(snapshot.notes)?.subject;
  if (type === 'DELETE_QUIZ') return byId(snapshot.quizzes)?.subject;
  if (type === 'DELETE_FLASHCARD') return byId(snapshot.flashcards)?.subject;
  return '';
}

function existingContentSubject(type, payload, snapshot) {
  const collections = [
    [['CREATE_ASSIGNMENT', 'UPSERT_ASSIGNMENT'], snapshot.assignments],
    [['LOG_ATTENDANCE', 'UPSERT_ATTENDANCE'], snapshot.attendance],
    [['ADD_STUDY_NOTE', 'UPSERT_STUDY_NOTE'], snapshot.notes],
    [['UPSERT_QUIZ'], snapshot.quizzes],
    [['UPSERT_FLASHCARD'], snapshot.flashcards]
  ];
  for (const [types, rows] of collections) {
    if (types.includes(type)) return (rows || []).find((row) => row.id === payload.id)?.subject || '';
  }
  return '';
}

function safeSelfProfilePayload(actor, payload) {
  return {
    id: actor.id,
    name: payload.name ?? actor.name,
    role: actor.role,
    subtitle: actor.subtitle ?? '',
    grade: actor.grade ?? '',
    email: payload.email ?? actor.email ?? '',
    phone: payload.phone ?? actor.phone ?? '',
    status: actor.status,
    subjects: actor.subjects || [],
    selected_plan: actor.selected_plan || '',
    linked_student_id: actor.linked_student_id || '',
    notes: actor.notes || '',
    avatar: payload.avatar ?? actor.avatar ?? '',
    subject_notes: actor.subject_notes || {},
    ...(payload.avatarAttachment ? { avatarAttachment: payload.avatarAttachment } : {})
  };
}

export function authorizeActions(actor, actions, snapshot = {}) {
  if (!actor || actor.status !== 'active') throw authError(401, 'Sign in again to sync changes.');
  if (!Array.isArray(actions) || actions.length > 100) throw authError(400, 'Invalid sync batch.');

  return actions.map((action) => {
    const type = String(action?.type || '');
    const payload = action?.payload || {};
    if (!type) throw authError(400, 'Invalid sync action.');

    if (type === 'UPSERT_ACCOUNT') {
      if (MANAGER_ROLES.has(actor.role)) {
        const existing = (snapshot.profiles || []).find((profile) => profile.id === payload.id);
        if (
          actor.role === 'admissions' &&
          ['admin', 'admissions'].includes(existing?.role || payload.role)
        ) {
          throw authError(403, 'Only an administrator can manage privileged staff accounts.');
        }
        const safe = { ...payload };
        delete safe.pin;
        delete safe.pin_hash;
        delete safe.password;
        return { ...action, payload: safe };
      }
      if (payload.id !== actor.id) throw authError(403, 'You cannot change another account.');
      return { ...action, payload: safeSelfProfilePayload(actor, payload) };
    }

    if (MANAGER_ACTIONS.has(type)) {
      if (!MANAGER_ROLES.has(actor.role)) throw authError(403, 'This action is restricted to Admissions or Admin.');
      if (type === 'DELETE_ACCOUNT' && actor.role === 'admissions') {
        const existing = (snapshot.profiles || []).find((profile) => profile.id === payload.id);
        if (['admin', 'admissions'].includes(existing?.role)) {
          throw authError(403, 'Only an administrator can delete privileged staff accounts.');
        }
      }
      return action;
    }

    if (STAFF_CONTENT_ACTIONS.has(type)) {
      if (!STAFF_ROLES.has(actor.role)) throw authError(403, 'This action is restricted to staff.');
      if (['LOG_ATTENDANCE', 'UPSERT_ATTENDANCE', 'DELETE_ATTENDANCE'].includes(type)) {
        const existing = (snapshot.attendance || []).find((item) => item.id === payload.id);
        if (existing?.source === 'qr') {
          throw authError(403, 'QR-verified attendance can only be changed through the physical-presence verifier.');
        }
      }
      if (actor.role === 'teacher') {
        const subject = actionSubject(type, payload, snapshot);
        const previousSubject = existingContentSubject(type, payload, snapshot);
        if (
          TEACHER_SUBJECT_ACTIONS.has(type) &&
          (!subject || !subjectMatches(actor, subject) || (previousSubject && !subjectMatches(actor, previousSubject)))
        ) {
          throw authError(403, 'Teachers can only change content for their assigned subjects.');
        }
        const safe = { ...payload };
        if (['CREATE_ASSIGNMENT', 'UPSERT_ASSIGNMENT'].includes(type)) {
          safe.teacher_id = actor.id;
          safe.teacher_name = actor.name;
        }
        if (['LOG_ATTENDANCE', 'UPSERT_ATTENDANCE'].includes(type)) safe.teacher_name = actor.name;
        if (['ADD_STUDY_NOTE', 'UPSERT_STUDY_NOTE'].includes(type)) {
          safe.author_id = actor.id;
          safe.author_name = actor.name;
        }
        if (['SEND_BROADCAST', 'UPSERT_BROADCAST'].includes(type)) {
          safe.author_name = `${actor.name} (teacher)`;
          safe.author_role = 'teacher';
        }
        return { ...action, payload: safe };
      }
      return action;
    }

    if (['ADD_TIMETABLE', 'UPSERT_TIMETABLE'].includes(type)) {
      const existing = (snapshot.timetables || []).find((row) => row.id === payload.id);
      if (STAFF_ROLES.has(actor.role)) {
        if (
          actor.role === 'teacher' &&
          (!payload.subject || !subjectMatches(actor, payload.subject) || (existing && !subjectMatches(actor, existing.subject)))
        ) {
          throw authError(403, 'Teachers can only change timetables for their assigned subjects.');
        }
        const safe = actor.role === 'teacher' ? { ...payload, teacher_name: actor.name } : payload;
        return { ...action, payload: safe };
      }
      if (
        actor.role === 'student' && payload.owner_id === actor.id && !payload.is_official &&
        (!existing || (existing.owner_id === actor.id && !existing.is_official))
      ) return action;
      throw authError(403, 'You can only save your own personal timetable items.');
    }

    if (type === 'DELETE_TIMETABLE') {
      const item = (snapshot.timetables || []).find((row) => row.id === payload.id);
      if (STAFF_ROLES.has(actor.role)) {
        if (actor.role === 'teacher' && !subjectMatches(actor, item?.subject)) {
          throw authError(403, 'Teachers can only change timetables for their assigned subjects.');
        }
        return action;
      }
      if (actor.role === 'student' && item?.owner_id === actor.id && !item.is_official) return action;
      throw authError(403, 'You cannot delete this timetable item.');
    }

    if (['SUBMIT_ASSIGNMENT', 'UPSERT_SUBMISSION'].includes(type)) {
      const existing = (snapshot.submissions || []).find((item) => item.id === payload.id);
      const assignment = (snapshot.assignments || []).find((item) => item.id === payload.assignment_id);
      if (
        payload.student_id !== actor.id || actor.role !== 'student' ||
        (existing && existing.student_id !== actor.id) ||
        !assignment || !subjectMatches(actor, assignment.subject)
      ) {
        throw authError(403, 'Students can only submit their own assigned work.');
      }
      return action;
    }

    if (['CREATE_STUDY_GROUP', 'UPSERT_ROOM'].includes(type)) {
      const participantIds = Array.isArray(payload.participant_ids) ? payload.participant_ids : [];
      const existing = (snapshot.rooms || []).find((room) => room.id === payload.id);
      const safeRoomPayload = {
        ...payload,
        left_user_ids: Array.isArray(existing?.left_user_ids) ? existing.left_user_ids : [],
        muted_user_ids: Array.isArray(existing?.muted_user_ids) ? existing.muted_user_ids : []
      };
      if (MANAGER_ROLES.has(actor.role)) {
        return {
          ...action,
          payload: {
            ...safeRoomPayload,
            created_by_id: existing?.created_by_id || payload.created_by_id || actor.id,
            created_by_name: existing?.created_by_name || payload.created_by_name || actor.name
          }
        };
      }
      if (
        !participantIds.includes(actor.id) ||
        (existing && (existing.created_by_id !== actor.id || !canAccessRoom(actor, existing)))
      ) {
        throw authError(403, 'Only the conversation creator can change this conversation.');
      }
      if (actor.role === 'teacher' && payload.subject && !subjectMatches(actor, payload.subject)) {
        throw authError(403, 'Teachers can only create groups for their assigned subjects.');
      }
      return {
        ...action,
        payload: { ...safeRoomPayload, created_by_id: actor.id, created_by_name: actor.name }
      };
    }

    if (type === 'DELETE_ROOM') {
      if (MANAGER_ROLES.has(actor.role)) return action;
      const room = (snapshot.rooms || []).find((item) => item.id === payload.id);
      if (room?.created_by_id === actor.id) return action;
      throw authError(403, 'Only the conversation creator can delete this conversation.');
    }

    if (type === 'MUTE_ROOM' || type === 'LEAVE_ROOM') {
      const room = (snapshot.rooms || []).find((item) => item.id === payload.id);
      if (!room || !canAccessRoom(actor, room)) {
        throw authError(403, 'You cannot change this conversation.');
      }
      if (type === 'LEAVE_ROOM' && room.room_type !== 'group') {
        throw authError(403, 'Only group conversations can be left.');
      }
      const field = type === 'MUTE_ROOM' ? 'muted_user_ids' : 'left_user_ids';
      const ids = new Set(Array.isArray(room[field]) ? room[field].map(String) : []);
      const muted = type === 'MUTE_ROOM' && payload.muted === true;
      if (type === 'MUTE_ROOM') {
        if (muted) ids.add(String(actor.id));
        else ids.delete(String(actor.id));
      } else {
        ids.add(String(actor.id));
      }
      return {
        ...action,
        payload: {
          id: room.id,
          user_id: actor.id,
          ...(type === 'MUTE_ROOM' ? { muted, muted_user_ids: [...ids] } : { left_user_ids: [...ids] })
        }
      };
    }

    if (['SEND_MESSAGE', 'UPSERT_MESSAGE'].includes(type)) {
      const room = (snapshot.rooms || []).find((item) => item.id === payload.room_id);
      const existing = (snapshot.messages || []).find((item) => item.id === payload.id);
      if (
        payload.sender_id !== actor.id || !canAccessRoom(actor, room) ||
        (existing && existing.sender_id !== actor.id)
      ) {
        throw authError(403, 'You cannot send as another account or into this conversation.');
      }
      return {
        ...action,
        payload: { ...payload, sender_id: actor.id, sender_name: actor.name, sender_role: actor.role }
      };
    }

    if (type === 'DELETE_MESSAGE') {
      const message = (snapshot.messages || []).find((item) => item.id === payload.id);
      if (MANAGER_ROLES.has(actor.role) || message?.sender_id === actor.id) return action;
      throw authError(403, 'You can only delete your own messages.');
    }

    throw authError(403, `The action ${type} is not allowed for this account.`);
  });
}

function visibleSubjects(actor) {
  return new Set((actor?.subjects || []).map(normalize).filter(Boolean));
}

function matchesVisibleSubject(actor, item) {
  if (MANAGER_ROLES.has(actor.role)) return true;
  const subjects = visibleSubjects(actor);
  if (subjects.has('all subjects') || !item?.subject) return true;
  return subjects.has(normalize(item.subject));
}

export function filterSnapshotForActor(snapshot, actor) {
  const base = {
    backend: snapshot.backend,
    syncedAt: snapshot.syncedAt,
    tuitionInfo: snapshot.tuitionInfo,
    profiles: [], directoryProfiles: [], timetables: [], assignments: [], submissions: [], attendance: [], notes: [], quizzes: [],
    flashcards: [], rooms: [], messages: [], broadcasts: [], enquiries: [],
    callSignals: []
  };
  if (!actor) return base;

  const manager = MANAGER_ROLES.has(actor.role);
  const staff = STAFF_ROLES.has(actor.role);
  const linkedStudentId = actor.role === 'parent' ? actor.linked_student_id : '';
  const learnerId = actor.role === 'student' ? actor.id : linkedStudentId;

  let rooms = (snapshot.rooms || []).filter((room) => canAccessRoom(actor, room));
  const roomIds = new Set(rooms.map((room) => room.id));

  let profiles = snapshot.profiles || [];
  if (!manager) {
    const participantIds = new Set(rooms.flatMap((room) => room.participant_ids || []));
    profiles = profiles.filter((profile) => {
      if (profile.id === actor.id || profile.id === linkedStudentId || participantIds.has(profile.id)) return true;
      if (staff && profile.role === 'student' && (profile.subjects || []).some((subject) => matchesVisibleSubject(actor, { subject }))) return true;
      return ['teacher', 'admissions', 'admin'].includes(profile.role);
    });
  }

  const assignments = (snapshot.assignments || []).filter((item) => manager || matchesVisibleSubject(actor, item));
  const assignmentIds = new Set(assignments.map((item) => item.id));
  const submissions = (snapshot.submissions || []).filter((item) => {
    if (manager) return true;
    if (actor.role === 'teacher') return assignmentIds.has(item.assignment_id);
    return item.student_id === learnerId;
  });
  const attendance = (snapshot.attendance || []).filter((item) => {
    if (manager) return true;
    if (actor.role === 'teacher') return matchesVisibleSubject(actor, item);
    return item.student_id === learnerId;
  });

  return {
    ...base,
    profiles: profiles.map((profile) =>
      sanitizeProfile(profile, { includePrivate: manager || profile.id === actor.id })
    ),
    directoryProfiles: actor.role === 'visitor'
      ? []
      : (snapshot.profiles || [])
          .filter((profile) => String(profile.id) !== String(actor.id))
          .map(sanitizeDirectoryProfile)
          .filter(Boolean),
    callSignals: (Array.isArray(snapshot.callSignals) ? snapshot.callSignals : [])
      .filter((s) => s && s.to_user === actor.id && Date.parse(s.created_at || '') >= Date.now() - 60_000),
    timetables: (snapshot.timetables || []).filter((item) => manager || item.owner_id === actor.id || matchesVisibleSubject(actor, item)),
    assignments,
    submissions,
    attendance,
    notes: (snapshot.notes || []).filter((item) => manager || matchesVisibleSubject(actor, item)),
    quizzes: (snapshot.quizzes || []).filter((item) => manager || matchesVisibleSubject(actor, item)),
    flashcards: (snapshot.flashcards || []).filter((item) => manager || matchesVisibleSubject(actor, item)),
    rooms: rooms.map((room) => {
      const mutedForActor = Array.isArray(room.muted_user_ids) && room.muted_user_ids.map(String).includes(String(actor.id));
      return {
        ...room,
        muted_for_actor: mutedForActor,
        muted_user_ids: mutedForActor ? [String(actor.id)] : [],
        left_user_ids: Array.isArray(room.left_user_ids) ? room.left_user_ids : []
      };
    }),
    messages: (snapshot.messages || []).filter((message) => roomIds.has(message.room_id)),
    broadcasts: snapshot.broadcasts || [],
    enquiries: manager ? snapshot.enquiries || [] : []
  };
}

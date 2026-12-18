import test from 'node:test';
import assert from 'node:assert/strict';
import { authorizeActions, canAccessRoom, filterSnapshotForActor } from '../src/authorization.js';

const student = { id: 'student-1', name: 'Student One', role: 'student', status: 'active', subjects: ['Mathematics'], email: 'one@example.com', pin: 'never-return', pin_hash: 'never-return' };
const other = { id: 'student-2', name: 'Student Two', role: 'student', status: 'active', subjects: ['English'], email: 'two@example.com', phone: '70000000', notes: 'private', pin: 'secret' };
const teacher = { id: 'teacher-1', name: 'Teacher', role: 'teacher', status: 'active', subjects: ['Mathematics'] };
const room = { id: 'room-1', room_type: 'direct', participant_ids: ['student-1', 'teacher-1'], subject: 'Mathematics' };
const snapshot = {
  backend: 'local', syncedAt: '2026-12-14T00:00:00Z', tuitionInfo: {},
  profiles: [student, other, teacher], rooms: [room],
  messages: [{ id: 'message-1', room_id: 'room-1', sender_id: 'teacher-1', body: 'Hello' }],
  assignments: [
    { id: 'math', subject: 'Mathematics' }, { id: 'english', subject: 'English' }
  ],
  submissions: [
    { id: 'own', assignment_id: 'math', student_id: 'student-1' },
    { id: 'other', assignment_id: 'english', student_id: 'student-2' }
  ],
  attendance: [
    { id: 'own-att', student_id: 'student-1', subject: 'Mathematics' },
    { id: 'other-att', student_id: 'student-2', subject: 'English' }
  ],
  timetables: [], notes: [], quizzes: [], flashcards: [], broadcasts: [], enquiries: [{ id: 'private-enquiry' }]
};

test('students cannot impersonate senders or perform staff actions', () => {
  assert.throws(
    () => authorizeActions(student, [{ type: 'UPDATE_TUITION_INFO', payload: {} }], snapshot),
    { status: 403 }
  );
  assert.throws(
    () => authorizeActions(student, [{ type: 'SEND_MESSAGE', payload: { room_id: 'room-1', sender_id: 'student-2' } }], snapshot),
    { status: 403 }
  );
  const [message] = authorizeActions(student, [{ type: 'SEND_MESSAGE', payload: { room_id: 'room-1', sender_id: 'student-1', body: 'Hi' } }], snapshot);
  assert.equal(message.payload.sender_name, 'Student One');
  assert.equal(message.payload.sender_role, 'student');
});

test('self profile updates cannot promote roles or activate accounts', () => {
  const [action] = authorizeActions(student, [{
    type: 'UPSERT_ACCOUNT', payload: {
      id: 'student-1', name: 'Updated', role: 'admin', status: 'suspended', pin: 'leak',
      subjects: ['English'], linked_student_id: 'student-2'
    }
  }], snapshot);
  assert.equal(action.payload.role, 'student');
  assert.equal(action.payload.status, 'active');
  assert.deepEqual(action.payload.subjects, ['Mathematics']);
  assert.equal(action.payload.linked_student_id, '');
  assert.equal(action.payload.pin, undefined);
  const parent = { id: 'parent-1', role: 'parent', status: 'active', linked_student_id: 'student-1', subjects: [] };
  const [parentAction] = authorizeActions(parent, [{
    type: 'UPSERT_ACCOUNT', payload: { id: 'parent-1', linked_student_id: 'student-2' }
  }], snapshot);
  assert.equal(parentAction.payload.linked_student_id, 'student-1');
});

test('teachers are limited to assigned subjects and server-trusted author fields', () => {
  assert.throws(
    () => authorizeActions(teacher, [{ type: 'UPSERT_ASSIGNMENT', payload: { id: 'english-new', subject: 'English' } }], snapshot),
    { status: 403 }
  );
  const [action] = authorizeActions(teacher, [{
    type: 'UPSERT_ASSIGNMENT', payload: {
      id: 'math-new', subject: 'Mathematics', teacher_id: 'someone-else', teacher_name: 'Fake'
    }
  }], snapshot);
  assert.equal(action.payload.teacher_id, 'teacher-1');
  assert.equal(action.payload.teacher_name, 'Teacher');
});

test('Admissions cannot promote, edit or delete privileged staff accounts', () => {
  const admissions = { id: 'admissions-1', role: 'admissions', status: 'active' };
  const privilegedSnapshot = {
    ...snapshot,
    profiles: [...snapshot.profiles, { id: 'admin-1', role: 'admin', status: 'active' }]
  };
  assert.throws(
    () => authorizeActions(admissions, [{ type: 'UPSERT_ACCOUNT', payload: { id: 'new-admin', role: 'admin' } }], privilegedSnapshot),
    { status: 403 }
  );
  assert.throws(
    () => authorizeActions(admissions, [{ type: 'DELETE_ACCOUNT', payload: { id: 'admin-1' } }], privilegedSnapshot),
    { status: 403 }
  );
});

test('student snapshots exclude other learners private records and all credentials', () => {
  const filtered = filterSnapshotForActor(snapshot, student);
  assert.deepEqual(filtered.assignments.map((item) => item.id), ['math']);
  assert.deepEqual(filtered.submissions.map((item) => item.id), ['own']);
  assert.deepEqual(filtered.attendance.map((item) => item.id), ['own-att']);
  assert.deepEqual(filtered.enquiries, []);
  assert.ok(filtered.profiles.every((profile) => profile.pin === undefined && profile.pin_hash === undefined));
  assert.ok(!filtered.profiles.some((profile) => profile.id === 'student-2'));
  assert.ok(filtered.directoryProfiles.some((profile) => profile.id === 'student-2'));
});

test('active people directory returns every non-visitor role with only public identity fields', () => {
  const allRoles = [
    student,
    other,
    teacher,
    { id: 'parent-1', name: 'Parent', role: 'parent', status: 'active', email: 'parent@example.com', phone: '70000000', notes: 'private' },
    { id: 'admissions-1', name: 'Admissions', role: 'admissions', status: 'active', email: 'admissions@example.com', pin_hash: 'secret' },
    { id: 'admin-1', name: 'Admin', role: 'admin', status: 'active', email: 'admin@example.com' },
    { id: 'pending-1', name: 'Pending', role: 'student', status: 'pending' },
    { id: 'suspended-1', name: 'Suspended', role: 'teacher', status: 'suspended' },
    { id: 'visitor-1', name: 'Visitor', role: 'visitor', status: 'active' }
  ];
  const directory = filterSnapshotForActor({ ...snapshot, profiles: allRoles }, student).directoryProfiles;
  assert.deepEqual(directory.map((profile) => profile.role).sort(), ['admin', 'admissions', 'parent', 'student', 'teacher']);
  assert.ok(!directory.some((profile) => ['student-1', 'pending-1', 'suspended-1', 'visitor-1'].includes(profile.id)));
  const peer = directory.find((profile) => profile.id === 'student-2');
  assert.deepEqual(Object.keys(peer).sort(), ['avatar', 'id', 'name', 'role', 'status']);
  assert.equal(peer.email, undefined);
  assert.equal(peer.phone, undefined);
  assert.equal(peer.notes, undefined);
  assert.equal(peer.pin_hash, undefined);
  assert.deepEqual(filterSnapshotForActor({ ...snapshot, profiles: allRoles }, { ...student, role: 'visitor' }).directoryProfiles, []);
});

test('room mute and leave are per-user, authorized, and cannot be forged for another member', () => {
  const group = {
    id: 'group-1', room_type: 'group', subject: 'Mathematics',
    participant_ids: ['student-1', 'teacher-1'], created_by_id: 'teacher-1',
    muted_user_ids: ['teacher-1'], left_user_ids: []
  };
  const groupSnapshot = { ...snapshot, rooms: [...snapshot.rooms, group] };
  const [created] = authorizeActions(student, [{
    type: 'CREATE_STUDY_GROUP',
    payload: { id: 'new-group', room_type: 'group', participant_ids: ['student-1'], left_user_ids: ['student-1'], muted_user_ids: ['teacher-1'] }
  }], groupSnapshot);
  assert.deepEqual(created.payload.left_user_ids, []);
  assert.deepEqual(created.payload.muted_user_ids, []);

  const [mute] = authorizeActions(student, [{
    type: 'MUTE_ROOM', payload: { id: 'group-1', muted: true, user_id: 'student-2', muted_user_ids: ['student-2'] }
  }], groupSnapshot);
  assert.equal(mute.payload.user_id, 'student-1');
  assert.deepEqual(new Set(mute.payload.muted_user_ids), new Set(['teacher-1', 'student-1']));

  const [unmute] = authorizeActions(student, [{ type: 'MUTE_ROOM', payload: { id: 'group-1', muted: false } }], {
    ...groupSnapshot,
    rooms: [...snapshot.rooms, { ...group, muted_user_ids: ['student-1', 'teacher-1'] }]
  });
  assert.deepEqual(unmute.payload.muted_user_ids, ['teacher-1']);

  const [leave] = authorizeActions(student, [{ type: 'LEAVE_ROOM', payload: { id: 'group-1', left_user_ids: ['student-2'] } }], groupSnapshot);
  assert.equal(leave.payload.user_id, 'student-1');
  assert.deepEqual(leave.payload.left_user_ids, ['student-1']);
  assert.equal(canAccessRoom(student, { ...group, left_user_ids: ['student-1'] }), false);
  assert.throws(() => authorizeActions(student, [{
    type: 'SEND_MESSAGE', payload: { id: 'new', room_id: 'group-1', sender_id: 'student-1' }
  }], { ...groupSnapshot, rooms: [...snapshot.rooms, { ...group, left_user_ids: ['student-1'] }] }), { status: 403 });
  assert.throws(() => authorizeActions(student, [{ type: 'LEAVE_ROOM', payload: { id: 'room-1' } }], snapshot), { status: 403 });
  assert.throws(() => authorizeActions(other, [{ type: 'MUTE_ROOM', payload: { id: 'group-1', muted: true } }], groupSnapshot), { status: 403 });
});

test('room preference updates preserve server-owned lists and snapshots reveal only the actor mute state', () => {
  const group = {
    id: 'group-1', room_type: 'group', subject: 'Mathematics',
    participant_ids: ['student-1', 'teacher-1'], created_by_id: 'teacher-1',
    muted_user_ids: ['teacher-1'], left_user_ids: ['student-2']
  };
  const groupSnapshot = { ...snapshot, rooms: [...snapshot.rooms, group], messages: [...snapshot.messages, { id: 'group-message', room_id: 'group-1' }] };
  const [update] = authorizeActions(teacher, [{
    type: 'UPSERT_ROOM', payload: {
      id: 'group-1', room_type: 'group', subject: 'Mathematics', participant_ids: ['student-1', 'teacher-1'],
      muted_user_ids: [], left_user_ids: []
    }
  }], groupSnapshot);
  assert.deepEqual(update.payload.muted_user_ids, ['teacher-1']);
  assert.deepEqual(update.payload.left_user_ids, ['student-2']);

  const studentView = filterSnapshotForActor(groupSnapshot, student);
  const visibleGroup = studentView.rooms.find((item) => item.id === 'group-1');
  assert.equal(visibleGroup.muted_for_actor, false);
  assert.deepEqual(visibleGroup.muted_user_ids, []);
  assert.deepEqual(visibleGroup.left_user_ids, ['student-2']);
  assert.deepEqual(studentView.messages.map((item) => item.id), ['message-1', 'group-message']);

  const mutedView = filterSnapshotForActor({
    ...groupSnapshot,
    rooms: [...snapshot.rooms, { ...group, muted_user_ids: ['student-1', 'teacher-1'] }]
  }, student);
  const ownMute = mutedView.rooms.find((item) => item.id === 'group-1');
  assert.equal(ownMute.muted_for_actor, true);
  assert.deepEqual(ownMute.muted_user_ids, ['student-1']);

  const leftView = filterSnapshotForActor({
    ...groupSnapshot,
    rooms: [...snapshot.rooms, { ...group, left_user_ids: ['student-1'] }]
  }, student);
  assert.ok(!leftView.rooms.some((item) => item.id === 'group-1'));
  assert.ok(!leftView.messages.some((item) => item.room_id === 'group-1'));
});

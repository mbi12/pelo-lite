import test from 'node:test';
import assert from 'node:assert/strict';
import { authorizeActions, filterSnapshotForActor } from '../src/authorization.js';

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
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStudyBackup, readStudyBackup } from '../public/js/studyBackup.js';

const study = {
  dailyGoalTarget: 4, dailyCompleted: 2, streakDays: 5, focusMinutesToday: 25,
  subjectConfidence: { Maths: 75 }, masteredCardIds: ['card-1'], bookmarkedNoteIds: ['note-1'],
  assignmentDrafts: { 'homework-1': 'draft answer' }, scratchpad: 'my private notes',
  tasks: [{ id: 'task-1', title: 'Revise', subject: 'Maths', done: false, secret: 'discard' }],
  exams: [{ id: 'exam-1', title: 'Test', subject: 'Maths', daysAway: 5 }],
  token: 'must-not-export', messages: ['private']
};
test('study backup is scoped, minimal and round trips', () => {
  const text = makeStudyBackup('student-1', study);
  assert.doesNotMatch(text, /must-not-export|discard|messages/);
  const restored = readStudyBackup(text, 'student-1');
  assert.equal(restored.assignmentDrafts['homework-1'], 'draft answer');
  assert.deepEqual(restored.tasks[0], { id: 'task-1', title: 'Revise', subject: 'Maths', done: false });
  assert.equal(restored.token, undefined);
});
test('reject malformed, wrong-account, visitor and unsupported backups', () => {
  const text = makeStudyBackup('student-1', study);
  assert.throws(() => readStudyBackup(text, 'student-2'), /same account/);
  assert.throws(() => readStudyBackup(text, 'visitor'), /same account/);
  assert.throws(() => makeStudyBackup('visitor', study), /Sign in/);
  assert.throws(() => readStudyBackup('bad json', 'student-1'), /valid/);
  const other = JSON.parse(text); other.version = 4;
  assert.throws(() => readStudyBackup(JSON.stringify(other), 'student-1'), /supported/);
  const malformed = JSON.parse(text); malformed.personal.tasks[0].done = 'yes';
  assert.throws(() => readStudyBackup(JSON.stringify(malformed), 'student-1'), /supported/);
  const poison = JSON.parse(text); poison.personal.assignmentDrafts = JSON.parse('{"__proto__":"oops"}');
  assert.throws(() => readStudyBackup(JSON.stringify(poison), 'student-1'), /supported/);
});

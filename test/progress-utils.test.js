import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProgressSummary, buildProgressReportText, buildHomeworkCalendar } from '../public/js/progressUtils.js';

const student = { id: 'student-1', name: 'Kagiso', grade: 'Form 4', subjects: ['Mathematics', 'English'] };
const assignments = [
  { id: 'math-old', title: 'Algebra drill', subject: 'Mathematics', grade_group: 'Form 4', due_date: '2026-12-10', max_marks: 20 },
  { id: 'math-next', title: 'Geometry pack', subject: 'Mathematics', grade_group: 'Form 4', due_date: '2026-12-16', max_marks: 30, instructions: 'Complete questions 1–5.' },
  { id: 'english-done', title: 'Essay', subject: 'English', grade_group: 'Form 4', due_date: '2026-12-13', max_marks: 40 },
  { id: 'science-hidden', title: 'Lab', subject: 'Double Science', grade_group: 'Form 4', due_date: '2026-12-14', max_marks: 10 }
];
const submissions = [
  { id: 'sub-math', assignment_id: 'math-old', student_id: 'student-1', status: 'graded', marks_awarded: 10, graded_at: '2026-12-11T12:00:00Z' },
  { id: 'sub-english', assignment_id: 'english-done', student_id: 'student-1', status: 'graded', marks_awarded: 32, graded_at: '2026-12-13T12:00:00Z' }
];
const timetables = [
  { id: 'math-class', day_of_week: 'Monday', start_time: '15:30', end_time: '17:00', subject: 'Mathematics', topic: 'Geometry', location_mode: 'Room A' }
];
const attendance = [
  { student_id: 'student-1', status: 'present' },
  { student_id: 'student-1', status: 'late' },
  { student_id: 'student-1', status: 'absent' },
  { student_id: 'other', status: 'absent' }
];

test('progress summary combines marks, attendance and outstanding homework for one student', () => {
  const summary = buildProgressSummary({ student, assignments, submissions, attendance, timetables, now: new Date('2026-12-14T08:00:00Z') });
  assert.equal(summary.overallAverage, 70);
  assert.equal(summary.attendancePercent, 67);
  assert.equal(summary.absentCount, 1);
  assert.equal(summary.lateCount, 1);
  assert.deepEqual(summary.pending.map((item) => item.id), ['math-next']);
  assert.equal(summary.overdueCount, 0);
  assert.equal(summary.strongestSubject.subject, 'English');
  assert.equal(summary.weakestSubject.subject, 'Mathematics');
  assert.match(summary.recommendation.title, /attendance/i);
  assert.ok(!summary.subjects.some((item) => item.subject === 'Double Science'));
});

test('overdue work becomes the first recommended action', () => {
  const summary = buildProgressSummary({ student, assignments, submissions: [], attendance: [], now: new Date('2026-12-20T08:00:00Z') });
  assert.equal(summary.overdueCount, 3);
  assert.equal(summary.recommendation.level, 'urgent');
  assert.match(summary.recommendation.title, /Algebra drill/);
});

test('weekly report and calendar exports contain useful student data without other learners', () => {
  const summary = buildProgressSummary({ student, assignments, submissions, attendance, timetables, now: new Date('2026-12-14T08:00:00Z') });
  const report = buildProgressReportText(summary, new Date('2026-12-14T09:00:00Z'));
  assert.match(report, /Kagiso/);
  assert.match(report, /70%/);
  assert.match(report, /67%/);
  assert.match(report, /Strongest subject: English \(80%\)/);
  assert.match(report, /Focus subject: Mathematics \(50%\)/);
  const calendar = buildHomeworkCalendar(summary);
  assert.match(calendar, /BEGIN:VCALENDAR/);
  assert.match(calendar, /Geometry pack/);
  assert.match(calendar, /TRIGGER:-P1D/);
  assert.match(calendar, /i-tutor class: Mathematics/);
  assert.match(calendar, /TRIGGER:-PT2H/);
  assert.doesNotMatch(calendar, /science-hidden/);
});

test('homework is overdue as soon as its due date passes, and missing dates are not urgent', () => {
  const summary = buildProgressSummary({ student, assignments: [
    { id: 'late', subject: 'Mathematics', title: 'Late', due_date: '2026-12-13' },
    { id: 'today', subject: 'Mathematics', title: 'Today', due_date: '2026-12-14' },
    { id: 'no-date', subject: 'Mathematics', title: 'No date' },
    { id: 'invalid', subject: 'Mathematics', title: 'Invalid', due_date: '2026-02-30' }
  ], now: new Date(2026, 11, 14, 8) });
  assert.equal(summary.overdueCount, 1);
  assert.equal(summary.pending.find(a => a.id === 'today').daysUntil, 0);
  assert.equal(summary.reminders.find(a => a.id === 'no-date').priority, 'normal');
  assert.equal(summary.pending.find(a => a.id === 'invalid').daysUntil, null);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMarkingQueue } from '../public/js/teacherDashboard.js';
test('marking queue only includes ungraded work in allowed subjects', () => {
  const visible = [{ id: 'a', title: 'Visible' }];
  const result = buildMarkingQueue(visible, [
    { id: '1', assignment_id: 'hidden', status: 'submitted' },
    { id: '2', assignment_id: 'a', status: 'graded' },
    { id: '3', assignment_id: 'a', status: 'submitted', student_name: 'Student' }
  ]);
  assert.deepEqual(result.map(item => item.submission.id), ['3']);
});

test('teacher homework is ordered by date and avoids undated entries', async () => {
  const { upcomingTeacherHomework } = await import('../public/js/teacherDashboard.js');
  assert.deepEqual(upcomingTeacherHomework([
    { id: 'b', due_date: '2026-12-20' }, { id: 'no-date' }, { id: 'a', due_date: '2026-12-14' }
  ]).map(a => a.id), ['a', 'b']);
});

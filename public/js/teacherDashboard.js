// Inputs must already be restricted to the signed-in staff member's view.
export function buildMarkingQueue(visibleAssignments = [], visibleSubmissions = []) {
  const allowed = new Map(visibleAssignments.map(item => [item.id, item]));
  return visibleSubmissions
    .filter(sub => allowed.has(sub.assignment_id) && sub.status !== 'graded')
    .map(sub => ({ assignment: allowed.get(sub.assignment_id), submission: sub }))
    .sort((a, b) => String(a.submission.submitted_at || '').localeCompare(String(b.submission.submitted_at || '')));
}

export function upcomingTeacherHomework(visibleAssignments = []) {
  return visibleAssignments.filter(item => /^\d{4}-\d{2}-\d{2}$/.test(String(item.due_date || '')))
    .slice().sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
}

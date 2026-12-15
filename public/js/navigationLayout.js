// Keep frequent destinations visible while preserving every role-authorized
// destination in a labelled disclosure. The caller supplies its existing list.
export function groupNavigation(items, role) {
  const preferred = role === 'visitor'
    ? ['tuition', 'overview', 'assignments', 'account']
    : role === 'teacher' || role === 'admin' || role === 'admissions'
      ? ['overview', 'subjects', 'assignments', 'messages']
      : ['overview', 'progress', 'assignments', 'messages'];
  const byId = new Map(items.map(item => [item.id, item]));
  const primary = preferred.map(id => byId.get(id)).filter(Boolean);
  const selected = new Set(primary.map(item => item.id));
  return { primary, more: items.filter(item => !selected.has(item.id)) };
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const normalize = (value) => String(value || '').trim().toLowerCase();

function parseDueDate(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(year, month - 1, day, 23, 59, 59, 999);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

function daysBetween(from, to) {
  const dayNumber = (date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
  return dayNumber(to) - dayNumber(from);
}

function isVisibleAssignment(student, assignment) {
  const subjects = new Set((student?.subjects || []).map(normalize));
  if (subjects.size && !subjects.has('all subjects') && assignment.subject && !subjects.has(normalize(assignment.subject))) return false;
  const grade = normalize(student?.grade);
  const target = normalize(assignment.grade_group);
  return !grade || !target || target === 'all levels' || target.includes(grade) || grade.includes(target);
}

function findNextClass(student, timetables, now) {
  const subjects = new Set((student?.subjects || []).map(normalize));
  let best = null;
  for (const item of timetables || []) {
    if (item.owner_id && item.owner_id !== student?.id) continue;
    if (item.subject && subjects.size && !subjects.has('all subjects') && !subjects.has(normalize(item.subject))) continue;
    const dayIndex = DAY_NAMES.findIndex((day) => normalize(day) === normalize(item.day_of_week));
    if (dayIndex < 0) continue;
    const [hour = 0, minute = 0] = String(item.start_time || '00:00').split(':').map(Number);
    const candidate = new Date(now);
    candidate.setHours(hour, minute, 0, 0);
    let offset = (dayIndex - now.getDay() + 7) % 7;
    if (offset === 0 && candidate <= now) offset = 7;
    candidate.setDate(candidate.getDate() + offset);
    if (!best || candidate < best.startsAt) best = { ...item, startsAt: candidate };
  }
  return best;
}

export function buildProgressSummary({ student, assignments = [], submissions = [], attendance = [], timetables = [], now = new Date() }) {
  if (!student?.id) return null;
  const visibleAssignments = assignments.filter((assignment) => isVisibleAssignment(student, assignment));
  const visibleAssignmentIds = new Set(visibleAssignments.map((assignment) => assignment.id));
  const studentSubmissions = submissions.filter(
    (submission) => submission.student_id === student.id && visibleAssignmentIds.has(submission.assignment_id)
  );
  const submissionsByAssignment = new Map(studentSubmissions.map((submission) => [submission.assignment_id, submission]));
  const subjectRows = new Map((student.subjects || []).map((subject) => [subject, { subject, earned: 0, possible: 0, graded: 0, submitted: 0 }]));
  const pending = [];
  const gradedTimeline = [];

  for (const assignment of visibleAssignments) {
    const subject = assignment.subject || 'General';
    if (!subjectRows.has(subject)) subjectRows.set(subject, { subject, earned: 0, possible: 0, graded: 0, submitted: 0 });
    const row = subjectRows.get(subject);
    const submission = submissionsByAssignment.get(assignment.id);
    if (submission) row.submitted++;
    if (submission?.status === 'graded' && Number.isFinite(Number(submission.marks_awarded)) && Number(assignment.max_marks) > 0) {
      const earned = Number(submission.marks_awarded);
      const possible = Number(assignment.max_marks);
      row.earned += earned;
      row.possible += possible;
      row.graded++;
      gradedTimeline.push({
        id: submission.id,
        title: assignment.title,
        subject,
        percent: Math.round((earned / possible) * 100),
        date: submission.graded_at || submission.submitted_at || assignment.due_date || ''
      });
    }
    if (!submission) {
      const dueAt = parseDueDate(assignment.due_date);
      const daysUntil = dueAt ? daysBetween(now, dueAt) : null;
      pending.push({ ...assignment, dueAt, daysUntil, overdue: daysUntil !== null && daysUntil < 0 });
    }
  }

  const subjects = Array.from(subjectRows.values()).map((row) => ({
    ...row,
    average: row.possible > 0 ? Math.round((row.earned / row.possible) * 100) : null
  }));
  const gradedSubjects = subjects.filter((row) => row.average !== null);
  const totalEarned = gradedSubjects.reduce((sum, row) => sum + row.earned, 0);
  const totalPossible = gradedSubjects.reduce((sum, row) => sum + row.possible, 0);
  const overallAverage = totalPossible > 0 ? Math.round((totalEarned / totalPossible) * 100) : null;
  const weakestSubject = gradedSubjects.slice().sort((left, right) => left.average - right.average)[0] || null;
  const strongestSubject = gradedSubjects.slice().sort((left, right) => right.average - left.average)[0] || null;

  const studentAttendance = attendance.filter((item) => item.student_id === student.id);
  const attended = studentAttendance.filter((item) => ['present', 'late'].includes(item.status)).length;
  const attendancePercent = studentAttendance.length ? Math.round((attended / studentAttendance.length) * 100) : null;
  const lateCount = studentAttendance.filter((item) => item.status === 'late').length;
  const absentCount = studentAttendance.filter((item) => item.status === 'absent').length;

  pending.sort((left, right) => {
    if (!left.dueAt) return 1;
    if (!right.dueAt) return -1;
    return left.dueAt - right.dueAt;
  });
  gradedTimeline.sort((left, right) => Date.parse(left.date || 0) - Date.parse(right.date || 0));
  const nextClass = findNextClass(student, timetables, now);

  let recommendation;
  const overdue = pending.filter((item) => item.overdue);
  if (overdue.length) {
    recommendation = { level: 'urgent', title: `Complete ${overdue[0].title}`, detail: `${overdue.length} overdue homework ${overdue.length === 1 ? 'task needs' : 'tasks need'} attention.` };
  } else if (attendancePercent !== null && attendancePercent < 80) {
    recommendation = { level: 'urgent', title: 'Improve class attendance', detail: `Attendance is ${attendancePercent}%. Contact your teacher about missed work.` };
  } else if (weakestSubject) {
    recommendation = { level: weakestSubject.average < 60 ? 'urgent' : 'focus', title: `Focus on ${weakestSubject.subject}`, detail: `Current graded average: ${weakestSubject.average}%. Review feedback and practise one topic today.` };
  } else if (pending.length) {
    recommendation = { level: 'focus', title: `Start ${pending[0].title}`, detail: pending[0].daysUntil === null ? 'This task has no recorded due date.' : `Due in ${Math.max(0, pending[0].daysUntil)} day${pending[0].daysUntil === 1 ? '' : 's'}.` };
  } else {
    recommendation = { level: 'steady', title: 'Keep the momentum', detail: 'No missing homework is recorded. Complete a quiz or flashcard review next.' };
  }

  const reminders = pending.slice(0, 6).map((item) => ({
    id: item.id,
    kind: 'homework',
    priority: item.overdue || (item.daysUntil !== null && item.daysUntil <= 1) ? 'high' : 'normal',
    title: item.title,
    detail: item.overdue ? `${Math.abs(item.daysUntil)} day${Math.abs(item.daysUntil) === 1 ? '' : 's'} overdue` : item.daysUntil === null ? 'Due date not recorded' : item.daysUntil === 0 ? 'Due today' : `Due in ${item.daysUntil} days`,
    date: item.due_date,
    subject: item.subject || 'General'
  }));
  if (nextClass) {
    reminders.push({
      id: nextClass.id,
      kind: 'class',
      priority: 'normal',
      title: `${nextClass.subject} class`,
      detail: `${nextClass.startsAt.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · ${nextClass.start_time}`,
      date: nextClass.startsAt.toISOString(),
      subject: nextClass.subject || 'Class'
    });
  }

  return {
    student,
    overallAverage,
    subjects,
    strongestSubject,
    weakestSubject,
    assignmentCount: visibleAssignments.length,
    submittedCount: studentSubmissions.length,
    pending,
    overdueCount: overdue.length,
    attendancePercent,
    attendanceCount: studentAttendance.length,
    lateCount,
    absentCount,
    nextClass,
    recommendation,
    reminders,
    gradedTimeline: gradedTimeline.slice(-8)
  };
}

export function buildProgressReportText(summary, generatedAt = new Date()) {
  if (!summary) return '';
  const lines = [
    'i-tutor Weekly Progress Report',
    `Student: ${summary.student.name}`,
    `Generated: ${generatedAt.toLocaleString()}`,
    '',
    `Overall graded average: ${summary.overallAverage === null ? 'No graded work yet' : `${summary.overallAverage}%`}`,
    `Attendance: ${summary.attendancePercent === null ? 'No attendance recorded' : `${summary.attendancePercent}%`} (${summary.absentCount} absent, ${summary.lateCount} late)`,
    `Outstanding homework: ${summary.pending.length} (${summary.overdueCount} overdue)`,
    '',
    'Subject progress:'
  ];
  for (const row of summary.subjects) {
    lines.push(`- ${row.subject}: ${row.average === null ? 'No graded work' : `${row.average}%`} · ${row.submitted} submitted`);
  }
  if (summary.strongestSubject) lines.push('', `Strongest subject: ${summary.strongestSubject.subject} (${summary.strongestSubject.average}%)`);
  if (summary.weakestSubject) lines.push(`Focus subject: ${summary.weakestSubject.subject} (${summary.weakestSubject.average}%)`);
  lines.push('', `Recommended next step: ${summary.recommendation.title}`, summary.recommendation.detail);
  return lines.join('\n');
}

function icsEscape(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function localIcsDateTime(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(date.getHours())}${pad(date.getMinutes())}00`;
}

export function buildHomeworkCalendar(summary) {
  if (!summary) return '';
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const events = summary.pending.filter((item) => parseDueDate(item.due_date)).map((item) => {
    const date = String(item.due_date).slice(0, 10).replace(/-/g, '');
    return [
      'BEGIN:VEVENT',
      `UID:${icsEscape(item.id)}@i-tutor`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${date}`,
      `SUMMARY:${icsEscape(`i-tutor homework: ${item.title}`)}`,
      `DESCRIPTION:${icsEscape(`${item.subject || 'General'} · ${item.instructions || 'Complete the assigned work.'}`)}`,
      'BEGIN:VALARM',
      'TRIGGER:-P1D',
      'ACTION:DISPLAY',
      'DESCRIPTION:i-tutor homework due tomorrow',
      'END:VALARM',
      'END:VEVENT'
    ].join('\r\n');
  });
  if (summary.nextClass?.startsAt) {
    const startsAt = new Date(summary.nextClass.startsAt);
    const endsAt = new Date(startsAt);
    const endMatch = String(summary.nextClass.end_time || '').match(/^(\d{1,2}):(\d{2})$/);
    const endHour = endMatch ? Number(endMatch[1]) : startsAt.getHours() + 1;
    const endMinute = endMatch ? Number(endMatch[2]) : startsAt.getMinutes();
    endsAt.setHours(endHour, endMinute, 0, 0);
    if (endsAt <= startsAt) endsAt.setDate(endsAt.getDate() + 1);
    events.push([
      'BEGIN:VEVENT',
      `UID:class-${icsEscape(summary.nextClass.id)}-${localIcsDateTime(startsAt)}@i-tutor`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${localIcsDateTime(startsAt)}`,
      `DTEND:${localIcsDateTime(endsAt)}`,
      `SUMMARY:${icsEscape(`i-tutor class: ${summary.nextClass.subject || 'Class'}`)}`,
      `DESCRIPTION:${icsEscape(`${summary.nextClass.topic || 'Scheduled class'} · ${summary.nextClass.location_mode || 'See i-tutor for details'}`)}`,
      'BEGIN:VALARM',
      'TRIGGER:-PT2H',
      'ACTION:DISPLAY',
      'DESCRIPTION:i-tutor class starts in 2 hours',
      'END:VALARM',
      'END:VEVENT'
    ].join('\r\n'));
  }
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//i-tutor//Progress Centre//EN', 'CALSCALE:GREGORIAN', ...events, 'END:VCALENDAR', ''].join('\r\n');
}

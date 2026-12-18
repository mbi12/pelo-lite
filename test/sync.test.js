import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server.js';
import { applyActionToVault } from '../public/js/offlineStore.js';

async function json(response) {
  return response.json();
}

test('secure accounts protect sync and uploads while preserving the i-tutor workspace', async (t) => {
  const previousBootstrap = process.env.ITUTOR_LOCAL_ADMIN_PASSWORD;
  process.env.ITUTOR_LOCAL_ADMIN_PASSWORD = 'Local-test-admin-2026!';
  t.after(() => {
    if (previousBootstrap === undefined) delete process.env.ITUTOR_LOCAL_ADMIN_PASSWORD;
    else process.env.ITUTOR_LOCAL_ADMIN_PASSWORD = previousBootstrap;
  });

  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const publicResponse = await fetch(`${baseUrl}/api/sync`);
  assert.equal(publicResponse.status, 200);
  const publicSnapshot = await json(publicResponse);
  assert.deepEqual(publicSnapshot.profiles, []);
  assert.deepEqual(publicSnapshot.assignments, []);
  assert.equal(publicSnapshot.tuitionInfo.registration_fee, 'P100');
  assert.equal(publicSnapshot.tuitionInfo.contacts.phone, '74 465 610 · 71 749 829');
  assert.ok(publicSnapshot.tuitionInfo.flyers.some((flyer) => flyer.attachment?.id === 'att-flyer-official-2026-v2'));

  const unauthenticatedWrite = await fetch(`${baseUrl}/api/sync`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ actions: [{ type: 'UPDATE_TUITION_INFO', payload: { registration_fee: 'P0' } }] })
  });
  assert.equal(unauthenticatedWrite.status, 401);
  const unauthenticatedUpload = await fetch(`${baseUrl}/api/upload?name=blocked.pdf`, {
    method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: Buffer.from('%PDF')
  });
  assert.equal(unauthenticatedUpload.status, 401);

  const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'admin-itutor', password: 'wrong-password' })
  });
  assert.equal(badLogin.status, 401);

  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'admin-itutor', password: 'Local-test-admin-2026!' })
  });
  assert.equal(loginResponse.status, 200);
  const loginResult = await json(loginResponse);
  assert.ok(loginResult.token);
  assert.equal(loginResult.profile.role, 'admin');
  assert.equal(loginResult.profile.pin, undefined);
  assert.equal(loginResult.profile.pin_hash, undefined);
  const adminHeaders = { Authorization: `Bearer ${loginResult.token}` };

  const privateSnapshotResponse = await fetch(`${baseUrl}/api/sync?heartbeat=1`, { headers: adminHeaders });
  assert.equal(privateSnapshotResponse.status, 200);
  const privateSnapshot = await json(privateSnapshotResponse);
  assert.ok(privateSnapshot.profiles.some((profile) => profile.role === 'admin'));
  assert.ok(privateSnapshot.assignments.length >= 1);
  assert.ok(privateSnapshot.profiles.every((profile) => profile.pin === undefined && profile.pin_hash === undefined));

  const fakePdf = Buffer.from('%PDF-1.4\n%%EOF', 'utf8');
  const uploadResponse = await fetch(`${baseUrl}/api/upload?name=secure-homework.pdf`, {
    method: 'POST', headers: { ...adminHeaders, 'Content-Type': 'application/pdf' }, body: fakePdf
  });
  assert.equal(uploadResponse.status, 200);
  assert.ok((await json(uploadResponse)).url);

  const suffix = Date.now();
  const studentId = `secure-student-${suffix}`;
  const studentEmail = `secure-${suffix}@example.com`;
  const assignmentId = `secure-assignment-${suffix}`;
  const studentProfile = {
    id: studentId, name: 'Secure Test Student', role: 'student', subtitle: 'Form 4', grade: 'Form 4',
    email: studentEmail, phone: '70000000', status: 'active', subjects: ['Mathematics'],
    selected_plan: 'Test', linked_student_id: '', notes: '', avatar: '🎓', subject_notes: {}
  };
  const setPasswordResponse = await fetch(`${baseUrl}/api/auth/admin/password`, {
    method: 'POST', headers: { ...adminHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: studentId, newPassword: 'Student-secure-2026!', profile: studentProfile
    })
  });
  assert.equal(setPasswordResponse.status, 200);

  const createResponse = await fetch(`${baseUrl}/api/sync`, {
    method: 'POST',
    headers: { ...adminHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ actions: [
      { type: 'UPSERT_ACCOUNT', payload: studentProfile },
      { type: 'UPSERT_ASSIGNMENT', payload: {
        id: assignmentId, title: 'Secure Algebra Pack', subject: 'Mathematics', grade_group: 'Form 4',
        teacher_id: 'admin-itutor', teacher_name: 'Admin', due_date: '2026-12-20', max_marks: 20,
        instructions: 'Complete all questions.', offline_pack_content: '', attachments: []
      } }
    ] })
  });
  assert.equal(createResponse.status, 200);
  const createdSnapshot = await json(createResponse);
  assert.ok(createdSnapshot.profiles.some((profile) => profile.id === studentId));

  const studentLoginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: studentEmail, password: 'Student-secure-2026!' })
  });
  assert.equal(studentLoginResponse.status, 200);
  const studentLogin = await json(studentLoginResponse);
  const studentHeaders = { Authorization: `Bearer ${studentLogin.token}` };

  const forbidden = await fetch(`${baseUrl}/api/sync`, {
    method: 'POST', headers: { ...studentHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ actions: [{ type: 'UPDATE_TUITION_INFO', payload: { registration_fee: 'P0' } }] })
  });
  assert.equal(forbidden.status, 403);

  const studentSnapshot = await json(await fetch(`${baseUrl}/api/sync`, { headers: studentHeaders }));
  assert.ok(studentSnapshot.assignments.some((assignment) => assignment.id === assignmentId));
  assert.deepEqual(studentSnapshot.enquiries, []);
  assert.ok(studentSnapshot.profiles.every((profile) => profile.pin === undefined && profile.pin_hash === undefined));
  const listedAdmin = studentSnapshot.directoryProfiles.find((profile) => profile.id === 'admin-itutor');
  assert.ok(listedAdmin, 'a student can find active people from every role');
  assert.equal(listedAdmin.email, undefined);
  assert.equal(listedAdmin.phone, undefined);
  assert.equal(listedAdmin.pin_hash, undefined);
  assert.ok(!studentSnapshot.directoryProfiles.some((profile) => profile.id === studentId));

  const replayVault = JSON.parse(JSON.stringify(studentSnapshot));
  applyActionToVault(replayVault, {
    type: 'SUBMIT_ASSIGNMENT', payload: {
      id: `submission-${suffix}`, assignment_id: assignmentId, student_id: studentId,
      student_name: 'Secure Test Student', answer_text: 'Working', status: 'submitted', attachments: []
    }
  });
  assert.ok(replayVault.submissions.some((submission) => submission.assignment_id === assignmentId));

  const cleanup = await fetch(`${baseUrl}/api/sync`, {
    method: 'POST', headers: { ...adminHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ actions: [
      { type: 'DELETE_ASSIGNMENT', payload: { id: assignmentId } },
      { type: 'DELETE_ACCOUNT', payload: { id: studentId } }
    ] })
  });
  assert.equal(cleanup.status, 200);

  const logoutResponse = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST', headers: adminHeaders });
  assert.equal(logoutResponse.status, 200);
  const expiredSession = await fetch(`${baseUrl}/api/auth/session`, { headers: adminHeaders });
  assert.equal(expiredSession.status, 401);
  const expiredSync = await fetch(`${baseUrl}/api/sync`, { headers: adminHeaders });
  assert.equal(expiredSync.status, 401);
});

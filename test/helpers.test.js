import test from 'node:test';
import assert from 'node:assert/strict';
import {
  esc,
  generateTemporaryPassword,
  initials,
  formatClock,
  formatMessageTime,
  formatChatTime,
  getGreetingName,
  formatRoleLabel,
  normalizeSubjectLabel
} from '../public/js/helpers.js';

test('esc neutralizes HTML metacharacters', () => {
  assert.equal(esc('<b>"x"&y</b>'), '&lt;b&gt;&quot;x&quot;&amp;y&lt;/b&gt;');
  assert.equal(esc(), '');
  assert.equal(esc(null), '');
});

test('initials takes up to two words', () => {
  assert.equal(initials('Thabo Molefe'), 'TM');
  assert.equal(initials('  lone  '), 'L');
  assert.equal(initials(), 'I');
});

test('formatClock renders mm:ss', () => {
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(65), '01:05');
  assert.equal(formatClock(600), '10:00');
});

test('formatMessageTime handles valid, invalid, empty', () => {
  assert.equal(formatMessageTime(''), '');
  assert.equal(formatMessageTime('not-a-date'), '');
  const out = formatMessageTime('2026-12-16T09:05:00Z');
  assert.match(out, /^\d{1,2}:\d{2}/);
});

test('formatChatTime always uses a 24-hour clock for conversation bubbles', () => {
  const localTime = new Date(2026, 11, 17, 17, 5).toISOString();
  assert.equal(formatChatTime(localTime), '17:05');
  assert.equal(formatChatTime('not-a-date'), '');
  assert.equal(formatChatTime(''), '');
});

test('generateTemporaryPassword has fixed shape', () => {
  const pw = generateTemporaryPassword();
  assert.match(pw, /^It!/, 'prefix');
  assert.equal(pw.length, 13, 'It! + 10 chars');
  assert.match(pw.slice(3), /^[A-Za-z2-9]+$/, 'safe alphabet only');
  assert.notEqual(pw, generateTemporaryPassword(), 'random each call');
});

test('getGreetingName strips titles and i-tutor prefix', () => {
  assert.equal(getGreetingName({}), 'Learner');
  assert.equal(getGreetingName({ name: 'i-tutor Admin' }), 'Admin');
  assert.equal(getGreetingName({ name: 'Mr Thabo Molefe' }), 'Mr Thabo');
  assert.equal(getGreetingName({ name: 'Thabo Molefe' }), 'Thabo');
});

test('formatRoleLabel maps known roles, uppercases the rest', () => {
  assert.equal(formatRoleLabel('student'), 'Student');
  assert.equal(formatRoleLabel('all'), 'All Roles');
  assert.equal(formatRoleLabel('mentor'), 'MENTOR');
  assert.equal(formatRoleLabel(), '');
});

test('normalizeSubjectLabel canonicalizes maths', () => {
  assert.equal(normalizeSubjectLabel('maths'), 'Mathematics');
  assert.equal(normalizeSubjectLabel('MATH'), 'Mathematics');
  assert.equal(normalizeSubjectLabel(' Biology '), 'Biology');
  assert.equal(normalizeSubjectLabel(''), '');
});

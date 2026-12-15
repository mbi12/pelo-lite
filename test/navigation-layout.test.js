import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupNavigation } from '../public/js/navigationLayout.js';

const full = ['tuition', 'overview', 'progress', 'subjects', 'admissions', 'assignments', 'messages', 'timetable', 'toolkit', 'broadcasts', 'account'].map(id => ({ id, label: id }));

test('navigation keeps frequent destinations visible and retains every permitted section', () => {
  const cases = [
    ['visitor', full.filter(x => !['progress', 'subjects', 'admissions'].includes(x.id)), ['tuition', 'overview', 'assignments', 'account']],
    ['student', full.filter(x => !['subjects', 'admissions'].includes(x.id)), ['overview', 'progress', 'assignments', 'messages']],
    ['parent', full.filter(x => !['subjects', 'admissions', 'toolkit'].includes(x.id)), ['overview', 'progress', 'assignments', 'messages']],
    ['teacher', full.filter(x => x.id !== 'admissions'), ['overview', 'subjects', 'assignments', 'messages']],
    ['admin', full, ['overview', 'subjects', 'assignments', 'messages']],
    ['admissions', full, ['overview', 'subjects', 'assignments', 'messages']]
  ];
  for (const [role, items, expected] of cases) {
    const { primary, more } = groupNavigation(items, role);
    assert.deepEqual(primary.map(x => x.id), expected, role);
    assert.deepEqual([...primary, ...more].map(x => x.id).sort(), items.map(x => x.id).sort(), role);
    assert.equal(new Set([...primary, ...more].map(x => x.id)).size, items.length, role);
  }
});

test('grouping tolerates role-specific missing sections without inventing access', () => {
  const supplied = [{ id: 'overview' }, { id: 'account' }];
  const groups = groupNavigation(supplied, 'teacher');
  assert.deepEqual(groups.primary, [supplied[0]]);
  assert.deepEqual(groups.more, [supplied[1]]);
  assert.deepEqual(groupNavigation([], 'visitor'), { primary: [], more: [] });
});

test('menus retain key actions, native disclosures, update access and chat controls', () => {
  const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  const styles = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.match(app, /<details class="nav-more" data-more-navigation=/);
  assert.match(app, /More sections/);
  assert.match(app, /pending applications/);
  assert.match(app, /aria-current="page"/);
  assert.match(app, /data-app-options="drawer"/);
  for (const name of ['data-study-backup-save', 'data-action-toggle-offline', 'data-action-night', 'data-action-signout', 'download-progress-report', 'download-homework-calendar', 'toggle-tuition-editor', 'toggle-new-plan-btn', 'data-open-add-subject', 'check-app-update', 'send-msg-form']) {
    assert.ok(app.includes(name), `${name} is still accessible`);
  }
  assert.match(app, /function syncDrawerScrollLock/);
  assert.match(app, /blockDrawerBackdropScroll/);
  assert.match(app, /installLiquidGlassPointer/);
  assert.match(app, /enhanceLiquidTabbar/);
  assert.match(app, /liquid-tabbar/);
  assert.match(styles, /html\.drawer-scroll-locked,\s*body\.drawer-scroll-locked/);
  assert.match(styles, /\.mobile-drawer-backdrop[\s\S]*touch-action: none/);
  assert.match(styles, /Touch-tracking Liquid Glass light/);
  assert.match(styles, /--itutor-light-x/);
  assert.match(styles, /Universal pressable feedback/);
  assert.match(styles, /:not\(:disabled\)[\s\S]*:hover[\s\S]*box-shadow/);
  assert.match(styles, /@media \(hover: hover\) and \(pointer: fine\)/);
  assert.match(app, /\.secondary-actions\[open\]/);
  assert.match(app, /menu\.querySelector\('summary'\)\?\.focus\(\)/);
  assert.match(sw, /'\/js\/navigationLayout.js'/);
});

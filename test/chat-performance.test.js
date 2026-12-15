import test from 'node:test';
import assert from 'node:assert/strict';
import { latestMessagesByRoom, updateRenderedMarkup } from '../public/js/chatPerformance.js';

test('last message lookup preserves the ordering of chat history for each room', () => {
  const messages = [
    { id: 'a1', room_id: 'a' }, { id: 'b1', room_id: 'b' },
    { id: 'a2', room_id: 'a' }, { id: 'c1', room_id: 'c' },
    { id: 'b2', room_id: 'b' }
  ];
  const latest = latestMessagesByRoom(messages);
  for (const room of ['a', 'b', 'c']) {
    assert.equal(latest.get(room), messages.filter(m => m.room_id === room).at(-1));
  }
  assert.equal(latest.get('empty'), undefined);
});

test('unchanged chat markup keeps existing nodes and live tick state', () => {
  let writes = 0;
  let current = '';
  const el = { set innerHTML(value) { writes++; current = value; }, get innerHTML() { return current; } };
  assert.equal(updateRenderedMarkup(el, '<span>message</span>'), true);
  // A read-receipt controller may change a DOM child without replacing markup.
  current = '<span data-state="read">message</span>';
  assert.equal(updateRenderedMarkup(el, '<span>message</span>'), false);
  assert.equal(writes, 1);
  assert.match(current, /data-state="read"/);
  assert.equal(updateRenderedMarkup(el, '<span>edited</span>'), true);
  assert.equal(writes, 2);
  const replacement = { innerHTML: '' };
  assert.equal(updateRenderedMarkup(replacement, '<span>edited</span>'), true);
});

test('mobile optimizations keep iOS form controls at readable zoom-safe size and offline cache includes module', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.match(css, /\.field-input, input, textarea, select \{ font-size: 16px; \}/);
  assert.match(sw, /'\/js\/chatPerformance.js'/);
});

test('chat animates only new visible messages and cleans up its animation class', async () => {
  const { captureChatMessageIds, animateNewChatMessages } = await import('../public/js/chatPerformance.js');
  const bubble = (id, top) => {
    const classes = new Set();
    let onEnd;
    return {
      dataset: { messageId: id }, getBoundingClientRect: () => ({ top, bottom: top + 20 }),
      classList: { add: x => classes.add(x), remove: x => classes.delete(x) },
      addEventListener: (name, fn) => { if (name === 'animationend') onEnd = fn; },
      classes, finish: () => onEnd?.()
    };
  };
  const old = bubble('old', 20), fresh = bubble('new', 50), offscreen = bubble('offscreen', 250);
  let bubbles = [old];
  const root = { querySelectorAll: () => bubbles, getBoundingClientRect: () => ({ top: 0, bottom: 200 }) };
  const before = captureChatMessageIds(root);
  bubbles = [old, fresh, offscreen];
  animateNewChatMessages(root, before);
  assert.equal(old.classes.size, 0);
  assert.ok(fresh.classes.has('is-new-message'));
  assert.equal(offscreen.classes.size, 0);
  fresh.finish();
  assert.equal(fresh.classes.size, 0);
  animateNewChatMessages(root, null); // opening a room does not animate its history
  assert.equal(old.classes.size, 0);
});

test('reduced motion removes animation delays, and drawer reports its expanded state', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  assert.match(css, /animation-delay: 0ms !important/);
  assert.match(css, /transition-delay: 0ms !important/);
  assert.match(app, /setAttribute\('aria-expanded', String\(open\)\)/);
  assert.match(app, /event\.key === 'Escape' && ui\.mobileDrawerOpen/);
});

test('all enabled button types have consistent press feedback without forcing motion for reduced-motion users', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
  const section = css.slice(css.indexOf('/* Every enabled button receives'));
  assert.match(section, /button, input\[type='button'\], input\[type='submit'\], summary, \[role='button'\]/);
  assert.match(section, /:not\(:disabled\):not\(\[aria-disabled='true'\]\):active/);
  assert.match(section, /transform: scale\(\.97\)/);
  assert.match(section, /prefers-reduced-motion: reduce[\s\S]*transform: none !important/);
  assert.doesNotMatch(section, /animation:.*infinite/);
});

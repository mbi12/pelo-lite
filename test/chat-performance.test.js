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

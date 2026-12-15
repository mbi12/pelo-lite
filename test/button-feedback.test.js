import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installButtonFeedback } from '../public/js/buttonFeedback.js';

function setup({ reduced = false, disabled = false, ariaDisabled = false, pointer = true } = {}) {
  const handlers = new Map();
  const timers = new Map(); let next = 0;
  const pulses = [];
  const classes = new Set();
  const button = {
    matches: selector => selector === ':disabled' && disabled,
    closest: selector => selector === '[aria-disabled="true"]' ? (ariaDisabled ? button : null) : button,
    getBoundingClientRect: () => ({ left: 12, top: 20, width: 120, height: 40 }),
    classList: { add: c => classes.add(c), remove: c => classes.delete(c) },
    offsetWidth: 120
  };
  const doc = {
    addEventListener: (name, fn, options) => { assert.ok(options === true || options.capture); handlers.set(name, fn); },
    removeEventListener: name => handlers.delete(name),
    createElement: () => {
      const pulse = { style: {}, setAttribute: () => {}, addEventListener: (name, fn) => { pulse.finish = fn; }, remove: () => { pulse.removed = true; } };
      return pulse;
    },
    body: { appendChild: pulse => pulses.push(pulse) }
  };
  const win = {
    PointerEvent: pointer ? function PointerEvent() {} : undefined,
    matchMedia: () => ({ matches: reduced }), getComputedStyle: () => ({ borderRadius: '8px' }),
    setTimeout: fn => { const id = ++next; timers.set(id, fn); return id; },
    clearTimeout: id => timers.delete(id)
  };
  const uninstall = installButtonFeedback(doc, win);
  return { button, classes, pulses, timers, handlers, uninstall,
    fire: (type, extra = {}) => handlers.get(type)({ target: button, button: 0, ...extra }) };
}

test('feedback starts on pointer contact, not click, and survives a render', () => {
  const t = setup();
  t.fire('pointerdown', { pointerType: 'touch', target: { closest: () => t.button } });
  assert.ok(t.classes.has('itutor-button-activated'));
  assert.equal(t.pulses.length, 1);
  assert.equal(t.pulses[0].style.left, '12px');
  assert.equal(t.pulses[0].style.width, '120px');
  assert.equal(t.pulses[0].style.borderRadius, '8px');
  t.fire('click', { detail: 1 }); // release does not produce a second pulse
  assert.equal(t.pulses.length, 1);
  t.pulses[0].finish();
  assert.equal(t.pulses[0].removed, true);
  for (const fn of t.timers.values()) fn();
  assert.equal(t.classes.size, 0);
  t.uninstall();
  assert.equal(t.handlers.size, 0);
});

test('keyboard and assistive activation still receive feedback', () => {
  const t = setup(); t.fire('click', { detail: 0 });
  assert.equal(t.pulses.length, 1);
});

test('older touch browsers start immediately and ignore synthetic mouse and click events', () => {
  const t = setup({ pointer: false });
  t.fire('touchstart');
  assert.equal(t.pulses.length, 1);
  t.fire('mousedown'); t.fire('click', { detail: 1 });
  assert.equal(t.pulses.length, 1);
});

test('repeated presses restart feedback, while disabled and reduced-motion controls do not animate', () => {
  const t = setup(); t.fire('pointerdown', { pointerType: 'touch' }); t.fire('pointerdown', { pointerType: 'touch' });
  assert.equal(t.pulses.length, 2);
  assert.equal(t.timers.size, 3);
  for (const option of [{ reduced: true }, { disabled: true }, { ariaDisabled: true }]) {
    const x = setup(option); x.fire('pointerdown', { pointerType: 'touch' });
    assert.equal(x.pulses.length, 0);
    assert.equal(x.classes.size, 0);
  }
  const x = setup(); x.fire('pointerdown', { pointerType: 'mouse', button: 2 });
  assert.equal(x.pulses.length, 0);
});

test('visible animations are finite, accessible and bundled offline', () => {
  const css = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  assert.match(css, /@keyframes itutorButtonBounce/);
  assert.match(css, /@keyframes itutorButtonPulse/);
  assert.match(css, /prefers-reduced-motion: reduce\)[\s\S]*\.itutor-button-activated \{ animation: none !important/);
  assert.match(sw, /'\/js\/buttonFeedback.js'/);
  assert.match(app, /installButtonFeedback\(\)/);
});

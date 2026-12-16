import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installLiquidGlassPointer } from '../public/js/liquidGlass.js';

function fakeClassList(initial = []) {
  const set = new Set(initial);
  return { contains: c => set.has(c), add: c => set.add(c), remove: c => set.delete(c) };
}

function setup({ reduced = false } = {}) {
  const handlers = new Map();
  const style = new Map();
  const button = {
    disabled: false,
    disabled: false,
    matches: selector => selector === ':disabled' ? false : false,
    classList: fakeClassList(),
    style: { setProperty: (name, value) => style.set(name, value) },
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 200, height: 50 }),
    closest: selector => (
      selector === '[aria-disabled="true"]'
      || selector.includes('sidebar-rail')
      || selector.includes('mobile-drawer-panel')
    ) ? null : button
  };
  const target = {
    closest(selector) {
      if (selector === '[aria-disabled="true"]') return null;
      return button;
    }
  };
  const doc = {
    addEventListener: (name, fn, options) => handlers.set(name, { fn, options }),
    removeEventListener: name => handlers.delete(name)
  };
  const win = { PointerEvent: function PointerEvent() {}, matchMedia: () => ({ matches: reduced }) };
  const uninstall = installLiquidGlassPointer(doc, win);
  return { button, target, style, handlers, uninstall,
    fire: (name, event = {}) => handlers.get(name)?.fn({ target, clientX: 110, clientY: 45, pointerType: 'touch', ...event }) };
}

test('light follows the pointer and stays within control bounds', () => {
  const t = setup();
  t.fire('pointerdown', { pointerType: 'touch' });
  assert.equal(t.style.get('--itutor-light-x'), '50.00%');
  assert.equal(t.style.get('--itutor-light-y'), '50.00%');
  assert.equal(t.style.get('--itutor-light-opacity'), '1');
  assert.equal(t.button.classList.contains('itutor-liquid-active'), true);
  t.fire('pointermove', { clientX: 210, clientY: 70, pointerType: 'touch' });
  assert.equal(t.style.get('--itutor-light-x'), '100.00%');
  assert.equal(t.style.get('--itutor-light-y'), '100.00%');
  t.fire('pointerup');
  assert.equal(t.style.get('--itutor-light-opacity'), '0');
});

test('older iPhone fallback follows the touched control', () => {
  const handlers = new Map();
  const style = new Map();
  const button = {
    disabled: false,
    matches: selector => selector === ':disabled' ? false : false,
    classList: fakeClassList(['keep']),
    style: { setProperty: (name, value) => style.set(name, value) },
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 100, height: 40 }),
    closest: () => null
  };
  const target = { closest: () => button };
  const doc = {
    addEventListener: (name, fn, options) => handlers.set(name, { fn, options }),
    removeEventListener: name => handlers.delete(name)
  };
  const win = { matchMedia: () => ({ matches: false }) };
  installLiquidGlassPointer(doc, win);
  handlers.get('touchstart').fn({ target, changedTouches: [{ clientX: 35, clientY: 30 }] });
  assert.equal(style.get('--itutor-light-x'), '25.00%');
  handlers.get('touchmove').fn({ target, changedTouches: [{ clientX: 110, clientY: 60 }] });
  assert.equal(style.get('--itutor-light-x'), '100.00%');
  assert.equal(style.get('--itutor-light-y'), '100.00%');
  handlers.get('touchend').fn({ target, changedTouches: [{ clientX: 60, clientY: 40 }] });
  assert.equal(style.get('--itutor-light-opacity'), '0');
});

test('reduced motion disables pointer-tracking listeners', () => {
  const t = setup({ reduced: true });
  assert.equal(t.handlers.size, 0);
});

test('Liquid Glass CSS and app wiring remain offline-ready', () => {
  const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.match(app, /installLiquidGlassPointer\(\)/);
  assert.match(css, /itutor-liquid-active/);
  assert.match(css, /radial-gradient\(130px circle at var\(--itutor-light-x\) var\(--itutor-light-y\)/);
  assert.match(sw, /'\/js\/liquidGlass\.js'/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installButtonFeedback } from '../public/js/buttonFeedback.js';

class Node {
  constructor(nodeType, value = '') { this.nodeType = nodeType; this.nodeValue = value; this.childNodes = []; this.parentNode = null; }
  get firstChild() { return this.childNodes[0]; }
  appendChild(node) { return this.insertBefore(node, null); }
  insertBefore(node, before) {
    if (node.parentNode) node.parentNode.removeChild(node);
    const index = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    this.childNodes.splice(index, 0, node); node.parentNode = this; return node;
  }
  removeChild(node) { this.childNodes.splice(this.childNodes.indexOf(node), 1); node.parentNode = null; return node; }
  get textContent() { return this.nodeType === 3 ? this.nodeValue : this.childNodes.map(node => node.textContent).join(''); }
}
class Element extends Node {
  constructor(tag, { disabled = false, ariaDisabled = false } = {}) {
    super(1); this.tag = tag; this.disabled = disabled; this.ariaDisabled = ariaDisabled;
    const classes = new Set(); this.classes = classes;
    this.classList = { add: c => classes.add(c), remove: c => classes.delete(c) };
  }
  matches(selector) {
    if (selector === ':disabled') return this.disabled;
    if (selector.startsWith('svg,')) return ['svg', 'img', 'input', 'textarea', 'select', 'script', 'style'].includes(this.tag) || this.ariaHidden;
    if (selector.startsWith('input[type=')) return this.tag === 'input';
    return false;
  }
  closest(selector) {
    if (selector === '[aria-disabled="true"]') return this.ariaDisabled ? this : null;
    return this.tag === 'button' || this.tag === 'input' ? this : this.parentNode?.closest(selector);
  }
}

function setup({ reduced = false, disabled = false, ariaDisabled = false, pointer = true, input = false } = {}) {
  const handlers = new Map(), timers = new Map(); let next = 0;
  const button = new Element(input ? 'input' : 'button', { disabled, ariaDisabled });
  const svg = new Element('svg'); const iconText = new Node(3, 'icon'); svg.appendChild(iconText);
  const label = new Node(3, '  Save  '); button.appendChild(svg); if (!input) button.appendChild(label);
  const doc = {
    addEventListener: (name, fn, options) => { assert.ok(options === true || options.capture); handlers.set(name, fn); },
    removeEventListener: name => handlers.delete(name),
    createElement: name => new Element(name)
  };
  const win = {
    PointerEvent: pointer ? function PointerEvent() {} : undefined,
    matchMedia: () => ({ matches: reduced }),
    setTimeout: fn => { const id = ++next; timers.set(id, fn); return id; },
    clearTimeout: id => timers.delete(id)
  };
  const uninstall = installButtonFeedback(doc, win);
  return { button, svg, label, timers, handlers, uninstall,
    fire: (type, extra = {}) => handlers.get(type)({ target: button, button: 0, ...extra }) };
}

test('contact animates only label text, preserves the button and icon, and unwraps safely', () => {
  const t = setup(); t.fire('pointerdown', { pointerType: 'touch' });
  const wrapper = t.label.parentNode;
  assert.equal(wrapper.className, 'itutor-animated-label');
  assert.equal(wrapper.parentNode, t.button);
  assert.equal(t.svg.firstChild.nodeValue, 'icon');
  assert.equal(t.button.textContent, 'icon  Save  ');
  t.fire('click', { detail: 1 });
  assert.equal(t.timers.size, 1);
  [...t.timers.values()][0]();
  assert.equal(t.label.parentNode, t.button);
  assert.equal(t.button.textContent, 'icon  Save  ');
  t.uninstall(); assert.equal(t.handlers.size, 0);
});

test('repeat taps, updated text and detached buttons do not lose content', () => {
  const t = setup(); t.fire('pointerdown', { pointerType: 'touch' });
  t.fire('pointerdown', { pointerType: 'touch' });
  assert.equal(t.timers.size, 1);
  t.label.nodeValue = 'Updated';
  [...t.timers.values()][0]();
  assert.equal(t.button.textContent, 'iconUpdated');
});

test('keyboard and older touch work once, while disabled and reduced-motion controls do not animate', () => {
  const keyboard = setup(); keyboard.fire('click', { detail: 0 }); assert.equal(keyboard.timers.size, 1);
  const old = setup({ pointer: false }); old.fire('touchstart'); old.fire('mousedown'); old.fire('click', { detail: 1 });
  assert.equal(old.timers.size, 1);
  for (const option of [{ reduced: true }, { disabled: true }, { ariaDisabled: true }]) {
    const t = setup(option); t.fire('pointerdown', { pointerType: 'touch' }); assert.equal(t.timers.size, 0);
  }
  const t = setup(); t.fire('pointerdown', { pointerType: 'mouse', button: 2 }); assert.equal(t.timers.size, 0);
});

test('input button lettering has an effect without moving the control', () => {
  const t = setup({ input: true }); t.fire('pointerdown', { pointerType: 'touch' });
  assert.ok(t.button.classes.has('itutor-animated-input-text'));
  [...t.timers.values()][0](); assert.equal(t.button.classes.size, 0);
});

test('only the label animates; feedback is finite, reduced-motion aware and available offline', () => {
  const css = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.match(css, /itutorLabelBounce \.62s/);
  assert.match(css, /28% \{ transform: translateY\(-3px\) scale\(1\.25\)/);
  assert.match(css, /@keyframes itutorLabelBounce/);
  assert.doesNotMatch(css, /itutor-button-pulse|itutorButtonBounce/);
  assert.match(css, /prefers-reduced-motion: reduce\)[\s\S]*\.itutor-animated-label, \.itutor-animated-input-text \{ animation: none !important/);
  assert.match(sw, /'\/js\/buttonFeedback.js'/);
});

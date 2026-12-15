// Liquid Glass hover lens for navigation lists: the bottom dock's
// spring-driven glass highlight extended to drawers, rails, subtabs, pill
// bars and room lists. One lazily-created lens per container follows the
// pointer or finger with the dock's exact spring constants; the animation
// loop stops as soon as every lens settles (same idle discipline as the dock).
const springStep = (state, target, response, dampingRatio, dt) => {
  const omega = (2 * Math.PI) / response;
  state.velocity += (omega * omega * (target - state.position) - 2 * dampingRatio * omega * state.velocity) * dt;
  state.position += state.velocity * dt;
};

const CONTAINER_SELECTOR =
  '.sidebar-nav, .nav-more-items, .rail-options-items, .subtab-bar, ' +
  '.auth-tabs-grid, .subject-pills-bar, #chat-room-list-items';
const ITEM_SELECTOR = 'button, a[href], [role="button"], summary';
const ACTIVE_SELECTOR = '.is-active, [aria-current="page"], [aria-selected="true"]';
// Spring constants copied from liquidDock.js so every surface feels identical.
const FOLLOW = { response: 0.17, damping: 0.90 }; // while pressed (finger tracking)
const REST = { response: 0.34, damping: 0.74 }; // gliding to rest
const SCALE = { response: 0.28, damping: 0.70 };
const V_EPS = 0.35;
const SCALE_EPS = 0.002;
const POS_SNAP = 0.3;

let installed = false;

export function installLiquidHoverLens(doc = document, win = window) {
  if (installed) return;
  installed = true;

  const records = new Set();
  let rafId = 0;
  let lastTime = 0;
  let pressRecord = null;
  let pressPointerId = null;
  let reduceQuery = null;
  try {
    reduceQuery = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  } catch (_) { /* Older WebViews: assume motion is allowed. */ }

  const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  const buzz = (pattern = 10) => {
    if (!canVibrate) return;
    const now = Number(win.performance?.now?.() || Date.now());
    if (now - (buzz.last || 0) < 70) return;
    buzz.last = now;
    try { navigator.vibrate(pattern); } catch (_) { /* Haptics are optional. */ }
  };

  const findRecord = (container) => {
    for (const record of records) if (record.container === container) return record;
    return null;
  };

  const writeLens = (record) => {
    const { springs } = record;
    record.lens.style.width = `${springs.w.position}px`;
    record.lens.style.height = `${springs.h.position}px`;
    record.lens.style.transform =
      `translate3d(${springs.x.position}px, ${springs.y.position}px, 0) scale(${springs.s.position})`;
    record.lens.style.borderRadius = record.radius;
  };

  const activeItem = (container) => {
    const el = container.querySelector(ACTIVE_SELECTOR);
    return el && el.matches(ITEM_SELECTOR) ? el : null;
  };

  const retarget = (record) => {
    const item = record.itemEl;
    const live = item && item.isConnected && record.container.contains(item) &&
      item.getBoundingClientRect().width > 0;
    if (!live) {
      record.lens.classList.remove('is-on');
      return;
    }
    const containerRect = record.container.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    record.radius = win.getComputedStyle(item).borderRadius || '13px';
    record.target = {
      x: itemRect.left - containerRect.left,
      y: itemRect.top - containerRect.top,
      w: itemRect.width,
      h: itemRect.height,
      s: record.mode === 'press' ? 0.97 : 1
    };
    record.lens.classList.add('is-on');
    if (reduceQuery?.matches) {
      for (const key of ['x', 'y', 'w', 'h']) {
        record.springs[key].position = record.target[key];
        record.springs[key].velocity = 0;
      }
      record.springs.s.position = record.target.s;
      record.springs.s.velocity = 0;
      writeLens(record);
      return;
    }
    kick();
  };

  const stepRecord = (record, dt) => {
    const { springs, target } = record;
    const glide = record.mode === 'press' ? FOLLOW : REST;
    for (const key of ['x', 'y', 'w', 'h']) {
      const state = springs[key];
      springStep(state, target[key], glide.response, glide.damping, dt);
      if (Math.abs(target[key] - state.position) < POS_SNAP && Math.abs(state.velocity) < V_EPS) {
        state.position = target[key];
        state.velocity = 0;
      }
    }
    springStep(springs.s, target.s, SCALE.response, SCALE.damping, dt);
    if (Math.abs(target.s - springs.s.position) < 0.001 && Math.abs(springs.s.velocity) < SCALE_EPS) {
      springs.s.position = target.s;
      springs.s.velocity = 0;
    }
  };

  const settled = (record) => {
    const { springs, target } = record;
    for (const key of ['x', 'y', 'w', 'h']) {
      if (Math.abs(springs[key].velocity) > V_EPS || Math.abs(target[key] - springs[key].position) > POS_SNAP) return false;
    }
    return Math.abs(springs.s.velocity) <= SCALE_EPS && Math.abs(target.s - springs.s.position) <= 0.001;
  };

  const tick = (time) => {
    rafId = 0;
    const dt = lastTime ? Math.min((time - lastTime) / 1000, 0.032) : 0.016;
    lastTime = time;
    let moving = false;
    for (const record of [...records]) {
      if (!record.lens.isConnected) { records.delete(record); continue; }
      stepRecord(record, dt);
      writeLens(record);
      if (!settled(record)) moving = true;
    }
    if (moving || pressRecord) {
      rafId = win.requestAnimationFrame?.(tick) || 0;
    } else {
      lastTime = 0;
    }
  };

  function kick() {
    if (!rafId && win.requestAnimationFrame) {
      lastTime = 0;
      rafId = win.requestAnimationFrame(tick);
    }
  }

  const ensureRecord = (container) => {
    const existing = findRecord(container);
    if (existing) return existing;
    try {
      if (win.getComputedStyle(container).position === 'static') container.style.position = 'relative';
    } catch (_) { /* Keep going; absolute lens still anchors to the padding box. */ }
    const lens = doc.createElement('div');
    lens.className = 'liquid-hover-lens';
    lens.setAttribute('aria-hidden', 'true');
    container.prepend(lens);
    const springs = {};
    for (const key of ['x', 'y', 'w', 'h']) springs[key] = { position: 0, velocity: 0 };
    springs.s = { position: 1, velocity: 0 };
    const record = {
      container,
      lens,
      itemEl: null,
      mode: 'idle',
      springs,
      target: { x: 0, y: 0, w: 0, h: 0, s: 1 },
      radius: '13px'
    };
    records.add(record);
    container.addEventListener('scroll', () => {
      if (record.itemEl && record.lens.isConnected) retarget(record);
    }, { passive: true });
    return record;
  };

  const pair = (node) => {
    const item = node?.closest?.(ITEM_SELECTOR);
    if (!item) return null;
    // Bind to the outermost registered container so nested lists (e.g. the
    // More-sections div inside the drawer nav) share a single lens.
    let container = null;
    let ancestor = item.parentElement;
    while (ancestor) {
      if (ancestor.matches?.(CONTAINER_SELECTOR)) container = ancestor;
      ancestor = ancestor.parentElement;
    }
    if (!container || !container.contains(item)) return null;
    return { item, container };
  };

  const onOver = (event) => {
    if (event.pointerType === 'touch') return;
    const found = pair(event.target);
    if (!found) return;
    const record = ensureRecord(found.container);
    if (record.mode === 'press') return;
    if (record.itemEl === found.item && record.mode === 'hover') return;
    record.itemEl = found.item;
    record.mode = 'hover';
    retarget(record);
  };

  const onOut = (event) => {
    if (event.pointerType === 'touch') return;
    const found = pair(event.target);
    if (!found) return;
    const related = event.relatedTarget;
    if (related && related.nodeType === 1 && found.container.contains(related)) return;
    const record = findRecord(found.container);
    if (!record || record.mode === 'press') return;
    record.itemEl = activeItem(found.container);
    record.mode = 'idle';
    retarget(record);
  };

  const onDown = (event) => {
    const found = pair(event.target);
    if (!found) return;
    const record = ensureRecord(found.container);
    record.itemEl = found.item;
    record.mode = 'press';
    pressRecord = record;
    pressPointerId = event.pointerId;
    buzz(10);
    retarget(record);
  };

  const onMove = (event) => {
    if (!pressRecord || event.pointerId !== pressPointerId) return;
    const found = pair(event.target);
    if (!found || found.container !== pressRecord.container) return;
    if (pressRecord.itemEl === found.item) return;
    pressRecord.itemEl = found.item;
    retarget(pressRecord);
  };

  const release = (event) => {
    if (!pressRecord || (event && event.pointerId !== pressPointerId)) return;
    const record = pressRecord;
    pressRecord = null;
    pressPointerId = null;
    record.mode = 'idle';
    retarget(record);
    // Let the app's click handler update active state, then rest on selection.
    win.setTimeout?.(() => {
      if (!record.lens.isConnected || record.mode !== 'idle') return;
      record.itemEl = activeItem(record.container);
      retarget(record);
    }, 0);
  };

  doc.addEventListener('pointerover', onOver, { passive: true });
  doc.addEventListener('pointerout', onOut, { passive: true });
  doc.addEventListener('pointerdown', onDown, { passive: true });
  doc.addEventListener('pointermove', onMove, { passive: true });
  doc.addEventListener('pointerup', release, { passive: true });
  doc.addEventListener('pointercancel', release, { passive: true });
}

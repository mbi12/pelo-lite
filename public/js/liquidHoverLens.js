// Liquid Glass hover lens for navigation lists — a faithful port of the
// bottom dock's interaction model (liquidDock.js): while pressed the lens
// follows the finger with rubber-banded edges and grows to 1.22x, haptics
// tick on press (14), item crossing (9), release (16) and commit
// ([18,40,26]), a shine sweeps on release, and releasing onto a different
// item activates it — exactly like the dock's tabs. At rest it springs onto
// the active selection; hover previews items with the same rest spring.
// Same constants, sub-stepped integration, idle-stop discipline.
const springStep = (state, target, response, dampingRatio, dt) => {
  const omega = (2 * Math.PI) / response;
  state.velocity += (omega * omega * (target - state.position) - 2 * dampingRatio * omega * state.velocity) * dt;
  state.position += state.velocity * dt;
};
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const CONTAINER_SELECTOR =
  '.sidebar-nav, .nav-more-items, .rail-options-items, .subtab-bar, ' +
  '.auth-tabs-grid, .subject-pills-bar, #chat-room-list-items';
const ITEM_SELECTOR = 'button, a[href], [role="button"], summary';
const ACTIVE_SELECTOR = '.is-active, [aria-current="page"], [aria-selected="true"]';
// Spring constants copied from liquidDock.js so every surface feels identical.
const FOLLOW = { response: 0.17, damping: 0.90 }; // while pressed (finger tracking)
const REST = { response: 0.34, damping: 0.74 }; // gliding to rest
const SCALE = { response: 0.28, damping: 0.70 };
const DRAG_SCALE = 1.22; // dock's pressed lens growth
const V_EPS = 0.35;
const SCALE_EPS = 0.002;
const POS_EPS = 0.08;
const SCALE_POS_EPS = 0.001;

let installed = false;
let refDoc = null;
let refWin = null;
let ensureFn = null;

const outermost = (node) => {
  let container = null;
  let ancestor = node && node.nodeType === 1 ? node : node?.parentElement;
  while (ancestor) {
    if (ancestor.matches?.(CONTAINER_SELECTOR)) container = ancestor;
    ancestor = ancestor.parentElement;
  }
  return container;
};

export function installLiquidHoverLens(doc = document, win = window) {
  if (installed) return;
  installed = true;
  refDoc = doc;
  refWin = win;

  const records = new Set();
  let rafId = 0;
  let lastFrame = 0;
  let pressRecord = null;
  let pressPointerId = null;
  let reduceQuery = null;
  try {
    reduceQuery = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  } catch (_) { /* Older WebViews: assume motion is allowed. */ }

  const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  const buzz = (pattern = 10, force = false) => {
    if (!canVibrate) return;
    const now = Number(win.performance?.now?.() || Date.now());
    if (!force && now - (buzz.last || 0) < 70) return;
    buzz.last = now;
    try { navigator.vibrate(pattern); } catch (_) { /* Haptics are optional. */ }
  };

  const itemsOf = (container) =>
    [...container.querySelectorAll(ITEM_SELECTOR)].filter((el) => el.getBoundingClientRect().width > 0);

  const centerOf = (container, el) => {
    const cr = container.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    return { cx: er.left - cr.left + er.width / 2, cy: er.top - cr.top + er.height / 2, w: er.width, h: er.height };
  };

  const activeEl = (container) => {
    const el = container.querySelector(ACTIVE_SELECTOR);
    return el && el.matches(ITEM_SELECTOR) && el.getBoundingClientRect().width > 0 ? el : null;
  };

  const nearestItem = (container, x, y) => {
    const items = itemsOf(container);
    let best = null;
    let bestD = Infinity;
    for (const item of items) {
      const box = item.getBoundingClientRect();
      const dx = box.left + box.width / 2 - x;
      const dy = box.top + box.height / 2 - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = item; }
    }
    return best;
  };

  const listAxis = (container, anchor) => {
    const items = itemsOf(container);
    if (items.length < 2 || !anchor) return 'vertical';
    const first = centerOf(container, items[0]);
    const last = centerOf(container, items[items.length - 1]);
    return Math.abs(last.cy - first.cy) >= Math.abs(last.cx - first.cx) ? 'vertical' : 'horizontal';
  };

  // Dock's rubber-band: beyond the first/last item center the finger target
  // eases off with a 18px asymptotic give instead of hard-clamping.
  const rubber = (value, first, last) => {
    if (value < first) return first - 18 * (1 - Math.exp(-(first - value) / 48));
    if (value > last) return last + 18 * (1 - Math.exp(-(value - last) / 48));
    return value;
  };

  const setPop = (record, element) => {
    if (record.popEl === element) return;
    record.popEl?.classList.remove('is-lens-active');
    element?.classList.add('is-lens-active');
    record.popEl = element;
  };

  const writeLens = (record) => {
    const { springs } = record;
    const w = springs.w.position;
    const h = springs.h.position;
    const speedX = clamp(Math.abs(springs.x.velocity) / 3200, 0, 0.18);
    const speedY = clamp(Math.abs(springs.y.velocity) / 3200, 0, 0.18);
    const s = springs.s.position;
    const sx = s * (1 + speedX - speedY * 0.5);
    const sy = s * (1 + speedY - speedX * 0.5);
    const lensX = springs.x.position - w / 2;
    const lensY = springs.y.position - h / 2;
    record.lens.style.width = `${w}px`;
    record.lens.style.height = `${h}px`;
    record.lens.style.transform =
      `translate3d(${lensX.toFixed(2)}px, ${lensY.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
    record.lens.style.borderRadius = record.radius;
    if (record.pointerX != null) {
      record.lens.style.setProperty(
        '--liquid-light-x',
        `${clamp(((record.pointerX - lensX) / Math.max(w, 1)) * 100, 0, 100).toFixed(1)}%`
      );
      record.lens.style.setProperty(
        '--liquid-light-y',
        `${clamp(((record.pointerY - lensY) / Math.max(h, 1)) * 100, 0, 100).toFixed(1)}%`
      );
    }
  };

  const snapRecord = (record) => {
    for (const key of ['x', 'y', 'w', 'h']) {
      record.springs[key].position = record.target[key];
      record.springs[key].velocity = 0;
    }
    record.springs.s.position = record.target.s;
    record.springs.s.velocity = 0;
    writeLens(record);
  };

  const aim = (record) => {
    record.lens.classList.add('is-on');
    if (reduceQuery?.matches) { snapRecord(record); return; }
    kick();
  };

  const aimItem = (record, item, pressing) => {
    if (!item) return;
    const box = centerOf(record.container, item);
    record.target = { x: box.cx, y: box.cy, w: box.w, h: box.h, s: pressing ? DRAG_SCALE : 1 };
    record.radius = refWin.getComputedStyle(item).borderRadius || '13px';
    aim(record);
  };

  // Dock's targets() while dragging: the lens position IS the finger
  // (rubber-banded along the list axis), with a small perpendicular wobble
  // around the active item, scaled up to 1.22.
  const aimFinger = (record) => {
    const items = itemsOf(record.container);
    if (!items.length) return;
    const first = centerOf(record.container, items[0]);
    const last = centerOf(record.container, items[items.length - 1]);
    const anchor = activeEl(record.container) || record.previewEl || items[0];
    const anchorBox = centerOf(record.container, anchor);
    const fx = record.pointerX;
    const fy = record.pointerY;
    const axis = listAxis(record.container, anchor);
    let cx;
    let cy;
    if (axis === 'vertical') {
      cy = rubber(fy, first.cy, last.cy);
      cx = anchorBox.cx + clamp((fx - anchorBox.cx) * 0.18, -14, 14);
    } else {
      cx = rubber(fx, first.cx, last.cx);
      cy = anchorBox.cy + clamp((fy - anchorBox.cy) * 0.18, -9, 9);
    }
    const nearest = nearestItem(record.container, record.container.getBoundingClientRect().left + fx,
      record.container.getBoundingClientRect().top + fy) || anchor;
    const size = centerOf(record.container, nearest);
    record.target = { x: cx, y: cy, w: size.w, h: size.h, s: DRAG_SCALE };
    record.radius = refWin.getComputedStyle(nearest).borderRadius || '13px';
    aim(record);
  };

  const stepRecord = (record, dt) => {
    const { springs, target } = record;
    const glide = record.mode === 'press' ? FOLLOW : REST;
    for (const key of ['x', 'y', 'w', 'h']) {
      springStep(springs[key], target[key], glide.response, glide.damping, dt);
    }
    springStep(springs.s, target.s, SCALE.response, SCALE.damping, dt);
  };

  const moving = (record) => {
    if (record.mode === 'press') return true;
    const { springs, target } = record;
    for (const key of ['x', 'y', 'w', 'h']) {
      if (Math.abs(springs[key].velocity) > V_EPS || Math.abs(target[key] - springs[key].position) > POS_EPS) return true;
    }
    return Math.abs(springs.s.velocity) > SCALE_EPS || Math.abs(target.s - springs.s.position) > SCALE_POS_EPS;
  };

  const frame = (now) => {
    rafId = 0;
    let remaining = Math.min((now - lastFrame) / 1000, 0.05);
    lastFrame = now;
    let alive = false;
    const live = [...records].filter((record) => {
      if (record.lens.isConnected) return true;
      records.delete(record);
      return false;
    });
    if (!live.length) return;
    if (reduceQuery?.matches) {
      for (const record of live) snapRecord(record);
    } else {
      while (remaining > 0) {
        const dt = Math.min(remaining, 1 / 240);
        for (const record of live) stepRecord(record, dt);
        remaining -= dt;
      }
      for (const record of live) writeLens(record);
    }
    for (const record of live) if (moving(record)) alive = true;
    if (alive || pressRecord) rafId = win.requestAnimationFrame?.(frame) || 0;
    else lastFrame = 0;
  };

  function kick() {
    if (!rafId && win.requestAnimationFrame) {
      lastFrame = win.performance?.now?.() || Date.now();
      rafId = win.requestAnimationFrame(frame);
    }
  }

  const sweep = (record) => {
    if (reduceQuery?.matches) return;
    const lens = record.lens;
    lens.classList.remove('is-sweep');
    void lens.offsetWidth;
    lens.classList.add('is-sweep');
    win.clearTimeout?.(record.sweepTimer);
    record.sweepTimer = win.setTimeout?.(() => lens.classList.remove('is-sweep'), 700);
  };

  const ensureRecord = (container) => {
    for (const record of records) if (record.container === container) return record;
    try {
      if (win.getComputedStyle(container).position === 'static') container.style.position = 'relative';
    } catch (_) { /* Absolute lens still anchors to the padding box. */ }
    const lens = doc.createElement('div');
    lens.className = 'liquid-hover-lens';
    lens.setAttribute('aria-hidden', 'true');
    const shine = doc.createElement('span');
    shine.className = 'liquid-hover-shine';
    shine.setAttribute('aria-hidden', 'true');
    lens.appendChild(shine);
    container.prepend(lens);
    const springs = {};
    for (const key of ['x', 'y', 'w', 'h']) springs[key] = { position: 0, velocity: 0 };
    springs.s = { position: 1, velocity: 0 };
    const record = {
      container,
      lens,
      mode: 'idle',
      itemEl: null,
      previewEl: null,
      popEl: null,
      pressedEl: null,
      pointerX: null,
      pointerY: null,
      springs,
      target: { cx: 0, cy: 0, w: 0, h: 0, s: 1 },
      radius: '13px',
      sweepTimer: 0
    };
    records.add(record);
    container.addEventListener('scroll', () => {
      if (!record.lens.isConnected || record.mode === 'press') return;
      const anchor = record.itemEl && record.itemEl.isConnected ? record.itemEl : activeEl(container);
      if (anchor) aimItem(record, anchor, false);
    }, { passive: true });
    // Rest immediately on the active selection, like the dock's measure().
    const restNow = activeEl(container);
    if (restNow) {
      record.itemEl = restNow;
      record.previewEl = restNow;
      setPop(record, restNow);
      const box = centerOf(container, restNow);
      record.target = { x: box.cx, y: box.cy, w: box.w, h: box.h, s: 1 };
      record.radius = win.getComputedStyle(restNow).borderRadius || '13px';
      for (const key of ['x', 'y', 'w', 'h']) {
        record.springs[key].position = record.target[key];
        record.springs[key].velocity = 0;
      }
      writeLens(record);
      lens.classList.add('is-on');
    }
    return record;
  };
  ensureFn = ensureRecord;

  const restOnActive = (record) => {
    record.mode = 'idle';
    const active = activeEl(record.container);
    record.itemEl = active;
    record.previewEl = active;
    setPop(record, active);
    if (active && record.lens.isConnected) aimItem(record, active, false);
    else record.lens.classList.remove('is-on');
  };

  const previewNearest = (record, clientX, clientY) => {
    const nearest = nearestItem(record.container, clientX, clientY);
    if (nearest && nearest !== record.previewEl) {
      const crossing = record.mode === 'press' && record.previewEl;
      record.previewEl = nearest;
      setPop(record, nearest);
      if (crossing) buzz(9);
      return true;
    }
    return false;
  };

  const onOver = (event) => {
    if (event.pointerType === 'touch') return;
    if (pressRecord) return;
    const container = outermost(event.target);
    if (!container) return;
    const record = ensureRecord(container);
    if (record.mode === 'press') return;
    const cr = container.getBoundingClientRect();
    record.pointerX = event.clientX - cr.left;
    record.pointerY = event.clientY - cr.top;
    record.mode = 'hover';
    previewNearest(record, event.clientX, event.clientY);
    const item = record.previewEl || activeEl(container);
    if (item) { record.itemEl = item; aimItem(record, item, false); }
  };

  const onMove = (event) => {
    if (pressRecord) {
      if (event.pointerId !== pressPointerId) return;
      const cr = pressRecord.container.getBoundingClientRect();
      pressRecord.pointerX = event.clientX - cr.left;
      pressRecord.pointerY = event.clientY - cr.top;
      previewNearest(pressRecord, event.clientX, event.clientY);
      aimFinger(pressRecord);
      return;
    }
    if (event.pointerType === 'touch') return;
    const container = outermost(event.target);
    if (!container) return;
    const record = ensureRecord(container);
    if (record.mode === 'press') return;
    const cr = container.getBoundingClientRect();
    record.pointerX = event.clientX - cr.left;
    record.pointerY = event.clientY - cr.top;
    record.mode = 'hover';
    const changed = previewNearest(record, event.clientX, event.clientY);
    const item = record.previewEl || activeEl(container);
    if (item && (changed || record.itemEl !== item || !record.lens.classList.contains('is-on'))) {
      record.itemEl = item;
      aimItem(record, item, false);
    } else {
      kick(); // keep the finger light tracking even when the target is unchanged
    }
  };

  const onOut = (event) => {
    if (event.pointerType === 'touch') return;
    if (pressRecord) return;
    const container = outermost(event.target);
    if (!container) return;
    const related = event.relatedTarget;
    if (related && related.nodeType === 1 && outermost(related) === container) return;
    const record = [...records].find((r) => r.container === container);
    if (!record || record.mode === 'press') return;
    restOnActive(record);
  };

  const onDown = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const container = outermost(event.target);
    if (!container) return;
    if (pressRecord) return; // one finger at a time, like the dock
    const record = ensureRecord(container);
    const cr = container.getBoundingClientRect();
    record.pointerX = event.clientX - cr.left;
    record.pointerY = event.clientY - cr.top;
    record.mode = 'press';
    record.pressedEl = event.target?.closest?.(ITEM_SELECTOR) || null;
    if (record.pressedEl && !container.contains(record.pressedEl)) record.pressedEl = null;
    pressRecord = record;
    pressPointerId = event.pointerId;
    buzz(14);
    previewNearest(record, event.clientX, event.clientY);
    record.lens.classList.add('is-pressed');
    aimFinger(record);
  };

  const onRelease = (event) => {
    if (!pressRecord || (event && event.pointerId !== pressPointerId)) return;
    const record = pressRecord;
    const cancelled = event?.type === 'pointercancel';
    pressRecord = null;
    pressPointerId = null;
    record.mode = 'idle';
    record.lens.classList.remove('is-pressed');
    let destination = null;
    if (!cancelled && event) {
      const under = doc.elementFromPoint?.(event.clientX, event.clientY);
      if (under && outermost(under) === record.container) {
        const found = under.closest?.(ITEM_SELECTOR);
        if (found && record.container.contains(found) && !found.disabled) destination = found;
      }
    }
    if (destination && destination !== record.pressedEl) {
      // Dock commit: releasing on a different item activates it.
      buzz([18, 40, 26], true);
      sweep(record);
      restOnActive(record);
      win.setTimeout?.(() => destination.click(), 0);
      return;
    }
    buzz(16, true);
    sweep(record);
    restOnActive(record);
    // Let click handlers update active state, then rest on the new selection.
    win.setTimeout?.(() => {
      if (record.lens.isConnected && record.mode === 'idle') restOnActive(record);
    }, 0);
  };

  const onFocusIn = (event) => {
    const container = outermost(event.target);
    if (!container) return;
    const item = event.target?.closest?.(ITEM_SELECTOR);
    if (!item || !container.contains(item) || pressRecord) return;
    const record = ensureRecord(container);
    if (record.mode === 'press') return;
    record.mode = 'hover';
    record.previewEl = item;
    setPop(record, item);
    record.itemEl = item;
    aimItem(record, item, false);
  };

  doc.addEventListener('pointerover', onOver, { passive: true });
  doc.addEventListener('pointerout', onOut, { passive: true });
  doc.addEventListener('pointermove', onMove, { passive: true });
  doc.addEventListener('pointerdown', onDown, { passive: true });
  doc.addEventListener('pointerup', onRelease, { passive: true });
  doc.addEventListener('pointercancel', onRelease, { passive: true });
  doc.addEventListener('focusin', onFocusIn, { passive: true });
  // A press interrupted by window blur would otherwise stay "dragging" forever.
  win.addEventListener?.('blur', () => onRelease(null), { passive: true });
}

// Called after every app render: nav containers are rebuilt with innerHTML,
// so recreated surfaces get their resting lens back (the dock's measure()).
export function notifyLiquidHoverLens() {
  if (!installed || !refDoc) return;
  const containers = [...refDoc.querySelectorAll(CONTAINER_SELECTOR)].filter((container) => {
    let ancestor = container.parentElement;
    while (ancestor) {
      if (ancestor.matches?.(CONTAINER_SELECTOR)) return false;
      ancestor = ancestor.parentElement;
    }
    return true;
  });
  for (const container of containers) {
    const exists = [...container.children].some((child) => child.classList?.contains('liquid-hover-lens'));
    if (!exists) ensureFn?.(container);
  }
}

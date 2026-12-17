// Liquid Glass bottom dock. This is an enhancement for the existing role-based
// mobile navigation: native buttons remain focusable and clickable, while a
// spring-driven glass lens follows touch/mouse input. No continuous animation
// runs after the dock settles.
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const springStep = (state, target, response, dampingRatio, dt) => {
  const omega = (2 * Math.PI) / response;
  state.velocity += (omega * omega * (target - state.position) - 2 * dampingRatio * omega * state.velocity) * dt;
  state.position += state.velocity * dt;
};
export const nearestLiquidTab = (items, x) => {
  if (!items.length) return 0;
  let best = 0;
  let bestDistance = Infinity;
  items.forEach((item, index) => {
    const distance = Math.abs(x - item.centerX);
    if (distance < bestDistance) { bestDistance = distance; best = index; }
  });
  return best;
};

let activeCleanup = null;
let activeDockSync = null;

// Keep the selected lens aligned after a workspace redraw. Route changes should
// not drag a stretched lens across neighboring tabs or leave it mid-transition.
export function notifyLiquidTabbar() {
  activeDockSync?.();
}

export function enhanceLiquidTabbar(bar, doc = document, win = window) {
  activeCleanup?.();
  activeCleanup = null;
  if (!bar || bar.dataset.liquidDock === 'disabled') return () => {};

  const buttons = [...bar.querySelectorAll('.mob-tab-btn')];
  if (buttons.length < 2) return () => {};

  const listeners = [];
  let destroyed = false;
  let dragging = false;
  let pointerId = null;
  let suppressNativeButton = null;
  let previewIndex = Math.max(0, buttons.findIndex(button => button.classList.contains('is-active')));
  if (previewIndex < 0) previewIndex = 0;

  const reducedMotion = Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  const buzz = (pattern = 10, force = false) => {
    if (!canVibrate) return;
    const now = Number(win.performance?.now?.() || Date.now());
    if (!force && now - (buzz.last || 0) < 70) return;
    buzz.last = now;
    try { navigator.vibrate(pattern); } catch (_) { /* Haptics are optional. */ }
  };

  const lens = doc.createElement('div');
  lens.className = 'liquid-tab-lens';
  lens.setAttribute('aria-hidden', 'true');
  const clone = doc.createElement('div');
  clone.className = 'liquid-tab-clone';
  clone.setAttribute('aria-hidden', 'true');
  clone.inert = true;
  const cloneBar = doc.createElement('div');
  cloneBar.className = 'liquid-tab-clone-bar';
  buttons.forEach((button, index) => {
    const item = doc.createElement('span');
    item.className = `liquid-tab-clone-item${index === previewIndex ? ' is-selected' : ''}`;
    item.innerHTML = button.innerHTML;
    cloneBar.appendChild(item);
  });
  clone.appendChild(cloneBar);
  lens.appendChild(clone);
  const shine = doc.createElement('span');
  shine.className = 'liquid-tab-shine';
  shine.setAttribute('aria-hidden', 'true');
  lens.appendChild(shine);
  bar.prepend(lens);

  let sweepTimer = 0;
  const sweep = () => {
    if (reducedMotion) return;
    lens.classList.remove('is-sweep');
    void lens.offsetWidth;
    lens.classList.add('is-sweep');
    win.clearTimeout?.(sweepTimer);
    sweepTimer = win.setTimeout?.(() => lens.classList.remove('is-sweep'), 700);
  };

  const cloneItems = [...cloneBar.querySelectorAll('.liquid-tab-clone-item')];
  const setPreview = (index) => {
    const changed = index !== previewIndex;
    previewIndex = index;
    cloneItems.forEach((item, itemIndex) => item.classList.toggle('is-selected', itemIndex === index));
    if (changed && !reducedMotion) {
      const item = cloneItems[index];
      if (item) {
        item.classList.remove('is-tap-ripple');
        void item.offsetWidth;
        item.classList.add('is-tap-ripple');
        win.setTimeout?.(() => item.classList.remove('is-tap-ripple'), 520);
      }
    }
  };

  let items = [];
  let lensWidth = 72;
  let lensHeight = 60;
  const X = { position: 0, velocity: 0 };
  const Y = { position: 0, velocity: 0 };
  const Scale = { position: 1, velocity: 0 };
  let raf = 0;
  let lastFrame = 0;
  let fingerX = 0;
  let fingerY = 0;

  const selectedIndex = () => Math.max(0, buttons.findIndex(button => button.classList.contains('is-active')));
  const targets = () => {
    const index = selectedIndex();
    if (!dragging) {
      const item = items[index] || items[0];
      return item ? { x: item.centerX, y: item.centerY, scale: 1 } : null;
    }
    const first = items[0], last = items[items.length - 1];
    let x = fingerX;
    if (first && last) {
      if (x < first.centerX) x = first.centerX - 24 * (1 - Math.exp(-(first.centerX - x) / 42));
      if (x > last.centerX) x = last.centerX + 24 * (1 - Math.exp(-(x - last.centerX) / 42));
    }
    const selected = items[index] || items[0];
    return selected ? { x, y: selected.centerY + clamp((fingerY - selected.centerY) * 0.18, -9, 9), scale: 1.22 } : null;
  };

  const render = () => {
    const target = targets();
    if (!target) return false;
    const lensX = X.position - lensWidth / 2;
    const lensY = Y.position - lensHeight / 2;
    // Keep the selection bubble circular while it moves. Velocity-based
    // stretching made the lens look oversized and distorted on slower phones.
    lens.style.transform = `translate3d(${lensX.toFixed(2)}px, ${lensY.toFixed(2)}px, 0) scale(${Scale.position.toFixed(4)})`;
    clone.style.transform = `translate3d(${(-lensX).toFixed(2)}px, ${(-lensY).toFixed(2)}px, 0)`;
    lens.style.setProperty('--liquid-light-x', `${clamp(((fingerX - lensX) / lensWidth) * 100, 0, 100).toFixed(1)}%`);
    lens.style.setProperty('--liquid-light-y', `${clamp(((fingerY - lensY) / lensHeight) * 100, 0, 100).toFixed(1)}%`);
    return dragging || Math.abs(X.velocity) > 0.35 || Math.abs(Y.velocity) > 0.35 || Math.abs(Scale.velocity) > 0.002 ||
      Math.abs(X.position - target.x) > 0.08 || Math.abs(Y.position - target.y) > 0.08 || Math.abs(Scale.position - target.scale) > 0.001;
  };

  const frame = (now) => {
    raf = 0;
    const target = targets();
    if (!target || destroyed) return;
    if (reducedMotion) {
      X.position = target.x; Y.position = target.y; Scale.position = target.scale; X.velocity = Y.velocity = Scale.velocity = 0;
    } else {
      let remaining = Math.min((now - lastFrame) / 1000, 0.05);
      lastFrame = now;
      while (remaining > 0) {
        const dt = Math.min(remaining, 1 / 240);
        springStep(X, target.x, dragging ? 0.22 : 0.34, dragging ? 0.88 : 0.74, dt);
        springStep(Y, target.y, dragging ? 0.22 : 0.34, dragging ? 0.88 : 0.74, dt);
        springStep(Scale, target.scale, 0.28, 0.70, dt);
        remaining -= dt;
      }
    }
    if (render()) raf = win.requestAnimationFrame(frame);
  };
  const kick = () => {
    if (destroyed || raf) return;
    lastFrame = win.performance?.now?.() || Date.now();
    raf = win.requestAnimationFrame(frame);
  };
  const syncSelectedTab = () => {
    if (destroyed || !bar.isConnected) return;
    if (raf) { win.cancelAnimationFrame?.(raf); raf = 0; }
    dragging = false;
    pointerId = null;
    lens.classList.remove('is-pressed');
    const selected = items[selectedIndex()] || items[0];
    if (!selected) return;
    setPreview(selected.index);
    X.position = selected.centerX;
    Y.position = selected.centerY;
    Scale.position = 1;
    X.velocity = Y.velocity = Scale.velocity = 0;
    render();
  };
  activeDockSync = syncSelectedTab;

  const measure = () => {
    if (destroyed || !bar.isConnected) return;
    const barRect = bar.getBoundingClientRect();
    items = buttons.map((button, index) => {
      const rect = button.getBoundingClientRect();
      return { index, centerX: rect.left - barRect.left + rect.width / 2, centerY: rect.top - barRect.top + rect.height / 2, width: rect.width, height: rect.height };
    });
    const firstWidth = items[0]?.width || 72;
    const firstHeight = items[0]?.height || 56;
    lensWidth = Math.round(firstWidth + 4);
    lensHeight = Math.round(firstHeight + 6);
    lens.style.width = `${lensWidth}px`;
    lens.style.height = `${lensHeight}px`;
    clone.style.width = `${Math.round(barRect.width)}px`;
    clone.style.height = `${Math.round(barRect.height)}px`;
    const selected = items[selectedIndex()] || items[0];
    if (selected && !dragging) {
      X.position = selected.centerX; Y.position = selected.centerY; Scale.position = 1; X.velocity = Y.velocity = Scale.velocity = 0;
    }
    render();
    win.requestAnimationFrame?.(() => { if (!destroyed) lens.classList.add('is-ready'); });
  };

  const updatePointer = (event) => {
    const rect = bar.getBoundingClientRect();
    fingerX = event.clientX - rect.left;
    fingerY = event.clientY - rect.top;
  };
  const nearestFromFinger = () => nearestLiquidTab(items, clamp(fingerX, items[0]?.centerX || 0, items[items.length - 1]?.centerX || fingerX));
  const onPointerDown = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    updatePointer(event);
    if (!items.length) measure();
    dragging = true;
    pointerId = event.pointerId;
    buzz(14);
    try { bar.setPointerCapture?.(pointerId); } catch (_) { /* Older WebViews can still drag. */ }
    setPreview(nearestFromFinger());
    lens.classList.add('is-pressed');
    kick();
  };
  const onPointerMove = (event) => {
    if (!dragging || event.pointerId !== pointerId) return;
    updatePointer(event);
    const next = nearestFromFinger();
    if (next !== previewIndex) {
      setPreview(next);
      buzz(9);
    }
    kick();
  };
  const onPointerEnd = (event) => {
    if (!dragging || event.pointerId !== pointerId) return;
    updatePointer(event);
    const destination = event.type === 'pointercancel' ? selectedIndex() : nearestFromFinger();
    dragging = false;
    pointerId = null;
    lens.classList.remove('is-pressed');
    setPreview(destination);
    sweep();
    if (destination !== selectedIndex()) {
      suppressNativeButton = buttons[destination];
      buzz([18, 40, 26], true);
      buttons[destination].click();
      win.setTimeout?.(() => { suppressNativeButton = null; }, 350);
    } else {
      buzz(16, true);
      kick();
    }
  };
  const blockTrailingNativeClick = (event) => {
    if (!suppressNativeButton || event.isTrusted === false || !suppressNativeButton.contains(event.target)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressNativeButton = null;
  };
  const onFocus = (event) => {
    const index = buttons.indexOf(event.target);
    if (index >= 0) { setPreview(index); kick(); }
  };

  const listen = (type, handler, options = { passive: true }) => {
    bar.addEventListener(type, handler, options);
    listeners.push([bar, type, handler, options]);
  };
  listen('pointerdown', onPointerDown);
  listen('pointermove', onPointerMove);
  listen('pointerup', onPointerEnd);
  listen('pointercancel', onPointerEnd);
  buttons.forEach((button) => {
    button.addEventListener('focus', onFocus);
    listeners.push([button, 'focus', onFocus, undefined]);
  });
  doc.addEventListener('click', blockTrailingNativeClick, true);
  listeners.push([doc, 'click', blockTrailingNativeClick, true]);

  const resize = () => { measure(); };
  win.addEventListener?.('resize', resize, { passive: true });
  win.visualViewport?.addEventListener('resize', resize, { passive: true });
  listeners.push([win, 'resize', resize, { passive: true }]);
  if (win.visualViewport) listeners.push([win.visualViewport, 'resize', resize, { passive: true }]);

  // Hide the dock while scrolling down (more content room), glide it back on scroll-up.
  let lastScrollY = doc.scrollingElement?.scrollTop ?? win.scrollY ?? 0;
  let scrollFrame = 0;
  const onScroll = () => {
    const y = doc.scrollingElement?.scrollTop ?? win.scrollY ?? 0;
    const delta = y - lastScrollY;
    lastScrollY = y;
    if (scrollFrame) return;
    scrollFrame = win.requestAnimationFrame?.(() => {
      scrollFrame = 0;
      if (destroyed) return;
      if (delta > 6 && y > 110) bar.classList.add('is-dock-hidden');
      else if (delta < -6 || y < 60) bar.classList.remove('is-dock-hidden');
    });
  };
  win.addEventListener?.('scroll', onScroll, { passive: true });
  listeners.push([win, 'scroll', onScroll, { passive: true }]);

  const cleanup = () => {
    destroyed = true;
    if (activeDockSync === syncSelectedTab) activeDockSync = null;
    if (raf) win.cancelAnimationFrame?.(raf);
    listeners.forEach(([node, type, handler, options]) => node.removeEventListener(type, handler, options));
    lens.remove();
  };
  activeCleanup = cleanup;
  measure();
  win.requestAnimationFrame?.(() => setPreview(selectedIndex()));
  return cleanup;
}

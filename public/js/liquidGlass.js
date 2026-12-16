// Touch/mouse-tracking Liquid Glass feedback. The light follows the pointer;
// the control itself never moves, scales or changes size. Styles are static
// CSS variables updated from direct user input, with no continuous animation.
const PRESSABLE_SELECTOR = "button, input[type='button'], input[type='submit'], input[type='reset'], summary, [role='button']";

export function installLiquidGlassPointer(doc = document, win = window) {
  const reducedMotion = Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const listeners = [];
  if (reducedMotion) return () => {};

  const enabledButton = (target) => {
    const node = target?.closest ? target : target?.parentElement;
    const button = node?.closest?.(PRESSABLE_SELECTOR);
    if (!button || button.matches(':disabled') || button.closest('[aria-disabled="true"]')) return null;
    // The side navigation panel (mobile drawer + desktop rail) opts out of
    // the liquid light — it read as a distracting "thingy" there.
    if (button.closest?.('.mobile-drawer-panel, .sidebar-rail')) return null;
    return button;
  };

  const setLight = (button, point, strength) => {
    const rect = button.getBoundingClientRect?.();
    if (!rect || !Number.isFinite(rect.width) || !Number.isFinite(rect.height) || rect.width <= 0 || rect.height <= 0) return;
    const clientX = Number.isFinite(point?.clientX) ? point.clientX : rect.left + rect.width / 2;
    const clientY = Number.isFinite(point?.clientY) ? point.clientY : rect.top + rect.height / 2;
    const x = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
    button.style?.setProperty('--itutor-light-x', `${x.toFixed(2)}%`);
    button.style?.setProperty('--itutor-light-y', `${y.toFixed(2)}%`);
    button.style?.setProperty('--itutor-light-opacity', String(strength));
  };

  const clearButton = (button) => {
    button?.classList.remove('itutor-liquid-active');
    button?.style?.setProperty('--itutor-light-opacity', '0');
  };

  const activate = (button, point) => {
    if (!button) return;
    setLight(button, point, 1);
    button.classList.add('itutor-liquid-active');
  };

  const update = (event) => {
    const button = enabledButton(event.target);
    if (!button) return;
    setLight(button, event, button.classList.contains('itutor-liquid-active') ? 1 : 0.82);
  };

  const deactivate = (event) => {
    const button = enabledButton(event.target);
    if (!button) return;
    if (event.type === 'pointerout' && event.relatedTarget) {
      const inside = typeof button.contains === 'function' && button.contains(event.relatedTarget);
      if (inside) return;
    }
    clearButton(button);
  };

  const listen = (type, handler, options = { passive: true }) => {
    doc.addEventListener(type, handler, options);
    listeners.push([type, handler, options]);
  };

  if (win.PointerEvent) {
    listen('pointerdown', (event) => {
      if (event.isPrimary === false || (event.pointerType === 'mouse' && event.button !== 0)) return;
      activate(enabledButton(event.target), event);
    });
    listen('pointermove', update);
    listen('pointerover', update);
    listen('pointerout', deactivate);
    listen('pointerup', deactivate);
    listen('pointercancel', deactivate);
  } else {
    // Older iPhone Safari lacks Pointer Events. Track the touched control
    // itself so the light continues following the finger as it slides.
    let touchedButton = null;
    const pointFromTouch = (event) => event.changedTouches?.[0] || event.touches?.[0];
    listen('touchstart', (event) => {
      touchedButton = enabledButton(event.target);
      activate(touchedButton, pointFromTouch(event));
    });
    listen('touchmove', (event) => { if (touchedButton) setLight(touchedButton, pointFromTouch(event), 1); });
    const clearTouch = (event) => {
      if (!touchedButton) return;
      setLight(touchedButton, pointFromTouch(event), 0);
      clearButton(touchedButton);
      touchedButton = null;
    };
    listen('touchend', clearTouch);
    listen('touchcancel', clearTouch);
    listen('mousedown', (event) => { if (event.button === 0) activate(enabledButton(event.target), event); });
    listen('mousemove', update);
    listen('mouseover', update);
    listen('mouseout', deactivate);
    listen('mouseup', deactivate);
  }

  return () => listeners.forEach(([type, handler, options]) => doc.removeEventListener(type, handler, options));
}

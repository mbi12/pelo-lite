// Touch/mouse-tracking Liquid Glass feedback. The highlight follows the
// pointer over an enabled control; the control itself never moves, scales or
// changes size. All styling is static CSS variables updated on direct input.
const PRESSABLE_SELECTOR = "button, input[type='button'], input[type='submit'], input[type='reset'], summary, [role='button']";

export function installLiquidGlassPointer(doc = document, win = window) {
  const reducedMotion = win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const listeners = [];
  if (reducedMotion) return () => {};

  const enabledButton = (target) => {
    const node = target?.closest ? target : target?.parentElement;
    const button = node?.closest?.(PRESSABLE_SELECTOR);
    if (!button || button.matches(':disabled') || button.closest('[aria-disabled="true"]')) return null;
    return button;
  };

  const setLight = (button, event, strength) => {
    const rect = button.getBoundingClientRect?.();
    if (!rect || !Number.isFinite(rect.width) || !Number.isFinite(rect.height) || rect.width <= 0 || rect.height <= 0) return;
    const clientX = Number.isFinite(event.clientX) ? event.clientX : rect.left + rect.width / 2;
    const clientY = Number.isFinite(event.clientY) ? event.clientY : rect.top + rect.height / 2;
    const x = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
    button.style?.setProperty('--itutor-light-x', `${x.toFixed(2)}%`);
    button.style?.setProperty('--itutor-light-y', `${y.toFixed(2)}%`);
    button.style?.setProperty('--itutor-light-opacity', String(strength));
  };

  const activate = (event) => {
    if (event.isPrimary === false || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const button = enabledButton(event.target);
    if (!button) return;
    setLight(button, event, 1);
    button.classList.add('itutor-liquid-active');
  };

  const update = (event) => {
    const button = enabledButton(event.target);
    if (!button) return;
    setLight(button, event, button.classList.contains('itutor-liquid-active') ? 1 : 0.72);
  };

  const deactivate = (event) => {
    const button = enabledButton(event.target);
    if (!button) return;
    if (event.type === 'pointerout' && event.relatedTarget) {
      const inside = typeof button.contains === 'function' && button.contains(event.relatedTarget);
      if (inside) return;
    }
    button.classList.remove('itutor-liquid-active');
    button.style?.setProperty('--itutor-light-opacity', '0');
  };

  const listen = (type, handler, options = { passive: true }) => {
    doc.addEventListener(type, handler, options);
    listeners.push([type, handler, options]);
  };

  listen('pointerdown', activate);
  listen('pointermove', update);
  listen('pointerover', update);
  listen('pointerout', deactivate);
  listen('pointerup', deactivate);
  listen('pointercancel', deactivate);

  return () => listeners.forEach(([type, handler, options]) => doc.removeEventListener(type, handler, options));
}

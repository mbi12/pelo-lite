// Delegated press feedback starts on contact, not on release. Keyboard and
// assistive-technology clicks are handled separately without double feedback.
const BUTTON_SELECTOR = "button, input[type='button'], input[type='submit'], input[type='reset'], summary, [role='button']";

export function installButtonFeedback(doc = document, win = window) {
  const buttonTimers = new WeakMap();
  function showFeedback(event) {
    const target = event.target?.closest ? event.target : event.target?.parentElement;
    const button = target?.closest?.(BUTTON_SELECTOR);
    if (!button || button.matches(':disabled') || button.closest('[aria-disabled="true"]') ||
        win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const rect = button.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    // Re-trigger the finite animation on rapid successive clicks, without
    // changing an existing transform used to position the control.
    const previous = buttonTimers.get(button);
    if (previous) win.clearTimeout(previous);
    button.classList.remove('itutor-button-activated');
    void button.offsetWidth;
    button.classList.add('itutor-button-activated');
    buttonTimers.set(button, win.setTimeout(() => {
      button.classList.remove('itutor-button-activated');
      buttonTimers.delete(button);
    }, 400));

    const pulse = doc.createElement('span');
    pulse.className = 'itutor-button-pulse';
    pulse.setAttribute('aria-hidden', 'true');
    Object.assign(pulse.style, {
      left: `${rect.left}px`, top: `${rect.top}px`,
      width: `${rect.width}px`, height: `${rect.height}px`,
      borderRadius: win.getComputedStyle(button).borderRadius
    });
    const remove = () => pulse.remove();
    pulse.addEventListener('animationend', remove, { once: true });
    doc.body.appendChild(pulse);
    // A fallback covers interrupted animations and hidden documents.
    win.setTimeout(remove, 550);
  }
  const listeners = [];
  function listen(type, handler, options = true) {
    doc.addEventListener(type, handler, options);
    listeners.push([type, handler, options]);
  }
  if (win.PointerEvent) {
    listen('pointerdown', event => {
      if (event.isPrimary === false || (event.pointerType === 'mouse' && event.button !== 0)) return;
      showFeedback(event);
    });
  } else {
    // Older Safari lacks Pointer Events and can synthesize a mouse event after
    // touch. Ignore that synthetic mouse press so one tap gives one pulse.
    let lastTouch = -Infinity;
    listen('touchstart', event => { lastTouch = Date.now(); showFeedback(event); }, { capture: true, passive: true });
    listen('mousedown', event => {
      if (event.button !== 0 || Date.now() - lastTouch < 800) return;
      showFeedback(event);
    });
  }
  listen('click', event => { if (event.detail === 0) showFeedback(event); });
  return () => listeners.forEach(([type, handler, options]) => doc.removeEventListener(type, handler, options));
}

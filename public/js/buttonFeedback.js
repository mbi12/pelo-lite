// Delegated press feedback starts on contact, not on release. Keyboard and
// assistive-technology clicks are handled separately without double feedback.
const BUTTON_SELECTOR = "button, input[type='button'], input[type='submit'], input[type='reset'], summary, [role='button']";

export function installButtonFeedback(doc = document, win = window) {
  const active = new WeakMap();
  function showFeedback(event) {
    const target = event.target?.closest ? event.target : event.target?.parentElement;
    const button = target?.closest?.(BUTTON_SELECTOR);
    if (!button || button.matches(':disabled') || button.closest('[aria-disabled="true"]') ||
        win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    // Clear a previous effect before wrapping text again; never replace the
    // button or its existing elements, which may have their own handlers.
    const previous = active.get(button);
    if (previous) { win.clearTimeout(previous.timer); previous.cleanup(); }
    const labels = [];
    function collect(node) {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === 3 && /\S/.test(child.nodeValue || '')) {
          labels.push(child);
        } else if (child.nodeType === 1 &&
          !child.matches('svg, svg *, img, input, textarea, select, script, style, [aria-hidden="true"], [contenteditable="true"]')) {
          collect(child);
        }
      }
    }
    collect(button);
    const wrappers = labels.map(label => {
      const span = doc.createElement('span');
      span.className = 'itutor-animated-label';
      label.parentNode.insertBefore(span, label);
      span.appendChild(label);
      return span;
    });
    // Replaced inputs have no child text nodes; text-shadow affects their text
    // without moving or recolouring the button itself.
    const isInput = button.matches('input[type="button"], input[type="submit"], input[type="reset"]');
    if (isInput) button.classList.add('itutor-animated-input-text');
    if (!wrappers.length && !isInput) return;
    const cleanup = () => {
      for (const wrapper of wrappers) {
        const parent = wrapper.parentNode;
        if (!parent) continue;
        while (wrapper.firstChild) parent.insertBefore(wrapper.firstChild, wrapper);
        parent.removeChild(wrapper);
      }
      if (isInput) button.classList.remove('itutor-animated-input-text');
      active.delete(button);
    };
    active.set(button, { cleanup, timer: win.setTimeout(cleanup, 750) });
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
    // touch. Ignore that synthetic mouse press so one tap animates once.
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

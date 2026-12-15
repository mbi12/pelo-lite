// A delegated click handler also catches dynamically rendered controls and
// keyboard activation. The separate pulse survives an immediate app re-render.
const BUTTON_SELECTOR = "button, input[type='button'], input[type='submit'], input[type='reset'], summary, [role='button']";

export function installButtonFeedback(doc = document, win = window) {
  const buttonTimers = new WeakMap();
  function onClick(event) {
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
    }, 550));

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
    win.setTimeout(remove, 700);
  }
  doc.addEventListener('click', onClick, true);
  return () => doc.removeEventListener('click', onClick, true);
}

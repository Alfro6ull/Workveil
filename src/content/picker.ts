// The overlay never receives pointer events. Selecting an element leaves the
// site's DOM and its original link/form handlers intact after this session.
export function pickRegion(message: string, choose: (element: Element) => void, onCancel?: () => void) {
  const box = document.createElement('div');
  const hint = document.createElement('div');
  box.setAttribute('data-workveil-picker', 'outline');
  hint.setAttribute('data-workveil-picker', 'hint');
  hint.setAttribute('role', 'status');
  hint.textContent = message + ' · Esc 取消';
  document.documentElement.append(box, hint);
  let current: Element | undefined;

  function highlight(element: Element) {
    current = element;
    const rect = element.getBoundingClientRect();
    Object.assign(box.style, { top: rect.top + 'px', left: rect.left + 'px',
      width: rect.width + 'px', height: rect.height + 'px' });
  }
  function hover(event: PointerEvent) {
    if (event.target instanceof Element) highlight(event.target);
  }
  function click(event: MouseEvent) {
    if (!(event.target instanceof Element)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const selected = event.target;
    cancel();
    choose(selected);
  }
  function key(event: KeyboardEvent) {
    if (event.key !== 'Escape' && event.key !== 'Enter') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const selected = current ?? document.activeElement;
    cancel();
    if (event.key === 'Enter' && selected) choose(selected);
    else onCancel?.();
  }
  function cancel() {
    window.removeEventListener('pointermove', hover, true);
    window.removeEventListener('click', click, true);
    window.removeEventListener('keydown', key, true);
    box.remove();
    hint.remove();
  }
  window.addEventListener('pointermove', hover, true);
  window.addEventListener('click', click, true);
  window.addEventListener('keydown', key, true);
  return () => {
    const pending = hint.isConnected;
    cancel();
    if (pending) onCancel?.();
  };
}

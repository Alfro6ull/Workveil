const marker = 'data-workveil-video';
const keep = '[data-workveil-rule="keep"]';

// Fold known video players without navigating, cloning or moving their iframes.
function isPlayer(frame: HTMLIFrameElement) {
  if (frame.closest(keep) || !frame.hasAttribute('src') || frame.hasAttribute('srcdoc')) return false;
  try {
    const url = new URL(frame.src);
    return /^https?:$/.test(url.protocol) &&
      ((/^(?:www\.)?youtube(?:-nocookie)?\.com$/.test(url.hostname) && url.pathname.startsWith('/embed/')) ||
      (url.hostname === 'player.vimeo.com' && url.pathname.startsWith('/video/')));
  } catch { return false; }
}

function playerBox(frame: HTMLIFrameElement) {
  let box: HTMLElement = frame;
  // Collapse ratio spacers only when the wrapper contains nothing else.
  while (box.parentElement?.matches('div, figure, span') && box.parentElement.childElementCount === 1 &&
    !box.parentElement.textContent?.trim() && !box.parentElement.matches('[role], [tabindex], [data-workveil-rule]')) box = box.parentElement;
  return box;
}

export function createVideoAttachments() {
  const entries = new Map<HTMLIFrameElement, { box: HTMLElement; button: HTMLButtonElement }>();

  function toggle(box: HTMLElement, button: HTMLButtonElement, open: boolean) {
    box.setAttribute(marker, open ? 'open' : 'closed');
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? '收起视频' : '查看视频附件';
  }
  function remove(frame: HTMLIFrameElement) {
    const entry = entries.get(frame);
    if (!entry) return;
    entry.box.removeAttribute(marker);
    entry.button.remove();
    entries.delete(frame);
  }
  function update(root: Element) {
    const frames = new Set(root instanceof HTMLIFrameElement ? [root] : root.querySelectorAll('iframe'));
    for (const [frame, { box }] of entries) if (box !== frame && box.contains(root)) frames.add(frame);
    for (const frame of frames) {
      if (!isPlayer(frame)) { remove(frame); continue; }
      const entry = entries.get(frame);
      const box = playerBox(frame);
      if (entry?.box === box && entry.button.nextElementSibling === box) continue;
      remove(frame);
      if (box.closest('button, a[href]') || box.hasAttribute(marker) || !box.getClientRects().length) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('data-workveil-video-tools', '');
      if (frame.title) button.title = frame.title;
      if (box.id) button.setAttribute('aria-controls', box.id);
      button.addEventListener('click', event => {
        event.stopPropagation();
        toggle(box, button, box.getAttribute(marker) !== 'open');
      });
      box.before(button);
      entries.set(frame, { box, button });
      toggle(box, button, false);
    }
  }
  function collapse(target?: EventTarget | null) {
    let closed = false;
    for (const { box, button } of entries.values()) {
      if (box.getAttribute(marker) !== 'open' || (target && target !== button && !(target instanceof Node && box.contains(target)))) continue;
      toggle(box, button, false);
      if (target) button.focus({ preventScroll: true });
      closed = true;
    }
    return closed;
  }
  function prune() {
    for (const [frame, { box, button }] of entries) {
      if (!frame.isConnected || !box.contains(frame) || button.nextElementSibling !== box || box.querySelector(keep)) remove(frame);
    }
  }
  function clear() { for (const frame of entries.keys()) remove(frame); }
  return { update, collapse, prune, clear };
}

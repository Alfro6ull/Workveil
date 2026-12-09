import { imageTools } from './light-images';

const selector = '.carousel, .slick-slider, .swiper, [aria-roledescription="carousel"]';
const marker = 'data-workveil-carousel';
const artwork = 'a[href] [data-workveil-light-background], a[href] [style*="url(" i]';

function artworkOnly(slider: Element) {
  if (!slider.querySelector(artwork) || slider.closest('[data-workveil-rule="keep"]') ||
    slider.querySelector('img, video, svg[role="img"], table, form, input, iframe, [data-workveil-rule="keep"]')) return false;
  const walker = document.createTreeWalker(slider, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.textContent?.trim() && !node.parentElement?.closest('button, [role="button"], [role="tab"], style, script, [hidden], .sr-only')) return false;
  }
  return true;
}

function outerFrame(slider: Element) {
  let frame = slider;
  while (frame.parentElement?.matches('div:not([role]), center, figure') &&
    frame.parentElement.childElementCount === 1 &&
    !Array.from(frame.parentElement.childNodes).some(node => node instanceof Text && node.data.trim())) {
    frame = frame.parentElement;
  }
  return frame;
}

// Background-only slides have no img to attach a control to. One disclosure
// preserves the site's own slide controls and links, including cloned slides.
export function createCarousels() {
  const entries = new Map<Element, { frame: Element; toolbar: HTMLElement; button: HTMLButtonElement }>();

  function setOpen(frame: Element, button: HTMLButtonElement, open: boolean) {
    frame.setAttribute(marker, open ? 'open' : 'closed');
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? '收起轮播图' : '展开轮播图';
  }

  function remove(slider: Element) {
    const entry = entries.get(slider);
    if (!entry) return;
    entry.frame.removeAttribute(marker);
    entry.toolbar.remove();
    entries.delete(slider);
  }

  function update(root: Element) {
    if (document.documentElement.getAttribute('data-workveil-mode') !== 'compact') return;
    const sliders = new Set(root.querySelectorAll(selector));
    const ancestor = root.closest(selector);
    if (ancestor) sliders.add(ancestor);
    for (const slider of sliders) {
      const existing = entries.get(slider);
      if (!artworkOnly(slider)) {
        remove(slider);
        continue;
      }
      const frame = outerFrame(slider);
      if (existing?.frame === frame && existing.toolbar.nextElementSibling === frame) continue;
      remove(slider);
      if (frame.hasAttribute(marker) || frame.parentElement?.closest(`[${marker}]`)) continue;
      const toolbar = document.createElement('span');
      toolbar.setAttribute(imageTools, '');
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('data-workveil-carousel-toggle', '');
      if (frame.id) button.setAttribute('aria-controls', frame.id);
      button.addEventListener('click', event => {
        event.stopPropagation();
        setOpen(frame, button, frame.getAttribute(marker) !== 'open');
      });
      toolbar.append(button);
      frame.before(toolbar);
      entries.set(slider, { frame, toolbar, button });
      setOpen(frame, button, false);
    }
  }

  function collapse(target?: EventTarget | null) {
    let closed = false;
    for (const { frame, button } of entries.values()) {
      if (frame.getAttribute(marker) !== 'open') continue;
      const focused = target === button || (target instanceof Node && frame.contains(target));
      if (target && !focused) continue;
      setOpen(frame, button, false);
      if (focused) button.focus({ preventScroll: true });
      closed = true;
    }
    return closed;
  }

  function prune() {
    for (const [slider, { frame, toolbar }] of entries) {
      if (!slider.isConnected || !slider.matches(selector) || !frame.contains(slider) || !toolbar.isConnected) remove(slider);
    }
  }
  function changed(root: Element) {
    for (const [slider, { frame }] of entries) {
      if (frame.contains(root)) {
        update(slider);
        break;
      }
    }
  }
  function clear() {
    for (const slider of entries.keys()) remove(slider);
  }
  return { update, changed, collapse, prune, clear };
}

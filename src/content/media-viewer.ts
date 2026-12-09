const dialog = 'dialog, [role="dialog"], [aria-modal="true"], [popover]';
const backdrop = '#lightbox_shroud, #lightboxOverlay, .lightboxOverlay';
const viewer = ':is(div, section, aside):is(#lightbox_container, .fancybox-container, .fancybox__container, .glightbox-container, .pswp)';
const lightbox = ':is(div, section, aside):is(#lightbox, .lightbox)';
const customLayer = `${viewer}, ${lightbox}, ${backdrop}`;

// Some sites mount the original image and its backdrop as ordinary siblings of
// the document. An identically named in-flow gallery is still source content.
export function mediaViewerFrame(node: Element) {
  // Libraries may create these containers while closed and only position them on open.
  if (node.matches(backdrop)) return 'viewer-backdrop';
  if (node.matches(viewer)) return 'viewer';
  if (!node.matches(lightbox)) return;
  const position = getComputedStyle(node).position;
  if (position === 'fixed' || position === 'absolute') return 'viewer';
}

export function inMediaViewer(node: Element) {
  if (node.closest(dialog)) return true;
  for (let layer = node.closest(customLayer); layer; layer = layer.parentElement?.closest(customLayer) ?? null) {
    if (mediaViewerFrame(layer)) return true;
  }
  return false;
}

import { inMediaViewer } from './media-viewer';

export const imageLabel = 'data-workveil-image-label';
export const imageTools = 'data-workveil-image-tools';
export const imageBox = 'data-workveil-image-box';
export const mediaShell = 'data-workveil-media-shell';
export const mediaCard = 'data-workveil-media-card';
export const mediaGrid = 'data-workveil-media-grid';
export const mediaStack = 'data-workveil-media-stack';
export const stackCandidates = 'div[style*="position" i], figure[style*="position" i], .carousel, .gallery, .masonry';

const actions = 'a[href], button, label, summary, [role="link"], [role="button"], [role="tab"], [role="menuitem"], [role="option"], [contenteditable]:not([contenteditable="false"])';
// A focusable slide or article containing its own controls is a region. Putting
// its attachment before the region would add a new item to the site's grid.
const imageControl = `${actions}, [tabindex]:not([tabindex^="-"], [role], article, section, main, nav, aside):not(:has(:is(${actions}, h1, h2, h3, h4, p, input, select, textarea)))`;
const protectedImage = [
  'input', 'select', 'textarea',
  'pre', 'code', 'kbd', 'samp', 'svg', 'template', 'map', 'details:not([open])',
].join(', ');
const explicitDecoration = 'img[role="presentation"], img[role="none"], .flagicon img, .flag-icon img, .languages-flags .flag img';
const toolZone = 'label, form, [role="search"], [role="form"], [role="toolbar"], nav, [role="navigation"], #toc, .toc, .table-of-contents, [role="doc-toc"]';
const statusZone = '[role="status"], [role="alert"], [aria-live]:not([aria-live="off"]), [data-status], .status, .status-icon, .mw-message-box';
const statusLabel = /^(?:[✅☑❌⚠ℹ🚫✓✗✔✘]|(?:status|warning|enabled|disabled|available|unavailable|success|error|check mark|cross mark)\b|状态|警告|成功|失败|错误|在线|离线)/iu;
const wikiIconBox = '.mw-parser-output :is(.factorio-icon, .navbox-icon)';
const attachedFigure = 'figure, .gallerybox, .thumb, [typeof~="mw:File/Thumb"], [typeof~="mw:File/Frame"]';
const captions = 'figcaption, .gallerytext, .thumbcaption';
export const titledCards = 'li, [role="listitem"], [aria-roledescription="slide" i], .card, [class*="-card" i], [class*="card-" i]';
const ownUi = `[${imageLabel}], [${imageTools}], [data-workveil-decorative-emoji]`;

// Work up from a folded picture. Stop at mixed content, controls, or a collection
// of cards so the site's article, table and grid keep their own layout.
export function mediaWrapper(element: Element): 'shell' | 'card' | undefined {
  if (!element.matches('div, span, a[href], figure, li, article') ||
    element.matches('[role]:not([role="link"], [role="listitem"]), [contenteditable], [hidden], [aria-hidden="true"]') ||
    (element instanceof HTMLElement && Number.parseFloat(element.style.height) === 0 && element.style.overflow === 'hidden') ||
    element.closest('[data-workveil-rule="keep"]')) return;
  // An inactive slide still participates in the track's height calculation.
  const media = `[data-workveil-attachment="closed"], [data-workveil-attachment="open"], [aria-hidden="true"] [data-workveil-attachment="quiet"], [${mediaShell}], [${mediaStack}]`;
  const children = Array.from(element.children);
  if (!children.some(child => child.matches(media))) return;
  let labelled = false;
  for (const node of element.childNodes) {
    if (node instanceof Text && node.data.trim()) {
      if (node.length > 120) return;
      labelled = true;
    }
    if (!(node instanceof Element) || node.matches(media) || node.matches(ownUi)) continue;
    if (node.matches('br, script, style, template, noscript, [hidden], [data-workveil-attachment="quiet"]') ||
      (node instanceof HTMLImageElement && !node.getClientRects().length)) continue;
    if (node.matches('figcaption, .gallerytext, .thumbcaption')) {
      labelled = true;
      continue;
    }
    if (!node.matches('div, span, small, strong, b, em, a[href]') || node.childElementCount ||
      node.matches('[role], [aria-label], [tabindex], [contenteditable], [data-workveil-rule]') ||
      (node.textContent?.length ?? 0) > 120) return;
    if (node.textContent?.trim()) labelled = true;
  }
  return labelled ? 'card' : 'shell';
}

export function isMediaGrid(element: Element) {
  const item = `[${mediaCard}], [${mediaShell}]`;
  if (element.childElementCount < 2 || !element.firstElementChild?.matches(item)) return false;
  const allowed = `${item}, script, style, template`;
  if (!element.lastElementChild?.matches(allowed)) return false;
  return Array.from(element.children).every(child => child.matches(allowed)) &&
    ['grid', 'inline-grid'].includes(getComputedStyle(element).display);
}

// Layered banners reserve a rectangle and position every slide or hotspot
// absolutely within it. Keep forms, maps and data visualizations in place.
export function isLayeredMedia(element: Element) {
  if (!element.querySelector('img') || element.closest('[data-workveil-rule="keep"]') ||
    element.querySelector('form, table, video, svg[role="img"], canvas, iframe, map, [data-workveil-rule="keep"]') ||
    getComputedStyle(element).position !== 'relative' ||
    Array.from(element.childNodes).some(node => node instanceof Text && node.data.trim())) return false;
  const children = Array.from(element.children).filter(child => !child.matches(ownUi) && getComputedStyle(child).display !== 'none');
  return children.length > 0 && children.every(child => getComputedStyle(child).position === 'absolute');
}

export function hasText(element: Element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (node.textContent?.trim() && parent && !parent.closest(
      `${ownUi}, [hidden], [aria-hidden="true"], .sr-only, .visually-hidden, .mw-visually-hidden`
    ) && (!parent.checkVisibility || parent.checkVisibility({ visibilityProperty: true, opacityProperty: true }))) return true;
  }
  return false;
}

function hasCardTitle(image: HTMLImageElement) {
  for (let card = image.closest(titledCards); card; card = card.parentElement?.closest(titledCards) ?? null) {
    const images = card.getElementsByTagName('img');
    if (images[0] !== image || images[1]) return false;
    const title = card.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"]');
    if (title && hasText(title)) return true;
  }
  return false;
}

function controlName(control: HTMLElement) {
  const references = control.getAttribute('aria-labelledby')?.trim().split(/\s+/) ?? [];
  const referenced = references.map(id => document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(' ');
  return referenced || control.getAttribute('aria-label')?.trim() || control.title.trim() || '';
}

function repeatsWikiLink(control: HTMLElement, context: Element) {
  if (!(control instanceof HTMLAnchorElement) || !control.href) return false;
  const current = new URL(location.href);
  current.hash = '';
  return Array.from(context.querySelectorAll<HTMLAnchorElement>('a[href], a.mw-selflink')).some(link =>
    link !== control && (link.href === control.href || (link.matches('a.mw-selflink:not([href])') && control.href === current.href)) &&
    !link.closest('.factorio-icon, .navbox-icon, [hidden], [aria-hidden="true"]') && hasText(link) &&
    (!link.checkVisibility || link.checkVisibility({ opacityProperty: true, visibilityProperty: true })));
}

export function describeImage(image: HTMLImageElement) {
  const picture = image.parentElement instanceof HTMLPictureElement ? image.parentElement : image;
  const nativeHidden = image.closest('[hidden], details:not([open])') || [picture, image].some(element =>
    element.style.display === 'none' || element.style.visibility === 'hidden');
  if (nativeHidden || image.closest(protectedImage) || inMediaViewer(image)) return;
  const alternative = (image.getAttribute('aria-label') || image.alt).trim();
  const silentDecoration = image.closest('[aria-hidden="true"]');

  const control = picture.closest<HTMLElement>(imageControl);
  let insertion: HTMLElement = control ?? picture;
  for (let ancestor = insertion.parentElement?.closest<HTMLElement>(imageControl); ancestor;
    ancestor = insertion.parentElement?.closest<HTMLElement>(imageControl)) insertion = ancestor;
  if (!insertion.parentElement) return;

  let caption = '';
  for (let figure = picture.closest(attachedFigure); figure && !caption; figure = figure.parentElement?.closest(attachedFigure) ?? null) {
    caption = figure.querySelector(captions)?.textContent?.trim() ?? '';
  }
  const width = Number(image.getAttribute('width')) || image.naturalWidth;
  const height = Number(image.getAttribute('height')) || image.naturalHeight;
  const small = width > 0 && height > 0 && width <= 40 && height <= 40;
  const decorative = Boolean(silentDecoration || image.matches(explicitDecoration));
  const mapped = Boolean(image.useMap);
  if (!decorative && !mapped && (small || !width || !height) &&
    (image.closest(toolZone) || image.closest(statusZone) || statusLabel.test(alternative))) return;
  const source = image.getAttribute('data-lazy-src') || image.getAttribute('data-original-src') ||
    image.getAttribute('data-src') || image.getAttribute('data-original') || image.currentSrc || image.getAttribute('src') || '';
  const animated = /\.gif(?:$|[?#])|^data:image\/gif[;,]/i.test(source);
  const hasControlText = Boolean(control && hasText(control));
  const parent = (control ?? picture).parentElement;
  const textContext = parent?.closest('p, td, th, li, figcaption') ?? parent;
  const nearby = hasControlText || Boolean(small && textContext?.matches('p, td, th, li, span, figcaption') && hasText(textContext));
  const box = small ? image.closest<HTMLElement>(wikiIconBox) : null;
  const quantity = box?.querySelector('.factorio-icon-text, .navbox-icon-text')?.textContent?.trim();
  const redundant = Boolean(box && (!quantity || image.closest('.factorio-icon-space-age')) &&
    (!control || (!hasControlText && box.parentElement && repeatsWikiLink(control, box.parentElement))));
  const wikiQuality = control?.matches('.mw-parser-output .infobox a[href*="/Quality/"]');
  const quiet = !mapped && (decorative || Boolean(box || wikiQuality) || (!caption && !animated && small && (nearby || !image.alt.trim())));
  const mediaWikiFile = control?.matches('.mw-file-description, a.image');
  const name = control ? controlName(control) : '';
  const description = caption || alternative || image.title.trim() || name || '暂无文字说明';
  const fallback = control?.matches('a[href], [role="link"]') ? '打开图片链接' : '图片按钮';
  const rawName = alternative || name || image.title.trim();
  const shortName = image.closest('.mw-parser-output') ? rawName.replace(/\/(?:zh(?:-[a-z]+)?|en)$/i, '') : rawName;
  const linkFallback = control && !redundant && !hasControlText && !control.closest('[aria-hidden="true"]')
    ? (caption && mediaWikiFile ? '原图链接' : shortName || fallback)
    : undefined;
  const compactLabel = Boolean(quiet && mediaWikiFile && nearby && !caption);
  const hasCaption = Boolean(caption || linkFallback === description);
  const cardTitle = !quiet && !hasCaption && hasCardTitle(image);
  return { picture, insertion, control, quiet, linkFallback, compactLabel, description, hasCaption, cardTitle, box, redundant };
}

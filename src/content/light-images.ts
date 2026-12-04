export const imageLabel = 'data-workveil-image-label';
export const imageTools = 'data-workveil-image-tools';
export const imageBox = 'data-workveil-image-box';

const interactive = 'a[href], button, label, summary, [role="link"], [role="button"], [role="tab"], [role="menuitem"], [role="option"], [tabindex], [contenteditable]';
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
const ownUi = `[${imageLabel}], [${imageTools}], [data-workveil-decorative-emoji]`;

function hasText(element: Element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (node.textContent?.trim() && parent && !parent.closest(
      `${ownUi}, [hidden], [aria-hidden="true"], .sr-only, .visually-hidden, .mw-visually-hidden`
    ) && (!parent.checkVisibility || parent.checkVisibility({ visibilityProperty: true, opacityProperty: true }))) return true;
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
  if (nativeHidden || image.closest(protectedImage)) return;
  const alternative = (image.getAttribute('aria-label') || image.alt).trim();
  const silentDecoration = image.closest('[aria-hidden="true"]');

  const control = picture.closest<HTMLElement>(interactive);
  let insertion: HTMLElement = control ?? picture;
  for (let ancestor = insertion.parentElement?.closest<HTMLElement>(interactive); ancestor;
    ancestor = insertion.parentElement?.closest<HTMLElement>(interactive)) insertion = ancestor;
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
  return { picture, insertion, control, quiet, linkFallback, compactLabel, description, hasCaption: Boolean(caption), box, redundant };
}

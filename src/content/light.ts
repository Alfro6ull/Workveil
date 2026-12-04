import { ruleAttribute } from '../model/rules';
import { describeImage, imageBox, imageLabel, imageTools } from './light-images';

const hiddenMarker = 'data-workveil-light-hidden';
const backgroundMarker = 'data-workveil-light-background';
const attachmentMarker = 'data-workveil-attachment';
const triggerMarker = 'data-workveil-attachment-trigger';
const colorMarker = 'data-workveil-attachment-color';
const grayscaleMarker = 'data-workveil-attachment-grayscale';
const emojiMarker = 'data-workveil-decorative-emoji';
const keep = `[${ruleAttribute}="keep"]`;
const hide = `[${ruleAttribute}="hide"]`;

const advertising = ':is(ins.adsbygoogle, [data-ad-slot], .ad-banner, .advertisement, .floating-ad, .floating-promo, .sticky-promo)';
const avatars = ':is(.avatar, .user-avatar, .author-avatar, .post-avatar)';
const decorativeEmoji = ':is(.emoji, .emoticon, [data-emoji])[aria-hidden="true"]';
const backgrounds = ':is([data-decorative-background], .decorative-background, .hero, .hero-banner, .page-banner, .article-cover)';
const suppressible = [advertising, avatars, decorativeEmoji].join(', ');
const proseEdges = 'p, h1, h2, h3, h4, h5, h6';
const backgroundCandidates = [
  backgrounds,
  'header', '[role="banner"]',
  '[style*="background" i]',
  '[class*="banner" i]', '[class*="hero" i]', '[class*="cover" i]',
  '[class*="carousel" i]', '[class*="slider" i]', '[class*="swiper" i]', '[class*="slick" i]',
  '[class*="slide" i]', '[class*="masthead" i]', '[class*="billboard" i]',
  '[class*="promo" i]', '[class*="advert" i]',
  '[id*="banner" i]', '[id*="hero" i]', '[id*="carousel" i]', '[id*="swiper" i]',
  '[data-bg]', '[data-background]', '[data-background-image]', '[data-lazy-background]',
].join(', ');
const candidates = [suppressible, backgroundCandidates, 'img', proseEdges].join(', ');
// Status symbols such as checks and warnings stay in the running text.
const pictograph = '(?:[\\uD800-\\uDBFF][\\uDC00-\\uDFFF]|[\\u2600-\\u27BF])';
const leadingOrnament = new RegExp('^\\\\s*(?:' + pictograph + '(?:\\\\uFE0F|\\\\uFE0E)?(?:\\\\u200D' + pictograph + '(?:\\\\uFE0F|\\\\uFE0E)?)*)+\\\\s*');
const trailingOrnament = new RegExp('\\\\s*(?:' + pictograph + '(?:\\\\uFE0F|\\\\uFE0E)?(?:\\\\u200D' + pictograph + '(?:\\\\uFE0F|\\\\uFE0E)?)*)+\\\\s*

const protectedContent = [
  'nav', '[role="navigation"]', '#toc', '.toc', '.table-of-contents', '[role="doc-toc"]',
  'form', '[role="search"]', '[role="form"]', 'label', 'fieldset',
  'input', 'select', 'textarea', 'table', '[role="table"]', 'pre', 'code', 'kbd', 'samp',
  '[role="status"]', '[role="alert"]', '[aria-live]', '[data-status]', '.status', '.status-icon',
].join(', ');
const controls = [
  'a', 'button', 'summary', 'area', '[role="link"]', '[role="button"]',
  '[role="tab"]', '[role="menuitem"]', '[role="option"]', '[tabindex]', '[contenteditable]',
].join(', ');
const visualBackground = /(?:url\(|image-set\(|cross-fade\()/i;
const backgroundProtected = `${protectedContent}, ${controls}, [${imageTools}], [${imageLabel}]`;

function hasLargeImageBackground(element: Element): boolean {
  if (element === document.documentElement || element === document.body ||
    element.matches(backgroundProtected)) return false;
  // A site header that contains navigation is structural UI, not a decorative banner.
  if (element.matches('header, [role="banner"]') && element.querySelector('nav, [role="navigation"]')) return false;
  const bounds = element.getBoundingClientRect();
  if (bounds.width < 140 || bounds.height < 90 || bounds.bottom < 0 || bounds.right < 0 || bounds.top > innerHeight * 2) return false;
  const own = getComputedStyle(element).backgroundImage;
  if (visualBackground.test(own)) return true;
  const lazyBackground = [
    element.getAttribute('data-bg'),
    element.getAttribute('data-background'),
    element.getAttribute('data-background-image'),
    element.getAttribute('data-lazy-background'),
  ].some(value => Boolean(value && (visualBackground.test(value) || /\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#]|$)/i.test(value))));
  if (lazyBackground) return true;
  // Pseudo-element styles are more expensive; query them only when the element
  // itself and its lazy-background metadata do not identify artwork.
  return visualBackground.test(getComputedStyle(element, '::before').backgroundImage) ||
    visualBackground.test(getComputedStyle(element, '::after').backgroundImage);
}


interface Attachment {
  image: HTMLImageElement;
  presentation: HTMLElement;
  insertion: HTMLElement;
  box: HTMLElement | null;
  toolbar?: HTMLSpanElement;
  trigger?: HTMLButtonElement;
  color?: HTMLButtonElement;
  fallback?: HTMLSpanElement;
  promotedSource?: string;
  originalSrc?: string | null;
  open: boolean;
}

function canSuppress(element: Element) {
  if (element.closest(protectedContent) || element.querySelector(protectedContent)) return false;
  if (element.matches(advertising)) return !element.parentElement?.closest(controls);
  const siteControls = `:is(${controls}):not([${triggerMarker}], [${colorMarker}])`;
  return !element.closest(controls) && !element.querySelector(siteControls);
}

function isVisible(element: HTMLElement) {
  if (element.checkVisibility) return element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  return getComputedStyle(element).visibility === 'visible' && element.getClientRects().length > 0;
}

function labelTrigger(trigger: HTMLButtonElement, open: boolean) {
  const action = open ? '收起图片' : '展开图片';
  const detail = '图 ' + trigger.dataset.workveilFigure + ' · ' + trigger.dataset.workveilDescription;
  trigger.textContent = trigger.hasAttribute('data-workveil-captioned') ? action : (open ? '收起图片 · ' : '') + detail;
  trigger.setAttribute('aria-label', trigger.hasAttribute('data-workveil-captioned') ? action + '，' + detail : trigger.textContent);
}

export function createLightMode() {
  const attachments = new Map<HTMLImageElement, Attachment>();
  const markers = new Map<Element, Set<string>>();
  const emoji = new Set<HTMLSpanElement>();
  let observer: MutationObserver | undefined;
  let sequence = 0;

  function mark(element: Element, attribute: string, active: boolean) {
    if (!active) {
      const attributes = markers.get(element);
      if (!attributes?.delete(attribute)) return;
      if (element.getAttribute(attribute) === '') element.removeAttribute(attribute);
      if (attributes.size === 0) markers.delete(element);
      return;
    }
    if (element.hasAttribute(attribute)) return;
    element.setAttribute(attribute, '');
    const attributes = markers.get(element) ?? new Set();
    attributes.add(attribute);
    markers.set(element, attributes);
  }

  function clearMarkers(element: Element, attributes: Set<string>) {
    for (const attribute of attributes) {
      if (element.getAttribute(attribute) === '') element.removeAttribute(attribute);
    }
    markers.delete(element);
  }

  function setOpen(attachment: Attachment, open: boolean, returnFocus = false) {
    attachment.open = open;
    if (open && !attachment.image.getAttribute('src')) {
      const lazySource = attachment.image.getAttribute('data-lazy-src') ||
        attachment.image.getAttribute('data-original-src') ||
        attachment.image.getAttribute('data-src') ||
        attachment.image.getAttribute('data-original');
      if (lazySource) {
        attachment.originalSrc = attachment.image.getAttribute('src');
        attachment.promotedSource = lazySource;
        attachment.image.setAttribute('src', lazySource);
      }
    }
    attachment.presentation.setAttribute(attachmentMarker, attachment.trigger ? (open ? 'open' : 'closed') : 'quiet');
    attachment.trigger?.setAttribute('aria-expanded', String(open));
    if (attachment.trigger) labelTrigger(attachment.trigger, open);
    if (attachment.color) attachment.color.hidden = !open;
    if (attachment.fallback) {
      attachment.fallback.toggleAttribute('data-workveil-image-label-hidden',
        open && !attachment.fallback.hasAttribute('data-workveil-image-label-persistent'));
    }
    if (returnFocus) attachment.trigger?.focus({ preventScroll: true });
  }

  function collapseAttachments() {
    for (const attachment of attachments.values()) {
      if (attachment.open) setOpen(attachment, false, document.activeElement === attachment.color);
    }
  }

  function removeAttachment(attachment: Attachment) {
    if (attachment.promotedSource && attachment.image.getAttribute('src') === attachment.promotedSource) {
      if (attachment.originalSrc === null || attachment.originalSrc === undefined) attachment.image.removeAttribute('src');
      else attachment.image.setAttribute('src', attachment.originalSrc);
    }
    attachment.presentation.removeAttribute(attachmentMarker);
    attachment.presentation.removeAttribute(grayscaleMarker);
    attachment.image.removeAttribute(imageBox);
    attachment.toolbar?.remove();
    attachment.fallback?.remove();
    attachments.delete(attachment.image);
  }

  function prepareAttachment(image: HTMLImageElement, suppressed: boolean) {
    const existing = attachments.get(image);
    const plan = !suppressed && describeImage(image);
    if (existing && (!plan || existing.presentation !== plan.picture || existing.insertion !== plan.insertion || existing.box !== plan.box ||
      Boolean(existing.trigger) === plan.quiet || Boolean(existing.fallback) !== Boolean(plan.linkFallback) ||
      (existing.toolbar && existing.toolbar.parentElement !== plan.insertion.parentElement) ||
      (existing.fallback && existing.fallback.parentElement !== plan.control))) {
      removeAttachment(existing);
    }
    if (!plan) return;
    const current = attachments.get(image);
    if (current) {
      if (current.box) image.setAttribute(imageBox, plan.redundant ? 'redundant' : 'text');
      if (current.trigger && (current.trigger.dataset.workveilDescription !== plan.description ||
        current.trigger.hasAttribute('data-workveil-captioned') !== plan.hasCaption)) {
        current.trigger.dataset.workveilDescription = plan.description;
        current.trigger.toggleAttribute('data-workveil-captioned', plan.hasCaption);
        labelTrigger(current.trigger, current.open);
      }
      if (current.fallback) {
        if (current.fallback.textContent !== plan.linkFallback) current.fallback.textContent = plan.linkFallback ?? '';
        current.fallback.toggleAttribute('data-workveil-image-label-compact', plan.compactLabel);
        current.fallback.toggleAttribute('data-workveil-image-label-persistent', plan.linkFallback === '原图链接');
        current.fallback.toggleAttribute('data-workveil-image-label-hidden', current.open && plan.linkFallback !== '原图链接');
      }
      return;
    }
    const { picture: presentation, insertion, control } = plan;
    if (presentation.hasAttribute(attachmentMarker) || presentation.hasAttribute(grayscaleMarker) ||
      ((!plan.quiet || plan.linkFallback) && !isVisible(image))) return;

    const attachment: Attachment = { image, presentation, insertion, box: plan.box, open: false };
    if (plan.box) image.setAttribute(imageBox, plan.redundant ? 'redundant' : 'text');
    if (control && plan.linkFallback) {
      const fallback = document.createElement('span');
      fallback.setAttribute(imageLabel, '');
      fallback.textContent = plan.linkFallback;
      fallback.toggleAttribute('data-workveil-image-label-compact', plan.compactLabel);
      fallback.toggleAttribute('data-workveil-image-label-persistent', plan.linkFallback === '原图链接');
      control.append(fallback);
      attachment.fallback = fallback;
    }
    if (!plan.quiet) {
      const toolbar = document.createElement('span');
      toolbar.setAttribute(imageTools, '');
      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.setAttribute(triggerMarker, '');
      trigger.dataset.workveilDescription = plan.description;
      trigger.dataset.workveilFigure = String(++sequence);
      trigger.toggleAttribute('data-workveil-captioned', plan.hasCaption);
      const color = document.createElement('button');
      color.type = 'button';
      color.setAttribute(colorMarker, '');
      color.setAttribute('aria-pressed', 'false');
      color.textContent = '灰度';

      attachment.toolbar = toolbar;
      attachment.trigger = trigger;
      attachment.color = color;
      trigger.addEventListener('click', event => {
        event.stopPropagation();
        setOpen(attachment, !attachment.open);
      });
      color.addEventListener('click', event => {
        event.stopPropagation();
        const grayscale = presentation.toggleAttribute(grayscaleMarker);
        color.setAttribute('aria-pressed', String(grayscale));
      });
      toolbar.append(trigger, color);
      insertion.before(toolbar);
    }
    attachments.set(image, attachment);
    setOpen(attachment, false);
  }

  function softenEmoji(element: Element) {
    if (!element.matches(proseEdges) || element.closest([protectedContent, controls, keep, hide].join(', '))) return;
    const wrap = (node: Text, start: number, end: number) => {
      if (end < node.length) node.splitText(end);
      const ornament = start ? node.splitText(start) : node;
      const wrapper = document.createElement('span');
      wrapper.setAttribute(emojiMarker, '');
      ornament.before(wrapper);
      wrapper.append(ornament);
      emoji.add(wrapper);
    };
    const first = element.firstChild;
    const last = element.lastChild;
    if (first instanceof Text && first === last) {
      const trailing = trailingOrnament.exec(first.data);
      if (trailing && /[\\p{L}\\p{N}]/u.test(first.data.replace(trailing[0], ''))) {
        wrap(first, trailing.index, trailing.index + trailing[0].length);
      }
      const leadingNode = element.firstChild;
      if (leadingNode instanceof Text) {
        const leading = leadingOrnament.exec(leadingNode.data);
        if (leading && /[\\p{L}\\p{N}]/u.test(leadingNode.data.replace(leading[0], ''))) {
          wrap(leadingNode, 0, leading[0].length);
        }
      }
      return;
    }
    if (first instanceof Text) {
      const leading = leadingOrnament.exec(first.data);
      if (leading && /[\\p{L}\\p{N}]/u.test(first.data.replace(leading[0], ''))) wrap(first, 0, leading[0].length);
    }
    const currentLast = element.lastChild;
    if (currentLast instanceof Text && currentLast !== first) {
      const trailing = trailingOrnament.exec(currentLast.data);
      if (trailing && /[\\p{L}\\p{N}]/u.test(currentLast.data.replace(trailing[0], ''))) {
        wrap(currentLast, trailing.index, trailing.index + trailing[0].length);
      }
    }
  }

  function process(element: Element) {
    const retained = element.closest(keep) || element.querySelector(keep);
    const protectedBackgroundRegion = element.matches(backgroundProtected) ||
      (element.matches('header, [role="banner"]') && Boolean(element.querySelector('nav, [role="navigation"]')));
    const bounds = element.getBoundingClientRect();
    const ownBackground = getComputedStyle(element).backgroundImage;
    const namedArtwork = element.matches(
      '[class*="banner" i], [class*="hero" i], [class*="cover" i], [class*="carousel" i], ' +
      '[class*="slider" i], [class*="swiper" i], [class*="slick" i], [class*="slide" i], ' +
      '[id*="banner" i], [id*="hero" i], [id*="carousel" i], [id*="swiper" i]'
    );
    const explicitBackground = visualBackground.test(ownBackground) &&
      bounds.width >= 140 && bounds.height >= 90;
    const pseudoArtwork = bounds.width >= 140 && bounds.height >= 90 &&
      (visualBackground.test(getComputedStyle(element, '::before').backgroundImage) ||
        visualBackground.test(getComputedStyle(element, '::after').backgroundImage));
    mark(element, backgroundMarker, !retained && !protectedBackgroundRegion &&
      (element.matches(backgrounds) || namedArtwork && (explicitBackground || pseudoArtwork || hasLargeImageBackground(element)) ||
        explicitBackground || pseudoArtwork || hasLargeImageBackground(element)));
    mark(element, hiddenMarker, !retained && element.matches(suppressible) && canSuppress(element));
    softenEmoji(element);
    if (element instanceof HTMLImageElement) {
      prepareAttachment(element, Boolean(element.closest(`[${hiddenMarker}], ${hide}, ${keep}`)));
    }
  }

  function scan(element: Element) {
    if (element.matches(candidates) || markers.has(element) || hasLargeImageBackground(element)) process(element);
    for (const candidate of element.querySelectorAll(candidates)) process(candidate);
    // Many sites render hero/carousel artwork as CSS backgrounds rather than <img>.
    // Inspect likely background containers, not every descendant in the document.
    for (const candidate of element.querySelectorAll(backgroundCandidates)) {
      if (hasLargeImageBackground(candidate)) process(candidate);
    }
  }

  const ownMutations = `[${imageTools}], [${imageLabel}], [${emojiMarker}]`;
  const localImageContext = 'a[href], button, figure, .thumb, .gallerybox, td, th, li, .factorio-icon, .navbox-icon';

  function update(mutations: MutationRecord[]) {
    const pending = new Set<Element>();
    const markedAncestors = new Set<Element>();
    const moved: Element[] = [];
    for (const mutation of mutations) {
      const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
      if (!target || target.closest(ownMutations)) continue;
      if (mutation.type === 'attributes') {
        if (target !== document.documentElement && target !== document.body) pending.add(target.closest('picture') ?? target);
        else if (mutation.attributeName === ruleAttribute || mutation.attributeName === 'hidden') pending.add(target);
      }
      if (mutation.type === 'characterData') {
        const context = target.closest(localImageContext);
        if (context) pending.add(context);
        if (target.matches(proseEdges)) pending.add(target);
      }
      for (let parent: Element | null = target; parent; parent = parent.parentElement) {
        if (markers.has(parent)) markedAncestors.add(parent);
        if (mutation.attributeName === ruleAttribute && parent.matches(suppressible)) markedAncestors.add(parent);
      }
      const added = [...mutation.addedNodes].filter(node =>
        !(node instanceof Element && node.matches(ownMutations)));
      const removed = [...mutation.removedNodes].filter(node =>
        !(node instanceof Element && node.matches(ownMutations)));
      for (const node of added) {
        if (node instanceof Element) pending.add(node);
        if (node instanceof Text && target.matches(proseEdges)) pending.add(target);
      }
      for (const node of removed) if (node instanceof Element) moved.push(node);
      if (added.length || removed.length) {
        const context = target.closest(localImageContext);
        if (context) pending.add(context);
      }
    }

    if (moved.length) {
      for (const attachment of attachments.values()) {
        const { image, insertion } = attachment;
        if (image.isConnected && !moved.some(node => node.contains(image) || node.contains(insertion))) continue;
        removeAttachment(attachment);
        if (image.isConnected) pending.add(image);
      }
      for (const [element, attributes] of markers) {
        if (!element.isConnected) clearMarkers(element, attributes);
      }
      for (const wrapper of emoji) {
        if (wrapper.isConnected) continue;
        wrapper.replaceWith(...wrapper.childNodes);
        emoji.delete(wrapper);
      }
    }

    for (const element of markedAncestors) if (element.isConnected) process(element);
    for (const element of pending) if (element.isConnected) scan(element);
  }

  function onImageLoad(event: Event) {
    if (event.target instanceof HTMLImageElement) process(event.target);
  }

  function escape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    const open = [...attachments.values()].filter(attachment => attachment.open);
    if (open.length === 0) return;
    const target = event.target;
    const focused = open.find(attachment => target === attachment.trigger || target === attachment.color ||
      (target instanceof Node && attachment.insertion.contains(target)));
    if (focused || (target instanceof Element && !target.closest(`${protectedContent}, ${controls}`))) {
      event.preventDefault();
      for (const attachment of open) setOpen(attachment, false, attachment === focused);
    }
  }

  function enter() {
    if (observer) return;
    scan(document.documentElement);
    observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['hidden', 'aria-hidden', 'aria-label', 'aria-labelledby', 'class', 'style', 'open',
        'alt', 'title', 'src', 'srcset', 'data-src', 'data-lazy-src', 'data-original', 'data-original-src',
        'data-srcset', 'data-bg', 'data-background', 'data-background-image', 'data-lazy-background',
        'width', 'height', 'usemap', 'href', 'role',
        'aria-live', 'data-status', 'data-decorative-background', ruleAttribute],
    });
    document.addEventListener('keydown', escape);
    document.addEventListener('load', onImageLoad, true);
  }

  function exit() {
    if (!observer) return;
    observer.disconnect();
    observer = undefined;
    document.removeEventListener('keydown', escape);
    document.removeEventListener('load', onImageLoad, true);
    for (const attachment of attachments.values()) removeAttachment(attachment);
    for (const [element, attributes] of markers) clearMarkers(element, attributes);
    for (const wrapper of emoji) wrapper.replaceWith(...wrapper.childNodes);
    emoji.clear();
    sequence = 0;
  }

  return { enter, exit, collapseAttachments };
}
);

const protectedContent = [
  'nav', '[role="navigation"]', '#toc', '.toc', '.table-of-contents', '[role="doc-toc"]',
  'form', '[role="search"]', '[role="form"]', 'label', 'fieldset',
  'input', 'select', 'textarea', 'table', '[role="table"]', 'pre', 'code', 'kbd', 'samp',
  '[role="status"]', '[role="alert"]', '[aria-live]', '[data-status]', '.status', '.status-icon',
].join(', ');
const controls = [
  'a', 'button', 'summary', 'area', '[role="link"]', '[role="button"]',
  '[role="tab"]', '[role="menuitem"]', '[role="option"]', '[tabindex]', '[contenteditable]',
].join(', ');
const visualBackground = /(?:url\(|image-set\(|cross-fade\()/i;
const backgroundProtected = `${protectedContent}, ${controls}, [${imageTools}], [${imageLabel}]`;

function hasLargeImageBackground(element: Element): boolean {
  if (element === document.documentElement || element === document.body ||
    element.matches(backgroundProtected)) return false;
  // A site header that contains navigation is structural UI, not a decorative banner.
  if (element.matches('header, [role="banner"]') && element.querySelector('nav, [role="navigation"]')) return false;
  const bounds = element.getBoundingClientRect();
  if (bounds.width < 140 || bounds.height < 90 || bounds.bottom < 0 || bounds.right < 0 || bounds.top > innerHeight * 2) return false;
  const own = getComputedStyle(element).backgroundImage;
  if (visualBackground.test(own)) return true;
  const lazyBackground = [
    element.getAttribute('data-bg'),
    element.getAttribute('data-background'),
    element.getAttribute('data-background-image'),
    element.getAttribute('data-lazy-background'),
  ].some(value => Boolean(value && (visualBackground.test(value) || /\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#]|$)/i.test(value))));
  if (lazyBackground) return true;
  // Pseudo-element styles are more expensive; query them only when the element
  // itself and its lazy-background metadata do not identify artwork.
  return visualBackground.test(getComputedStyle(element, '::before').backgroundImage) ||
    visualBackground.test(getComputedStyle(element, '::after').backgroundImage);
}


interface Attachment {
  image: HTMLImageElement;
  presentation: HTMLElement;
  insertion: HTMLElement;
  box: HTMLElement | null;
  toolbar?: HTMLSpanElement;
  trigger?: HTMLButtonElement;
  color?: HTMLButtonElement;
  fallback?: HTMLSpanElement;
  promotedSource?: string;
  originalSrc?: string | null;
  open: boolean;
}

function canSuppress(element: Element) {
  if (element.closest(protectedContent) || element.querySelector(protectedContent)) return false;
  if (element.matches(advertising)) return !element.parentElement?.closest(controls);
  const siteControls = `:is(${controls}):not([${triggerMarker}], [${colorMarker}])`;
  return !element.closest(controls) && !element.querySelector(siteControls);
}

function isVisible(element: HTMLElement) {
  if (element.checkVisibility) return element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  return getComputedStyle(element).visibility === 'visible' && element.getClientRects().length > 0;
}

function labelTrigger(trigger: HTMLButtonElement, open: boolean) {
  const action = open ? '收起图片' : '展开图片';
  const detail = '图 ' + trigger.dataset.workveilFigure + ' · ' + trigger.dataset.workveilDescription;
  trigger.textContent = trigger.hasAttribute('data-workveil-captioned') ? action : (open ? '收起图片 · ' : '') + detail;
  trigger.setAttribute('aria-label', trigger.hasAttribute('data-workveil-captioned') ? action + '，' + detail : trigger.textContent);
}

export function createLightMode() {
  const attachments = new Map<HTMLImageElement, Attachment>();
  const markers = new Map<Element, Set<string>>();
  const emoji = new Set<HTMLSpanElement>();
  let observer: MutationObserver | undefined;
  let sequence = 0;

  function mark(element: Element, attribute: string, active: boolean) {
    if (!active) {
      const attributes = markers.get(element);
      if (!attributes?.delete(attribute)) return;
      if (element.getAttribute(attribute) === '') element.removeAttribute(attribute);
      if (attributes.size === 0) markers.delete(element);
      return;
    }
    if (element.hasAttribute(attribute)) return;
    element.setAttribute(attribute, '');
    const attributes = markers.get(element) ?? new Set();
    attributes.add(attribute);
    markers.set(element, attributes);
  }

  function clearMarkers(element: Element, attributes: Set<string>) {
    for (const attribute of attributes) {
      if (element.getAttribute(attribute) === '') element.removeAttribute(attribute);
    }
    markers.delete(element);
  }

  function setOpen(attachment: Attachment, open: boolean, returnFocus = false) {
    attachment.open = open;
    if (open && !attachment.image.getAttribute('src')) {
      const lazySource = attachment.image.getAttribute('data-lazy-src') ||
        attachment.image.getAttribute('data-original-src') ||
        attachment.image.getAttribute('data-src') ||
        attachment.image.getAttribute('data-original');
      if (lazySource) {
        attachment.originalSrc = attachment.image.getAttribute('src');
        attachment.promotedSource = lazySource;
        attachment.image.setAttribute('src', lazySource);
      }
    }
    attachment.presentation.setAttribute(attachmentMarker, attachment.trigger ? (open ? 'open' : 'closed') : 'quiet');
    attachment.trigger?.setAttribute('aria-expanded', String(open));
    if (attachment.trigger) labelTrigger(attachment.trigger, open);
    if (attachment.color) attachment.color.hidden = !open;
    if (attachment.fallback) {
      attachment.fallback.toggleAttribute('data-workveil-image-label-hidden',
        open && !attachment.fallback.hasAttribute('data-workveil-image-label-persistent'));
    }
    if (returnFocus) attachment.trigger?.focus({ preventScroll: true });
  }

  function collapseAttachments() {
    for (const attachment of attachments.values()) {
      if (attachment.open) setOpen(attachment, false, document.activeElement === attachment.color);
    }
  }

  function removeAttachment(attachment: Attachment) {
    if (attachment.promotedSource && attachment.image.getAttribute('src') === attachment.promotedSource) {
      if (attachment.originalSrc === null || attachment.originalSrc === undefined) attachment.image.removeAttribute('src');
      else attachment.image.setAttribute('src', attachment.originalSrc);
    }
    attachment.presentation.removeAttribute(attachmentMarker);
    attachment.presentation.removeAttribute(grayscaleMarker);
    attachment.image.removeAttribute(imageBox);
    attachment.toolbar?.remove();
    attachment.fallback?.remove();
    attachments.delete(attachment.image);
  }

  function prepareAttachment(image: HTMLImageElement, suppressed: boolean) {
    const existing = attachments.get(image);
    const plan = !suppressed && describeImage(image);
    if (existing && (!plan || existing.presentation !== plan.picture || existing.insertion !== plan.insertion || existing.box !== plan.box ||
      Boolean(existing.trigger) === plan.quiet || Boolean(existing.fallback) !== Boolean(plan.linkFallback) ||
      (existing.toolbar && existing.toolbar.parentElement !== plan.insertion.parentElement) ||
      (existing.fallback && existing.fallback.parentElement !== plan.control))) {
      removeAttachment(existing);
    }
    if (!plan) return;
    const current = attachments.get(image);
    if (current) {
      if (current.box) image.setAttribute(imageBox, plan.redundant ? 'redundant' : 'text');
      if (current.trigger && (current.trigger.dataset.workveilDescription !== plan.description ||
        current.trigger.hasAttribute('data-workveil-captioned') !== plan.hasCaption)) {
        current.trigger.dataset.workveilDescription = plan.description;
        current.trigger.toggleAttribute('data-workveil-captioned', plan.hasCaption);
        labelTrigger(current.trigger, current.open);
      }
      if (current.fallback) {
        if (current.fallback.textContent !== plan.linkFallback) current.fallback.textContent = plan.linkFallback ?? '';
        current.fallback.toggleAttribute('data-workveil-image-label-compact', plan.compactLabel);
        current.fallback.toggleAttribute('data-workveil-image-label-persistent', plan.linkFallback === '原图链接');
        current.fallback.toggleAttribute('data-workveil-image-label-hidden', current.open && plan.linkFallback !== '原图链接');
      }
      return;
    }
    const { picture: presentation, insertion, control } = plan;
    if (presentation.hasAttribute(attachmentMarker) || presentation.hasAttribute(grayscaleMarker) ||
      ((!plan.quiet || plan.linkFallback) && !isVisible(image))) return;

    const attachment: Attachment = { image, presentation, insertion, box: plan.box, open: false };
    if (plan.box) image.setAttribute(imageBox, plan.redundant ? 'redundant' : 'text');
    if (control && plan.linkFallback) {
      const fallback = document.createElement('span');
      fallback.setAttribute(imageLabel, '');
      fallback.textContent = plan.linkFallback;
      fallback.toggleAttribute('data-workveil-image-label-compact', plan.compactLabel);
      fallback.toggleAttribute('data-workveil-image-label-persistent', plan.linkFallback === '原图链接');
      control.append(fallback);
      attachment.fallback = fallback;
    }
    if (!plan.quiet) {
      const toolbar = document.createElement('span');
      toolbar.setAttribute(imageTools, '');
      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.setAttribute(triggerMarker, '');
      trigger.dataset.workveilDescription = plan.description;
      trigger.dataset.workveilFigure = String(++sequence);
      trigger.toggleAttribute('data-workveil-captioned', plan.hasCaption);
      const color = document.createElement('button');
      color.type = 'button';
      color.setAttribute(colorMarker, '');
      color.setAttribute('aria-pressed', 'false');
      color.textContent = '灰度';

      attachment.toolbar = toolbar;
      attachment.trigger = trigger;
      attachment.color = color;
      trigger.addEventListener('click', event => {
        event.stopPropagation();
        setOpen(attachment, !attachment.open);
      });
      color.addEventListener('click', event => {
        event.stopPropagation();
        const grayscale = presentation.toggleAttribute(grayscaleMarker);
        color.setAttribute('aria-pressed', String(grayscale));
      });
      toolbar.append(trigger, color);
      insertion.before(toolbar);
    }
    attachments.set(image, attachment);
    setOpen(attachment, false);
  }

  function softenEmoji(element: Element) {
    if (!element.matches(proseEdges) || element.closest([protectedContent, controls, keep, hide].join(', '))) return;
    const wrap = (node: Text, start: number, end: number) => {
      if (end < node.length) node.splitText(end);
      const ornament = start ? node.splitText(start) : node;
      const wrapper = document.createElement('span');
      wrapper.setAttribute(emojiMarker, '');
      ornament.before(wrapper);
      wrapper.append(ornament);
      emoji.add(wrapper);
    };
    const first = element.firstChild;
    const last = element.lastChild;
    if (first instanceof Text && first === last) {
      const trailing = trailingOrnament.exec(first.data);
      if (trailing && /[\\p{L}\\p{N}]/u.test(first.data.replace(trailing[0], ''))) {
        wrap(first, trailing.index, trailing.index + trailing[0].length);
      }
      const leadingNode = element.firstChild;
      if (leadingNode instanceof Text) {
        const leading = leadingOrnament.exec(leadingNode.data);
        if (leading && /[\\p{L}\\p{N}]/u.test(leadingNode.data.replace(leading[0], ''))) {
          wrap(leadingNode, 0, leading[0].length);
        }
      }
      return;
    }
    if (first instanceof Text) {
      const leading = leadingOrnament.exec(first.data);
      if (leading && /[\\p{L}\\p{N}]/u.test(first.data.replace(leading[0], ''))) wrap(first, 0, leading[0].length);
    }
    const currentLast = element.lastChild;
    if (currentLast instanceof Text && currentLast !== first) {
      const trailing = trailingOrnament.exec(currentLast.data);
      if (trailing && /[\\p{L}\\p{N}]/u.test(currentLast.data.replace(trailing[0], ''))) {
        wrap(currentLast, trailing.index, trailing.index + trailing[0].length);
      }
    }
  }

  function process(element: Element) {
    const retained = element.closest(keep) || element.querySelector(keep);
    const protectedBackgroundRegion = element.matches(backgroundProtected) ||
      (element.matches('header, [role="banner"]') && Boolean(element.querySelector('nav, [role="navigation"]')));
    const bounds = element.getBoundingClientRect();
    const ownBackground = getComputedStyle(element).backgroundImage;
    const namedArtwork = element.matches(
      '[class*="banner" i], [class*="hero" i], [class*="cover" i], [class*="carousel" i], ' +
      '[class*="slider" i], [class*="swiper" i], [class*="slick" i], [class*="slide" i], ' +
      '[id*="banner" i], [id*="hero" i], [id*="carousel" i], [id*="swiper" i]'
    );
    const explicitBackground = visualBackground.test(ownBackground) &&
      bounds.width >= 140 && bounds.height >= 90;
    const pseudoArtwork = bounds.width >= 140 && bounds.height >= 90 &&
      (visualBackground.test(getComputedStyle(element, '::before').backgroundImage) ||
        visualBackground.test(getComputedStyle(element, '::after').backgroundImage));
    mark(element, backgroundMarker, !retained && !protectedBackgroundRegion &&
      (element.matches(backgrounds) || namedArtwork && (explicitBackground || pseudoArtwork || hasLargeImageBackground(element)) ||
        explicitBackground || pseudoArtwork || hasLargeImageBackground(element)));
    mark(element, hiddenMarker, !retained && element.matches(suppressible) && canSuppress(element));
    softenEmoji(element);
    if (element instanceof HTMLImageElement) {
      prepareAttachment(element, Boolean(element.closest(`[${hiddenMarker}], ${hide}, ${keep}`)));
    }
  }

  function scan(element: Element) {
    if (element.matches(candidates) || markers.has(element) || hasLargeImageBackground(element)) process(element);
    for (const candidate of element.querySelectorAll(candidates)) process(candidate);
    // Many sites render hero/carousel artwork as CSS backgrounds rather than <img>.
    // Inspect likely background containers, not every descendant in the document.
    for (const candidate of element.querySelectorAll(backgroundCandidates)) {
      if (hasLargeImageBackground(candidate)) process(candidate);
    }
  }

  const ownMutations = `[${imageTools}], [${imageLabel}], [${emojiMarker}]`;
  const localImageContext = 'a[href], button, figure, .thumb, .gallerybox, td, th, li, .factorio-icon, .navbox-icon';

  function update(mutations: MutationRecord[]) {
    const pending = new Set<Element>();
    const markedAncestors = new Set<Element>();
    const moved: Element[] = [];
    for (const mutation of mutations) {
      const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
      if (!target || target.closest(ownMutations)) continue;
      if (mutation.type === 'attributes') {
        if (target !== document.documentElement && target !== document.body) pending.add(target.closest('picture') ?? target);
        else if (mutation.attributeName === ruleAttribute || mutation.attributeName === 'hidden') pending.add(target);
      }
      if (mutation.type === 'characterData') {
        const context = target.closest(localImageContext);
        if (context) pending.add(context);
        if (target.matches(proseEdges)) pending.add(target);
      }
      for (let parent: Element | null = target; parent; parent = parent.parentElement) {
        if (markers.has(parent)) markedAncestors.add(parent);
        if (mutation.attributeName === ruleAttribute && parent.matches(suppressible)) markedAncestors.add(parent);
      }
      const added = [...mutation.addedNodes].filter(node =>
        !(node instanceof Element && node.matches(ownMutations)));
      const removed = [...mutation.removedNodes].filter(node =>
        !(node instanceof Element && node.matches(ownMutations)));
      for (const node of added) {
        if (node instanceof Element) pending.add(node);
        if (node instanceof Text && target.matches(proseEdges)) pending.add(target);
      }
      for (const node of removed) if (node instanceof Element) moved.push(node);
      if (added.length || removed.length) {
        const context = target.closest(localImageContext);
        if (context) pending.add(context);
      }
    }

    if (moved.length) {
      for (const attachment of attachments.values()) {
        const { image, insertion } = attachment;
        if (image.isConnected && !moved.some(node => node.contains(image) || node.contains(insertion))) continue;
        removeAttachment(attachment);
        if (image.isConnected) pending.add(image);
      }
      for (const [element, attributes] of markers) {
        if (!element.isConnected) clearMarkers(element, attributes);
      }
      for (const wrapper of emoji) {
        if (wrapper.isConnected) continue;
        wrapper.replaceWith(...wrapper.childNodes);
        emoji.delete(wrapper);
      }
    }

    for (const element of markedAncestors) if (element.isConnected) process(element);
    for (const element of pending) if (element.isConnected) scan(element);
  }

  function onImageLoad(event: Event) {
    if (event.target instanceof HTMLImageElement) process(event.target);
  }

  function escape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    const open = [...attachments.values()].filter(attachment => attachment.open);
    if (open.length === 0) return;
    const target = event.target;
    const focused = open.find(attachment => target === attachment.trigger || target === attachment.color ||
      (target instanceof Node && attachment.insertion.contains(target)));
    if (focused || (target instanceof Element && !target.closest(`${protectedContent}, ${controls}`))) {
      event.preventDefault();
      for (const attachment of open) setOpen(attachment, false, attachment === focused);
    }
  }

  function enter() {
    if (observer) return;
    scan(document.documentElement);
    observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['hidden', 'aria-hidden', 'aria-label', 'aria-labelledby', 'class', 'style', 'open',
        'alt', 'title', 'src', 'srcset', 'data-src', 'data-lazy-src', 'data-original', 'data-original-src',
        'data-srcset', 'data-bg', 'data-background', 'data-background-image', 'data-lazy-background',
        'width', 'height', 'usemap', 'href', 'role',
        'aria-live', 'data-status', 'data-decorative-background', ruleAttribute],
    });
    document.addEventListener('keydown', escape);
    document.addEventListener('load', onImageLoad, true);
  }

  function exit() {
    if (!observer) return;
    observer.disconnect();
    observer = undefined;
    document.removeEventListener('keydown', escape);
    document.removeEventListener('load', onImageLoad, true);
    for (const attachment of attachments.values()) removeAttachment(attachment);
    for (const [element, attributes] of markers) clearMarkers(element, attributes);
    for (const wrapper of emoji) wrapper.replaceWith(...wrapper.childNodes);
    emoji.clear();
    sequence = 0;
  }

  return { enter, exit, collapseAttachments };
}

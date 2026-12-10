import { ruleAttribute } from '../model/rules';
import { createVideoAttachments } from './video-attachments';
import { createAttachmentGroups } from './attachment-groups';
import { inMediaViewer, steamGallery } from './media-viewer';
import { createCarousels } from './carousels';
import { createCompactNavigation, createGridFit } from './compact-layout';
import {
  describeImage, hasText, imageBox, imageLabel, imageTools, isLayeredMedia, isMediaGrid,
  mediaCard, mediaGrid, mediaShell, mediaStack, mediaWrapper, stackCandidates, titledCards,
} from './light-images';

const hiddenMarker = 'data-workveil-light-hidden';
const backgroundMarker = 'data-workveil-light-background';
const attachmentMarker = 'data-workveil-attachment';
const triggerMarker = 'data-workveil-attachment-trigger';
const colorMarker = 'data-workveil-attachment-color';
const grayscaleMarker = 'data-workveil-attachment-grayscale';
const emojiMarker = 'data-workveil-decorative-emoji';
const hotspotMarker = 'data-workveil-hotspot';
const surfaceMarker = 'data-workveil-surface';
const keep = `[${ruleAttribute}="keep"]`;
const hide = `[${ruleAttribute}="hide"]`;

const advertising = ':is(ins.adsbygoogle, [data-ad-slot], .ad-banner, .advertisement, .floating-ad, .floating-promo, .sticky-promo)';
const avatars = ':is(.avatar, .user-avatar, .author-avatar, .post-avatar)';
const decorativeEmoji = ':is(.emoji, .emoticon, [data-emoji])[aria-hidden="true"]';
const backgrounds = ':is([data-decorative-background], .decorative-background, .hero, .hero-banner, .page-banner, .article-cover)';
const suppressible = [advertising, avatars, decorativeEmoji].join(', ');
const proseEdges = 'p, h1, h2, h3, h4, h5, h6, [role="heading"]';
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
const candidates = [suppressible, backgroundCandidates, stackCandidates, 'img', proseEdges].join(', ');
// Status symbols such as checks and warnings stay in the running text.
const ornaments = '(?:[✨💫🌟🎉🎊⭐🌈🎮🚀📌🔥💎🎈🥳💖💕💗💥🎁🎆🎇🌸❤]\\uFE0F?\\s*)+';
const leadingOrnament = new RegExp(`^\\s*${ornaments}`, 'u');
const trailingOrnament = new RegExp(`\\s*${ornaments}$`, 'u');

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
const surfaces = 'div, span, a[href], nav, aside, header, footer, section, ul, ol, menu, li, tr, td, th';
const keepColors = [
  keep, 'button, form, dialog, code, pre, svg, [role="button"], [role="img"], [role="alert"], [role="status"]',
  '[aria-live], [aria-selected="true"], [aria-current], [data-status], [data-rarity], [data-quality]',
  '[class*="status" i], [class*="warn" i], [class*="error" i], [class*="danger" i], [class*="success" i]',
  '[class*="rarity" i], [class*="quality" i], [class*="chart" i], [class*="legend" i]',
  `[${imageTools}], [${imageLabel}], [${mediaShell}], [${mediaCard}], [${mediaStack}]`,
].join(', ');

function hasLargeImageBackground(element: Element): boolean {
  if (element === document.documentElement || element === document.body ||
    element.matches(backgroundProtected)) return false;
  // A site header that contains navigation is structural UI, not a decorative banner.
  if (element.matches('header, [role="banner"]') && element.querySelector('nav, [role="navigation"]')) return false;
  const bounds = element.getBoundingClientRect();
  if (bounds.width < 140 || bounds.height < 90) return false;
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
  linkLabel?: string;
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
  const index = trigger.dataset.workveilGroupIndex;
  if (index) {
    const description = trigger.dataset.workveilDescription;
    const name = description && description !== '暂无文字说明' ? description : '图片 ' + index;
    trigger.textContent = open ? '收起预览' : name;
    trigger.setAttribute('aria-label', action + '，' + name);
    trigger.title = action + '，' + name;
    return;
  }
  const detail = '图 ' + trigger.dataset.workveilFigure + ' · ' + trigger.dataset.workveilDescription;
  const titledCard = trigger.hasAttribute('data-workveil-card-title') && document.documentElement.dataset.workveilMode === 'compact';
  const short = titledCard || trigger.hasAttribute('data-workveil-captioned');
  const unnamed = document.documentElement.dataset.workveilMode === 'compact' && trigger.dataset.workveilDescription === '暂无文字说明';
  trigger.textContent = short ? action : unnamed ? (open ? '收起图 ' : '图 ') + trigger.dataset.workveilFigure :
    (open ? '收起图片 · ' : '') + detail;
  trigger.setAttribute('aria-label', short || unnamed ? action + '，' + detail : trigger.textContent);
  if (short || document.documentElement.dataset.workveilMode === 'compact') trigger.title = detail;
  else trigger.removeAttribute('title');
}

export function createLightMode() {
  const carousels = createCarousels();
  const videos = createVideoAttachments();
  const navigation = createCompactNavigation();
  const grids = createGridFit(mark);
  const attachments = new Map<HTMLImageElement, Attachment>();
  const groups = createAttachmentGroups(image => attachments.get(image)?.trigger, numberPreview, image => {
    const attachment = attachments.get(image);
    if (attachment?.open) setOpen(attachment, false);
  });
  const markers = new Map<Element, Set<string>>();
  const emoji = new Set<HTMLSpanElement>();
  let observer: MutationObserver | undefined;
  let sequence = 0;

  function inWorkspace() {
    return document.documentElement.dataset.workveilWorkspaceView === 'document';
  }

  function labelLink(attachment: Attachment) {
    if (!attachment.fallback) return;
    const label = attachment.trigger?.dataset.workveilGroupIndex ? '原图' : attachment.linkLabel || '';
    if (attachment.fallback.textContent !== label) attachment.fallback.textContent = label;
  }

  function numberPreview(image: HTMLImageElement, index?: number) {
    const attachment = attachments.get(image);
    const button = attachment?.trigger;
    const value = index?.toString();
    if (!attachment || !button || button.dataset.workveilGroupIndex === value) return;
    if (value) button.dataset.workveilGroupIndex = value;
    else {
      delete button.dataset.workveilGroupIndex;
      const toolbar = attachment.toolbar;
      const insertion = attachment.insertion;
      if (toolbar && toolbar.parentElement === insertion.parentElement && toolbar.nextElementSibling !== insertion) insertion.before(toolbar);
    }
    labelTrigger(button, attachment.open);
    labelLink(attachment);
  }

  function refreshGroups() {
    if (!inWorkspace()) { groups.clear(); return; }
    for (const attachment of attachments.values()) if (attachment.trigger) groups.consider(attachment.image);
    groups.flush();
  }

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

  function updateSurfaces(root: Element) {
    if (document.documentElement.getAttribute('data-workveil-mode') !== 'compact') return;
    const add: Element[] = [];
    const remove: Element[] = [];
    for (const node of [root, ...root.querySelectorAll(surfaces)]) {
      if (!node.matches(surfaces)) continue;
      const owned = markers.get(node)?.has(surfaceMarker);
      if (node.closest(keepColors) || node.hasAttribute(backgroundMarker) || inMediaViewer(node)) {
        if (owned) remove.push(node);
        continue;
      }
      if (owned) continue;
      const style = getComputedStyle(node);
      if (style.backgroundColor === 'rgba(0, 0, 0, 0)' && !style.backgroundImage.includes('gradient(')) continue;
      if (visualBackground.test(style.backgroundImage) || !node.textContent?.trim()) continue;
      add.push(node);
    }
    // Batch computed-style reads before altering any surfaces on a dense index page.
    for (const node of remove) mark(node, surfaceMarker, false);
    for (const node of add) mark(node, surfaceMarker, true);
  }

  function updateShells(start: Element | null) {
    for (let element = start; element; element = element.parentElement) {
      const grid = isMediaGrid(element);
      mark(element, mediaGrid, grid);
      grids.update(element, grid && document.documentElement.dataset.workveilMode === 'compact');
      const kind = grid ? undefined : mediaWrapper(element);
      const owned = markers.get(element);
      if (Boolean(owned?.has(mediaShell)) === (kind === 'shell') &&
        Boolean(owned?.has(mediaCard)) === (kind === 'card')) break;
      mark(element, mediaShell, kind === 'shell');
      mark(element, mediaCard, kind === 'card');
    }
  }

  function updateStack(element: Element) {
    const owned = Boolean(markers.get(element)?.has(mediaStack));
    if (!owned && !element.matches(stackCandidates)) return;
    // Measure the site's original layer positions before our compact rules apply.
    if (owned) mark(element, mediaStack, false);
    const active = element.matches(stackCandidates) && !inMediaViewer(element) && isLayeredMedia(element);
    mark(element, mediaStack, active);
    if (active || owned) {
      for (const link of element.querySelectorAll('a[href]')) {
        mark(link, hotspotMarker, active && !link.querySelector('img, svg') && !hasText(link));
      }
      if (active !== owned) updateShells(element.parentElement);
    }
  }

  function setOpen(attachment: Attachment, open: boolean, returnFocus = false) {
    attachment.open = open;
    // The USER-origin stylesheet folds the image, including author !important styles.
    // Leave hidden and style under the page's control when observing lazy images.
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
    videos.collapse();
    carousels.collapse();
    for (const attachment of attachments.values()) {
      if (attachment.open) setOpen(attachment, false, document.activeElement === attachment.color);
    }
    groups.collapse();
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
    if (observer) updateShells(attachment.presentation.parentElement);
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
        current.trigger.hasAttribute('data-workveil-captioned') !== plan.hasCaption ||
        current.trigger.hasAttribute('data-workveil-card-title') !== plan.cardTitle)) {
        current.trigger.dataset.workveilDescription = plan.description;
        current.trigger.toggleAttribute('data-workveil-captioned', plan.hasCaption);
        current.trigger.toggleAttribute('data-workveil-card-title', plan.cardTitle);
        labelTrigger(current.trigger, current.open);
      }
      if (current.fallback) {
        current.linkLabel = plan.linkFallback;
        labelLink(current);
        current.fallback.toggleAttribute('data-workveil-image-label-compact', plan.compactLabel);
        current.fallback.toggleAttribute('data-workveil-image-label-persistent', plan.linkFallback === '原图链接');
        current.fallback.toggleAttribute('data-workveil-image-label-hidden', current.open && plan.linkFallback !== '原图链接');
      }
      return;
    }
    const { picture: presentation, insertion, control } = plan;
    if (presentation.hasAttribute(attachmentMarker) || presentation.hasAttribute(grayscaleMarker) ||
      ((!plan.quiet || plan.linkFallback) && !isVisible(image))) return;

    const attachment: Attachment = {
      image, presentation, insertion, box: plan.box,
      open: false,
    };
    if (plan.box) image.setAttribute(imageBox, plan.redundant ? 'redundant' : 'text');
    if (control && plan.linkFallback) {
      const fallback = document.createElement('span');
      fallback.setAttribute(imageLabel, '');
      fallback.textContent = plan.linkFallback;
      fallback.toggleAttribute('data-workveil-image-label-compact', plan.compactLabel);
      fallback.toggleAttribute('data-workveil-image-label-persistent', plan.linkFallback === '原图链接');
      control.append(fallback);
      attachment.fallback = fallback;
      attachment.linkLabel = plan.linkFallback;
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
      trigger.toggleAttribute('data-workveil-card-title', plan.cardTitle);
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
        if (!attachment.open) groups.closeOthers(image);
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
    updateShells(presentation.parentElement);
  }

  function softenEmoji(element: Element) {
    if (!element.matches(proseEdges) || element.closest([protectedContent, controls, keep, hide].join(', ')) ||
      !/[\p{L}\p{N}]/u.test(element.textContent ?? '')) return;

    function wrapEdge(leading: boolean) {
      let edge: Node | null = element;
      while (edge instanceof Element) {
        if (edge !== element && edge.matches([protectedContent, controls, keep, hide, `[${emojiMarker}]`].join(', '))) return;
        edge = leading ? edge.firstChild : edge.lastChild;
        while (edge && (edge.nodeType === Node.COMMENT_NODE || (edge instanceof Text && !edge.data.trim()))) {
          edge = leading ? edge.nextSibling : edge.previousSibling;
        }
      }
      if (!(edge instanceof Text)) return;
      const match = (leading ? leadingOrnament : trailingOrnament).exec(edge.data);
      if (!match) return;
      const end = match.index + match[0].length;
      if (end < edge.length) edge.splitText(end);
      const ornament = match.index ? edge.splitText(match.index) : edge;
      const wrapper = document.createElement('span');
      wrapper.setAttribute(emojiMarker, '');
      ornament.before(wrapper);
      wrapper.append(ornament);
      emoji.add(wrapper);
    }
    wrapEdge(true);
    wrapEdge(false);
  }

  function process(element: Element, inspectBackground = false) {
    const retained = element.closest(keep) || element.querySelector(keep);
    if (inspectBackground || element.matches(backgroundCandidates) || markers.get(element)?.has(backgroundMarker)) {
      const protectedRegion = element.matches(backgroundProtected) || inMediaViewer(element) ||
        (element.matches('header, [role="banner"]') && element.querySelector('nav, [role="navigation"]'));
      // Once folded, computed background-image reflects our stylesheet. Recheck
      // the underlying artwork only when the page actually changes its styling.
      const artwork = !retained && !protectedRegion && (element.matches(backgrounds) ||
        markers.get(element)?.has(backgroundMarker) || hasLargeImageBackground(element));
      mark(element, backgroundMarker, Boolean(artwork));
    }
    mark(element, hiddenMarker, !retained && element.matches(suppressible) && canSuppress(element));
    softenEmoji(element);
    if (element instanceof HTMLImageElement) {
      prepareAttachment(element, Boolean(element.closest(`[${hiddenMarker}], ${hide}, ${keep}`)));
      if (inWorkspace() && attachments.get(element)?.trigger) groups.consider(element);
    }
  }

  function scan(element: Element) {
    process(element, true);
    updateStack(element);
    for (const candidate of element.querySelectorAll(candidates)) {
      process(candidate);
      if (candidate.matches(stackCandidates)) updateStack(candidate);
    }
  }

  const ownMutations = `[${imageTools}], [${imageLabel}], [${emojiMarker}], [data-workveil-rail-toggle], [data-workveil-workspace], [data-workveil-video-tools], [data-workveil-product-tools]`;
  const localImageContext = `a[href], button, figure, .thumb, .gallerybox, td, th, .factorio-icon, .navbox-icon, ${titledCards}`;

  function update(mutations: MutationRecord[]) {
    if (inWorkspace()) groups.beforeChanges(mutations);
    const pending = new Set<Element>();
    const markedAncestors = new Set<Element>();
    const changedWrappers = new Set<Element>();
    const moved: Element[] = [];
    for (const mutation of mutations) {
      const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
      if (!target || target.closest(ownMutations)) continue;
      if (mutation.type === 'attributes') {
        if (mutation.attributeName === 'class' || mutation.attributeName === 'style' ||
          mutation.attributeName?.startsWith('data-')) mark(target, backgroundMarker, false);
        if (mutation.attributeName === 'class' || mutation.attributeName === 'style') mark(target, surfaceMarker, false);
        if (target !== document.documentElement && target !== document.body) pending.add(target.closest('picture') ?? target);
        else if (mutation.attributeName === ruleAttribute || mutation.attributeName === 'hidden') pending.add(target);
        changedWrappers.add(target);
        if (target.parentElement) changedWrappers.add(target.parentElement);
      }
      if (mutation.type === 'characterData' || mutation.type === 'childList') {
        changedWrappers.add(target);
        if (target.parentElement) changedWrappers.add(target.parentElement);
        const prose = target.closest(proseEdges);
        if (prose) pending.add(prose);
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
      grids.prune();
      carousels.prune();
      videos.prune();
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
    for (const element of pending) if (element.isConnected) {
      scan(element);
      updateSurfaces(element);
      carousels.update(element);
      if (document.documentElement.dataset.workveilMode === 'compact') videos.update(element);
    }
    for (const element of changedWrappers) if (element.isConnected) {
      updateShells(element);
      updateStack(element);
      carousels.changed(element);
    }
    navigation.changed(mutations);
    groups.flush();
  }

  function onImageLoad(event: Event) {
    if (event.target instanceof HTMLImageElement) {
      process(event.target);
      groups.flush();
    }
  }

  function escape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    if (videos.collapse(event.target) || carousels.collapse(event.target)) {
      event.preventDefault();
      return;
    }
    const open = [...attachments.values()].filter(attachment => attachment.open);
    const target = event.target;
    const focused = open.find(attachment => target === attachment.trigger || target === attachment.color ||
      (target instanceof Node && attachment.insertion.contains(target)));
    if (focused || (open.length && target instanceof Element && !target.closest(`${protectedContent}, ${controls}`))) {
      event.preventDefault();
      for (const attachment of open) setOpen(attachment, false, attachment === focused);
    } else if (groups.collapse(target)) event.preventDefault();
  }

  function enter() {
    if (!inWorkspace()) groups.clear();
    navigation.setEnabled(document.documentElement.getAttribute('data-workveil-mode') === 'compact');
    if (observer) {
      for (const attachment of attachments.values()) {
        if (attachment.trigger) labelTrigger(attachment.trigger, attachment.open);
      }
      if (document.documentElement.getAttribute('data-workveil-mode') === 'compact') {
        const gallery = document.querySelector(steamGallery);
        if (gallery && inMediaViewer(gallery)) scan(gallery);
        for (const grid of document.querySelectorAll(`[${mediaGrid}]`)) grids.update(grid, true);
        updateSurfaces(document.documentElement);
        videos.update(document.documentElement);
        carousels.update(document.documentElement);
      } else {
        grids.clear();
        videos.clear();
        carousels.clear();
        scan(document.documentElement);
      }
      return;
    }
    scan(document.documentElement);
    if (document.documentElement.dataset.workveilMode === 'compact') videos.update(document.documentElement);
    updateSurfaces(document.documentElement);
    carousels.update(document.documentElement);
    observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['hidden', 'aria-hidden', 'aria-label', 'aria-labelledby', 'class', 'style', 'open',
        'alt', 'title', 'src', 'srcset', 'data-src', 'data-lazy-src', 'data-original', 'data-original-src',
        'data-srcset', 'data-bg', 'data-background', 'data-background-image', 'data-lazy-background',
        'width', 'height', 'usemap', 'href', 'role', 'tabindex', 'contenteditable',
        'aria-live', 'data-status', 'data-decorative-background', ruleAttribute],
    });
    document.addEventListener('keydown', escape);
    document.addEventListener('load', onImageLoad, true);
    window.addEventListener('resize', groups.resize);
  }

  function exit() {
    if (!observer) return;
    observer.disconnect();
    observer = undefined;
    groups.clear();
    navigation.setEnabled(false);
    grids.clear();
    videos.clear();
    carousels.clear();
    document.removeEventListener('keydown', escape);
    document.removeEventListener('load', onImageLoad, true);
    window.removeEventListener('resize', groups.resize);
    for (const attachment of attachments.values()) removeAttachment(attachment);
    for (const [element, attributes] of markers) clearMarkers(element, attributes);
    for (const wrapper of emoji) wrapper.replaceWith(...wrapper.childNodes);
    emoji.clear();
    sequence = 0;
  }

  function refreshVisible() {
    if (!inWorkspace()) groups.clear();
    scan(document.documentElement);
    videos.update(document.documentElement);
    carousels.update(document.documentElement);
    updateSurfaces(document.documentElement);
    refreshGroups();
  }
  return { enter, exit, collapseAttachments, refreshVisible, refreshGroups };
}

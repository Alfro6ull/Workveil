import { imageLabel, imageTools } from './light-images';

const marker = 'data-workveil-image-group';
const groupTools = 'data-workveil-group-tools';
const containers = 'div, section, figure, ul, ol';
const wrappers = 'a[href], div, span, figure, li, picture';
const ignored = `[${imageTools}], [${imageLabel}], script, style, template, noscript, source`;
const protectedRegion = [
  'nav', 'form', 'table', 'button', 'dialog', '[role="navigation"]', '[role="toolbar"]', '[role="tablist"]',
  '[role="grid"]', '[role="status"]', '[role="alert"]', '[aria-live]:not([aria-live="off"])', '[contenteditable]',
  '[hidden]', '[inert]', '[aria-hidden="true"]', '[data-workveil-rule]', '[data-workveil-media-stack]',
  'details:not([open])', '.carousel', '.slick-slider', '.swiper', '[aria-roledescription="carousel" i]',
].join(',');

interface Group {
  list: HTMLElement;
  tools: HTMLElement;
  button: HTMLButtonElement;
  images: HTMLImageElement[];
  open: boolean;
}

const sourceChildren = (node: Element) => Array.from(node.children).filter(child => !child.matches(ignored));
const hasText = (node: Element) => Array.from(node.childNodes).some(n => n instanceof Text && n.data.trim());

function hasMultipleItems(node: Element) {
  let found = false;
  for (let child = node.firstElementChild; child; child = child.nextElementSibling) {
    if (child.matches(ignored)) continue;
    if (found) return true;
    found = true;
  }
  return false;
}

function linksToImage(link: HTMLAnchorElement, img: HTMLImageElement) {
  if (!['http:', 'https:'].includes(link.protocol)) return false;
  return /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(link.pathname) ||
    link.href === img.currentSrc || link.href === img.src || link.matches('[data-lightbox], [data-fancybox], [data-image_lightbox]');
}

// Accept unary picture wrappers only. A caption, destination card, map or other
// site control changes the meaning of the collection and stays in the document.
function soleImage(child: Element) {
  let link: HTMLAnchorElement | undefined;
  while (!(child instanceof HTMLImageElement)) {
    if (!child.matches(wrappers) || hasText(child) ||
      child.matches('[role]:not([role="listitem"],[role="link"]), [onclick]:not(a[href]), [tabindex]:not(a[href])')) return;
    if (child instanceof HTMLAnchorElement) link = child;
    const children = sourceChildren(child);
    if (children.length !== 1) return;
    child = children[0];
  }
  if (child.useMap || child.closest(protectedRegion) || (link && !linksToImage(link, child))) return;
  return child;
}

export function createAttachmentGroups(
  preview: (image: HTMLImageElement) => HTMLButtonElement | undefined,
  setPreviewIndex: (image: HTMLImageElement, index?: number) => void,
  closePreview: (image: HTMLImageElement) => void,
) {
  const groups = new Map<HTMLElement, Group>();
  const owners = new WeakMap<HTMLImageElement, Group>();
  const dirty = new Set<HTMLElement>();

  function consider(node: Element | null) {
    for (let item = node; item instanceof HTMLElement && item.matches(containers + ',' + wrappers + ', img'); item = item.parentElement) {
      if (item.matches(containers) && (groups.has(item) || hasMultipleItems(item))) {
        dirty.add(item);
        break;
      }
    }
  }

  function show(group: Group, open: boolean) {
    if (open) {
      group.list.setAttribute(marker, 'checking');
      open = getComputedStyle(group.list).display !== 'none';
    }
    if (!open && group.open) group.images.forEach(closePreview);
    group.open = open;
    group.list.setAttribute(marker, open ? 'open' : 'closed');
    group.button.setAttribute('aria-expanded', String(open));
  }

  function resize() {
    for (const group of groups.values()) if (group.open) show(group, true);
  }

  function release(img: HTMLImageElement, group: Group) {
    if (owners.get(img) !== group) return;
    owners.delete(img);
    setPreviewIndex(img);
  }

  function remove(group: Group) {
    groups.delete(group.list);
    group.images.forEach(img => release(img, group));
    group.list.removeAttribute(marker);
    group.tools.remove();
  }

  function mount(list: HTMLElement): Group {
    const tools = document.createElement(list.matches('ol, ul') ? 'li' : 'span');
    tools.setAttribute(imageTools, '');
    tools.setAttribute(groupTools, '');
    const button = document.createElement('button');
    button.type = 'button';
    tools.append(button);
    const group: Group = { list, tools, button, images: [], open: false };
    button.addEventListener('click', event => {
      event.stopPropagation();
      show(group, !group.open);
    });
    groups.set(list, group);
    return group;
  }

  function flush() {
    for (const list of dirty) {
      const previous = groups.get(list);
      const images: HTMLImageElement[] = [];
      if (list.isConnected && (!list.hasAttribute(marker) || previous) && !list.closest(protectedRegion) && !hasText(list)) {
        for (const child of sourceChildren(list)) {
          const img = soleImage(child);
          if (!img || !preview(img)) { images.length = 0; break; }
          images.push(img);
        }
      }
      if (images.length < 2) {
        if (previous) remove(previous);
        continue;
      }
      const group = previous ?? mount(list);
      if (group.tools.parentElement !== list || list.firstElementChild !== group.tools) list.prepend(group.tools);
      const members = new Set(images);
      for (const img of group.images) if (!members.has(img)) release(img, group);
      group.images = images;
      images.forEach((img, i) => {
        owners.set(img, group);
        setPreviewIndex(img, i + 1);
      });
      // Native lightboxes often find the next original via nextElementSibling.
      // Put our direct-child toolbars at the end and pair the rows in CSS.
      let nextToolbar: HTMLElement | null = null;
      for (let i = images.length - 1; i >= 0; i--) {
        const toolbar = preview(images[i])?.parentElement;
        if (!toolbar || toolbar.parentElement !== list) continue;
        if (toolbar.nextElementSibling !== nextToolbar) {
          const active = document.activeElement;
          list.insertBefore(toolbar, nextToolbar);
          if (active instanceof HTMLElement && toolbar.contains(active) && active !== document.activeElement) {
            active.focus({ preventScroll: true });
          }
        }
        nextToolbar = toolbar;
      }
      const name = '图片附件（' + images.length + '）';
      if (group.button.textContent !== name) group.button.textContent = name;
      show(group, group.open || images.some(img => preview(img)?.getAttribute('aria-expanded') === 'true'));
    }
    dirty.clear();
  }

  // Lift our display rule synchronously while the image scanner handles a site
  // edit, so a new lazy image inside a closed group can acquire its own control.
  function beforeChanges(records: MutationRecord[]) {
    for (const record of records) {
      const el = record.target instanceof Element ? record.target : record.target.parentElement;
      if (!el || el.closest(ignored)) continue;
      const nodes = [...record.addedNodes, ...record.removedNodes];
      if (nodes.length && nodes.every(n => n instanceof Element && n.matches(ignored)) &&
        !nodes.some(n => n instanceof Element && n.hasAttribute(groupTools) && !n.isConnected)) continue;
      consider(el);
      for (const group of groups.values()) {
        if (!group.list.isConnected || group.list.contains(el) ||
          (record.type === 'attributes' && el.contains(group.list)) || nodes.some(n => n.contains(group.list))) {
          dirty.add(group.list);
          if (!group.open) group.list.setAttribute(marker, 'checking');
        }
      }
    }
  }

  function collapse(target?: EventTarget | null) {
    let closed = false;
    for (const group of groups.values()) {
      if (!group.open || (target && !(target instanceof Node && group.list.contains(target)))) continue;
      const focus = group.list.contains(document.activeElement);
      show(group, false);
      if (focus) group.button.focus({ preventScroll: true });
      closed = true;
    }
    return closed;
  }

  function closeOthers(image: HTMLImageElement) {
    const group = owners.get(image);
    if (group?.open) for (const img of group.images) if (img !== image) closePreview(img);
  }

  function clear() {
    for (const group of groups.values()) remove(group);
    dirty.clear();
  }
  return { consider, beforeChanges, flush, collapse, closeOthers, clear, resize };
}

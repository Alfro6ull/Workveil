import { ngaPost } from '../model/site-adapters';

const tools = 'data-workveil-floor-tools';
const state = 'data-workveil-floor-actions';
const protectedBlock = '[hidden],[inert],[aria-hidden="true"],[data-workveil-rule]';
export const ngaWindow = '.commonwindow[id^="commonwindow"]';

interface Floor {
  cell: HTMLElement;
  bar: HTMLElement;
  button: HTMLButtonElement;
  labels: Map<HTMLAnchorElement, HTMLSpanElement>;
  assignedId?: string;
  previousId?: string | null;
}

function labelActions(floor: Floor, more: HTMLAnchorElement) {
  const { bar, cell, labels } = floor;
  const names = new Map<HTMLAnchorElement, string>([[more, '更多']]);
  const count = bar.querySelector<HTMLAnchorElement>(':scope > span > a.postbtmb:has(> .recommendvalue)');
  if (count) names.set(count, '票数');
  // The mobile buttons have no titles. Match votes against this very post's
  // titled native icons. Leave unfamiliar actions with their site's own label.
  const votes = new Map<string, string>();
  for (const native of cell.querySelectorAll<HTMLAnchorElement>(':scope > .postInfo .goodbad a[title]')) {
    const path = native.querySelector('svg path')?.getAttribute('d');
    if (path && !native.closest('[data-workveil-rule]')) votes.set(path, native.title);
  }
  const current = new Set<HTMLAnchorElement>();
  for (const link of bar.querySelectorAll<HTMLAnchorElement>('a.postbtmb[href]')) {
    const icon = link.querySelector(':scope > svg');
    let name = link.getAttribute('aria-label') || link.title || names.get(link) || votes.get(icon?.querySelector('path')?.getAttribute('d') ?? '');
    // In NGA's More / votes / share strip the trailing arrow opens the share dialog.
    if (!name && count && link === bar.lastElementChild && icon?.getAttribute('viewBox')?.trim() === '0 0 913 1000') name = '分享';
    const label = labels.get(link);
    const hasText = Array.from(link.childNodes).some(n => n !== label && n !== icon &&
      !(link === count && n instanceof Element && n.matches('.recommendvalue')) && n.textContent?.trim());
    if (!name || hasText || link.closest(protectedBlock)) continue;
    const span = label ?? document.createElement('span');
    if (!label) { span.setAttribute(tools, 'label'); labels.set(link, span); }
    if (span.textContent !== name) span.textContent = name;
    if (span.parentElement !== link) link.prepend(span);
    current.add(link);
  }
  for (const [link, label] of labels) {
    if (!current.has(link)) { label.remove(); labels.delete(link); }
  }
}

export function createNgaFloorActions(refresh: () => void) {
  const floors = new Map<HTMLElement, Floor>();
  const nativeChanges = new MutationObserver(refresh);
  let opened: Floor | undefined;
  let serial = 0;

  function close() {
    if (!opened) return;
    opened.cell.setAttribute(state, 'closed');
    opened.button.setAttribute('aria-expanded', 'false');
    opened = undefined;
    document.removeEventListener('click', outside);
  }
  function outside(event: MouseEvent) {
    const target = event.target;
    if (opened && target instanceof Element && !opened.bar.contains(target) && !opened.button.contains(target) &&
        !target.closest(ngaWindow) && target.closest('.posterInfoLine')?.parentElement !== opened.cell) close();
  }
  function toggle(floor: Floor) {
    const wasOpen = opened === floor;
    close();
    if (wasOpen) return;
    opened = floor;
    floor.cell.setAttribute(state, 'open');
    floor.button.setAttribute('aria-expanded', 'true');
    // Wait for the click. Closing on pointerdown can move the next floor out
    // from under the pointer before its button receives pointerup.
    document.addEventListener('click', outside);
  }
  function detach(floor: Floor) {
    if (opened === floor) close();
    const { bar, cell, button } = floor;
    button.remove();
    for (const label of floor.labels.values()) label.remove();
    if (floor.assignedId === bar.id) {
      if (floor.previousId == null) bar.removeAttribute('id');
      else bar.id = floor.previousId;
    }
    if (!cell.querySelector('button[' + tools + '="toggle"]')) cell.removeAttribute(state);
    floors.delete(bar);
  }
  function update(scope?: HTMLElement) {
    nativeChanges.disconnect();
    const active = new Set<HTMLElement>();
    const narrow = scope?.id === 'm_posts_c' && matchMedia('(max-width:640px)').matches;
    const bars = narrow ? scope.querySelectorAll<HTMLElement>('table.postbox > tbody > tr.postrow > td.c2 > .posterInfoLineB') : [];
    for (const bar of bars) {
      const cell = bar.parentElement!;
      const post = cell.closest(ngaPost);
      const header = cell.querySelector(':scope > .posterInfoLine:not(.posterInfoLineB):has([id^="postauthor"])');
      const more = bar.querySelector<HTMLAnchorElement>(':scope > a.postbtmb[id^="allBtnSwll"][href]');
      if (!post || cell.closest('table') !== post || post.parentElement?.closest(ngaPost) || !header) continue;
      nativeChanges.observe(bar, { attributes:true, subtree:true, attributeFilter:['title','aria-label','id','class','style'] });
      if (!more || header.closest(protectedBlock) || bar.closest(protectedBlock) || bar.style.display === 'none' ||
          getComputedStyle(bar).visibility === 'hidden' || bar.querySelector('[data-workveil-rule]') ||
          (!cell.hasAttribute(state) && getComputedStyle(bar).display === 'none')) continue;
      let floor = floors.get(bar);
      if (floor && floor.cell !== cell) { detach(floor); floor = undefined; }
      if (!floor) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = '楼层操作';
        button.setAttribute(tools, 'toggle');
        button.setAttribute('aria-expanded', 'false');
        floor = { bar, cell, button, labels:new Map() };
        floors.set(bar, floor);
        cell.setAttribute(state, 'closed');
        const entry = floor;
        button.addEventListener('click', () => toggle(entry));
      }
      if (!bar.id) {
        floor.previousId = bar.getAttribute('id');
        do { floor.assignedId = 'workveil-floor-actions-' + ++serial; } while (document.getElementById(floor.assignedId));
        bar.id = floor.assignedId;
      }
      floor.button.setAttribute('aria-controls', bar.id);
      const number = cell.querySelector<HTMLElement>(':scope > .postInfo a[id^="postoptswb"]');
      if (number?.id && !number.closest(protectedBlock)) floor.button.setAttribute('aria-describedby', number.id);
      else floor.button.removeAttribute('aria-describedby');
      // The controls stay in their native parent, in native keyboard order.
      if (floor.button.nextElementSibling !== bar) bar.before(floor.button);
      labelActions(floor, more);
      active.add(bar);
    }
    for (const [bar, floor] of floors) if (!active.has(bar)) detach(floor);
    document.documentElement.toggleAttribute('data-workveil-nga-actions', active.size > 0);
  }
  function collapse(event?: KeyboardEvent) {
    if (event && (event.key !== 'Escape' || event.defaultPrevented || event.isComposing)) return;
    const floor = opened;
    if (!floor || (event && event.target !== floor.button && !(event.target instanceof Node && floor.bar.contains(event.target)))) return;
    close();
    if (event) { event.preventDefault(); floor.button.focus({ preventScroll:true }); }
  }
  return { update, collapse };
}

const mainSelector = 'main, [role="main"]';
const railSelector = 'aside, nav, [role="navigation"], [role="complementary"], .sidebar, [class$="-sidebar" i], [id$="-sidebar" i]';
const keep = '[data-workveil-rule="keep"]';
const railMarker = 'data-workveil-rail';
const mainMarker = 'data-workveil-rail-main';

// Keep an author's columns when they fit, even if the viewport is narrow.
// Observe the containing block so a drawer or split pane can change the fit
// without a window resize.
export function createGridFit(mark: (el: Element, attribute: string, active: boolean) => void) {
  const watched = new Map<Element, { parent: HTMLElement; resize: ResizeObserver; measure: () => void }>();
  const fit = 'data-workveil-fit-grid';

  function remove(grid: Element) {
    watched.get(grid)?.resize.disconnect();
    watched.delete(grid);
    mark(grid, fit, false);
  }

  function update(grid: Element, enabled: boolean) {
    const parent = grid.parentElement;
    const previous = watched.get(grid);
    if (!enabled || !parent || !(grid instanceof HTMLElement)) {
      if (previous) remove(grid);
      return;
    }
    if (previous?.parent === parent) { previous.measure(); return; }
    previous?.resize.disconnect();
    function measure() {
      if (!parent || !grid.isConnected || grid.parentElement !== parent) { remove(grid); return; }
      mark(grid, fit, false);
      const style = getComputedStyle(parent);
      const available = parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const natural = Math.max(grid.scrollWidth, grid.getBoundingClientRect().width);
      mark(grid, fit, available > 0 && natural > available + 2);
    }
    let width = -1;
    const resize = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === width) return;
      width = entry.contentRect.width;
      measure();
    });
    watched.set(grid, { parent, resize, measure });
    resize.observe(parent);
    measure();
  }

  function clear() {
    for (const grid of watched.keys()) remove(grid);
  }
  function prune() {
    for (const [grid, { parent }] of watched) {
      if (!grid.isConnected || grid.parentElement !== parent) remove(grid);
    }
  }
  return { update, clear, prune };
}

// An inline/site header menu must stay in place. Only fold a navigation rail
// that demonstrably takes horizontal space away from a separate main column.
function findRail() {
  for (const main of document.querySelectorAll<HTMLElement>(mainSelector)) {
    const content = main.getBoundingClientRect();
    if (!content.width || content.width > innerWidth * .84 || main.closest(keep)) continue;
    const style = getComputedStyle(main);
    for (const rail of document.querySelectorAll<HTMLElement>(railSelector)) {
      if (main.contains(rail) || rail.contains(main) || rail.closest(keep) || rail.querySelector(keep) ||
        rail.querySelectorAll('a[href]').length < 2) continue;
      const bounds = rail.getBoundingClientRect();
      if (bounds.width < 88 || bounds.width > innerWidth * .65 || !bounds.height) continue;
      const left = Math.abs(content.left - bounds.right) <= 32;
      const right = Math.abs(bounds.left - content.right) <= 32;
      if (!left && !right) continue;
      const sharedColumns = main.parentElement && main.parentElement === rail.parentElement &&
        /flex|grid/.test(getComputedStyle(main.parentElement).display);
      const margin = parseFloat(left ? style.marginLeft : style.marginRight);
      if (sharedColumns || margin >= bounds.width * .75) return { main, rail };
    }
  }
}

export function createCompactNavigation() {
  const narrow = matchMedia('(max-width: 48rem)');
  let enabled = false;
  let entry: { main: HTMLElement; rail: HTMLElement; button: HTMLButtonElement } | undefined;

  function show(open: boolean) {
    if (!entry) return;
    const { main, rail, button } = entry;
    rail.setAttribute(railMarker, open ? 'open' : 'closed');
    main.setAttribute(mainMarker, open ? 'open' : 'closed');
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? '收起导航' : '展开导航';
  }

  function escape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented || entry?.rail.getAttribute(railMarker) !== 'open') return;
    if (event.target !== entry.button && !(event.target instanceof Node && entry.rail.contains(event.target))) return;
    event.preventDefault();
    show(false);
    entry.button.focus();
  }

  function clear() {
    if (!entry) return;
    entry.rail.removeAttribute(railMarker);
    entry.main.removeAttribute(mainMarker);
    entry.button.remove();
    entry = undefined;
    document.removeEventListener('keydown', escape);
  }

  function refresh() {
    if (!enabled || !narrow.matches) { clear(); return; }
    if (entry && entry.rail.isConnected && entry.button.parentElement === entry.main && entry.main.isConnected &&
      !entry.main.contains(entry.rail) && !entry.rail.contains(entry.main) &&
      !entry.rail.closest(keep) && !entry.main.closest(keep) && !entry.rail.querySelector(keep)) return;
    clear();
    const layout = findRail();
    if (!layout) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('data-workveil-rail-toggle', '');
    if (layout.rail.id) button.setAttribute('aria-controls', layout.rail.id);
    entry = { ...layout, button };
    show(false);
    button.addEventListener('click', () => {
      const open = button.getAttribute('aria-expanded') !== 'true';
      show(open);
      if (open) Array.from(layout.rail.querySelectorAll<HTMLElement>('a[href], button'))
        .find(el => el.getClientRects().length)?.focus();
    });
    layout.main.prepend(button);
    document.addEventListener('keydown', escape);
  }

  function setEnabled(active: boolean) {
    if (enabled === active) return;
    enabled = active;
    if (active) narrow.addEventListener('change', refresh);
    else narrow.removeEventListener('change', refresh);
    refresh();
  }

  function changed(records: MutationRecord[]) {
    if (!enabled || !narrow.matches) return;
    if (entry) {
      if (!entry.main.isConnected || !entry.rail.isConnected || entry.button.parentElement !== entry.main ||
        entry.main.contains(entry.rail) || entry.rail.contains(entry.main) ||
        records.some(record => record.attributeName === 'data-workveil-rule')) refresh();
      return;
    }
    const regions = `${mainSelector}, ${railSelector}`;
    if (records.some(record => record.attributeName === 'data-workveil-rule' ||
      Array.from(record.addedNodes).some(node => node instanceof Element &&
        (node.matches(regions) || node.querySelector(regions) || (node.matches('a[href]') && node.closest(railSelector)))))) refresh();
  }

  return { setEnabled, changed };
}

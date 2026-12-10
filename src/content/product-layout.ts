import { productDetails } from './product-data';
import { createOfferTable } from './offer-table';
import { steamGallery } from './media-viewer';
import { isSteamProduct } from '../model/site-adapters';

const ui = 'data-workveil-product-tools';
const fold = 'data-workveil-product-fold';
const rules = '[data-workveil-rule]';
const protectedNode = (node: Element) => !!(node.closest(rules) || node.querySelector(rules));

interface Tool {
  element: HTMLElement;
  open?: (expanded: boolean) => void;
}

export function createProductLayout(facts: HTMLDListElement, offers: HTMLElement) {
  const tools = new Map<HTMLElement, Tool>();
  const offerTable = createOfferTable(offers);
  let currentFacts = '';

  function update(scope: HTMLElement | undefined, title: string, frames: Map<Element, string>) {
    const { fields, offers } = scope ? productDetails(scope, title) : { fields:[], offers:[] };
    offerTable.update(offers);
    const key = JSON.stringify(fields);
    if (key !== currentFacts) {
      currentFacts = key;
      facts.replaceChildren(...fields.map(([name, value]) => {
        const cell = document.createElement('div');
        const term = document.createElement('dt');
        const detail = document.createElement('dd');
        term.textContent = name;
        detail.textContent = value;
        cell.append(term, detail);
        return cell;
      }));
    }
    facts.hidden = !fields.length;
    const active = new Set<HTMLElement>();
    function heading(parent: HTMLElement, text: string) {
      active.add(parent);
      let entry = tools.get(parent);
      if (!entry) {
        const element = document.createElement('h2');
        element.setAttribute(ui, 'heading');
        element.textContent = text;
        tools.set(parent, entry = { element });
      }
      if (entry.element !== parent.firstElementChild) parent.prepend(entry.element);
    }
    function disclosure(target: HTMLElement | null, label: string) {
      if (!target?.parentElement || protectedNode(target)) return;
      active.add(target);
      let entry = tools.get(target);
      if (!entry) {
        const element = document.createElement('button');
        element.type = 'button';
        element.setAttribute(ui, 'toggle');
        element.textContent = label;
        if (target.id) element.setAttribute('aria-controls', target.id);
        const open = (expanded: boolean) => {
          element.setAttribute('aria-expanded', String(expanded));
          target.setAttribute(fold, expanded ? 'open' : 'closed');
          if (!expanded) target.querySelectorAll<HTMLMediaElement>('video,audio').forEach(player => player.pause());
        };
        element.addEventListener('click', () => open(element.getAttribute('aria-expanded') !== 'true'));
        open(false);
        tools.set(target, entry = { element, open });
      }
      if (entry.element.nextElementSibling !== target || entry.element.parentElement !== target.parentElement) target.before(entry.element);
    }
    if (scope?.matches('.view_game_page') && !scope.closest(rules)) {
      const purchase = scope.querySelector<HTMLElement>(':scope > .header_buy_row');
      if (purchase?.querySelector('.buy_btn') && fields.some(([name]) => name === '价格')) disclosure(purchase, '购买选项');
      const demo = scope.querySelector<HTMLElement>(':scope > .html_embed_widget');
      if (demo?.querySelector('iframe, .game_frame')) disclosure(demo, '互动演示');
      const columns = scope.querySelector<HTMLElement>(':scope > .columns');
      const copy = columns?.querySelector<HTMLElement>(':scope > .left_col');
      const media = columns?.querySelector<HTMLElement>(':scope > .right_col');
      if (copy && !copy.closest(rules)) {
        frames.set(copy, 'product-copy');
        const description = copy.querySelector<HTMLElement>(':scope > .formatted_description');
        const first = description?.querySelector(`:scope > :not([${ui}], [data-workveil-image-tools])`);
        if (description && !protectedNode(description) && !first?.matches('h1, h2, h3, [role="heading"]')) heading(description, '产品说明');
      }
      if (columns && copy && media && !protectedNode(media) && !columns.closest(rules) &&
        columns.childElementCount === 2 && media.getClientRects().length &&
        media.querySelector('.screenshot_list img, .video_embed iframe') &&
        Array.from(media.children).every(el => el.matches(`.screenshot_list, .video_embed, [data-workveil-video-tools], [${ui}], script, style`))) {
        frames.set(columns, 'product-columns');
        frames.set(media, 'product-media');
        heading(media, '附件');
      }
    } else if (scope && isSteamProduct(new URL(location.href))) {
      for (const secondary of scope.querySelectorAll('.banner_open_in_steam, .page_top_area > .game_title_area')) {
        frames.set(secondary, 'aside');
      }
      const gallery = scope.querySelector<HTMLElement>(steamGallery);
      const media = gallery?.parentElement;
      if (gallery && media && !protectedNode(media)) {
        const overview = media.parentElement;
        const copy = overview?.querySelector<HTMLElement>(':scope > .rightcol');
        if (overview?.id === 'game_highlights' && copy && !copy.closest(rules)) {
          frames.set(overview, 'product-columns');
          frames.set(copy, 'product-copy');
          heading(copy, '产品说明');
        }
        frames.set(media, 'product-media');
        heading(media, '附件');
        disclosure(gallery, '截图与视频');
        const cover = scope.querySelector('#page_header_img');
        if (cover && !protectedNode(cover) && !cover.querySelector('a[href],button:not([data-workveil-attachment-trigger],[data-workveil-attachment-color]),input,[usemap]')) {
          frames.set(cover, 'aside');
        }
        const repeated = scope.querySelector('#appHubAppName_responsive');
        if (repeated?.textContent?.trim() === title && !repeated.querySelector('a,button')) frames.set(repeated, 'title');
      }
    }
    for (const [target, entry] of tools) {
      if (active.has(target)) continue;
      entry.element.remove();
      if (entry.open) target.removeAttribute(fold);
      tools.delete(target);
    }
  }

  function collapse(event?: KeyboardEvent) {
    if (event && (event.key !== 'Escape' || event.defaultPrevented || event.isComposing)) return;
    offerTable.collapse(event);
    for (const [target, { element, open }] of tools) {
      if (!open || target.getAttribute(fold) !== 'open' ||
        (event && event.target !== element && !(event.target instanceof Node && target.contains(event.target)))) continue;
      open(false);
      if (event) { event.preventDefault(); element.focus({ preventScroll: true }); }
    }
  }
  return { update, collapse };
}

import { postSelector, replyParts } from '../model/site-adapters';
import { postFragment } from '../model/quote-visit';
import { createLegacyQuoteSources, creditLabel, quoteCredit } from './legacy-quote-sources';
import { createNgaFloorActions } from './nga-floor-actions';

const marker = 'data-workveil-quote';
const buttonMark = 'data-workveil-quote-tools';
const blocked = '[hidden], [inert], [aria-hidden="true"], [data-workveil-rule="hide"]';
const rules = '[data-workveil-rule]';
const plain = (value?: string | null) => (value ?? '').replace(/\s+/g, ' ').trim();

export function createDiscussionLayout(refresh: () => void) {
  const folds = new Map<HTMLElement, { row:HTMLElement; button:HTMLButtonElement; by:string }>();
  const legacy = createLegacyQuoteSources();
  const floorActions = createNgaFloorActions(refresh);

  function setOpen(quote: HTMLElement, open: boolean) {
    const fold = folds.get(quote);
    if (!fold) return;
    const state = open ? 'open' : 'closed';
    if (quote.getAttribute(marker) !== state) quote.setAttribute(marker, state);
    if (fold.button.getAttribute('aria-expanded') !== String(open)) fold.button.setAttribute('aria-expanded', String(open));
    const label = (open ? '收起引用' : '展开引用') + (fold.by ? ' · ' + fold.by : '');
    if (fold.button.textContent !== label) fold.button.textContent = label;
    const link = fold.row.querySelector('a');
    if (link && link.hidden !== open) link.hidden = open;
  }

  function update(scope: HTMLElement | undefined, title: string, frames: Map<Element, string>) {
    floorActions.update(scope);
    const active = new Set<HTMLElement>();
    const matched = legacy.update(scope);
    const pager = scope?.id === 'm_posts_c' && scope.closest('#mc')?.querySelector('#m_pbtnbtm:has([name="pageball"] a[href])');
    if (pager) frames.set(pager, 'reply-pager');
    if (scope?.querySelector(':scope > .action-bar.bar-bottom .pagination')) {
      const bar = scope.querySelector(':scope > .action-bar.bar-top');
      if (bar) frames.set(bar, 'aside');
    }
    for (const post of scope?.querySelectorAll<HTMLElement>(postSelector) ?? []) {
      if (post.closest(blocked) || post.parentElement?.closest(postSelector)) continue;
      const { nga, phpbb, body, header, author, time, floor, quotes } = replyParts(post);
      frames.set(post, 'reply');
      if (body !== post) frames.set(body, 'reply-body');
      if (header !== post) frames.set(header, 'reply-meta');
      if (author) frames.set(author, 'reply-author');
      if (time) frames.set(time, 'reply-time');
      if (floor) frames.set(floor, 'reply-floor');
      const credits = new Map<HTMLElement, HTMLAnchorElement | null>();
      if (nga || phpbb) {
        const sources = nga ? '.quote a[href*="#pid"], a.block_txt[title="打开链接"][href*="#pid"]' : 'blockquote cite a[href]';
        for (const link of body.querySelectorAll<HTMLAnchorElement>(sources)) {
          if (link.hasAttribute('data-workveil-quote-source') || link.origin !== location.origin ||
              !postFragment.test(link.hash.slice(1)) || link.closest(rules + ',' + blocked)) continue;
          const nativePath = nga ? /\/read\.php$/i : /\/viewtopic\.php$/i;
          if (!link.getAttribute('href')?.startsWith('#') && !nativePath.test(link.pathname)) continue;
          frames.set(link, 'reply-citation');
          const quote = link.closest<HTMLElement>(quotes);
          if (!quote || link.hasAttribute('download') || !(quoteCredit(quote)?.contains(link) ||
              (nga && link.parentElement === quote && link.matches('a.block_txt[title="打开链接"]')))) continue;
          const earlier = credits.get(quote);
          credits.set(quote, earlier === undefined || earlier?.href === link.href ? link : null);
        }
      }
      const subject = nga ? post.querySelector('h3[id^="postsubject"]') : phpbb ? post.querySelector('.postbody h3') : null;
      const repeated = plain(subject?.textContent).replace(/^(?:re:\s*)+/i, '') === title;
      if (subject && repeated && !subject.querySelector('button, input') &&
        (!subject.querySelector('a') || (phpbb && subject.querySelector('a')?.getAttribute('href') === header.querySelector('a.unread[href],a[title="Post"][href]')?.getAttribute('href')))) {
        frames.set(subject, 'title');
      }
      let hasReply: boolean | undefined;
      for (const quote of body.querySelectorAll<HTMLElement>(quotes)) {
        if (quote.closest(blocked)) continue;
        frames.set(quote, 'reply-quote');
        if (quote.parentElement?.closest(quotes) || quote.closest(rules) || quote.querySelector(rules)) continue;
        const generatedText = matched.get(quote)?.textContent?.length ?? 0;
        if (!quote.querySelector(quotes) && plain(quote.textContent).length - generatedText < 180 && quote.querySelectorAll('br').length < 6) continue;
        if (hasReply === undefined) {
          const copy = body.cloneNode(true) as Element;
          copy.querySelectorAll(quotes + ', ' + blocked + ',script,style,[data-workveil-quote-row],[data-workveil-image-tools]').forEach(n => n.remove());
          hasReply = !!(plain(copy.textContent) || copy.querySelector('img:not([src="about:blank"]),video,iframe'));
        }
        if (!hasReply) continue;
        const who = nga ? quote.querySelector(':scope > .userlink, :scope > cite') : quoteCredit(quote);
        const by = who && !who.closest(blocked) && !who.querySelector(blocked) ? creditLabel(who).replace(/\s+wrote:.*$/i, '') : '';
        let fold = folds.get(quote);
        if (!fold) {
          const row = document.createElement('span');
          row.setAttribute('data-workveil-quote-row', '');
          const button = document.createElement('button');
          button.type = 'button';
          button.setAttribute(buttonMark, '');
          row.append(button);
          fold = { row, button, by };
          folds.set(quote, fold);
          button.addEventListener('click', () => setOpen(quote, quote.getAttribute(marker) !== 'open'));
        }
        const { row, button } = fold;
        fold.by = by;
        if (quote.id) button.setAttribute('aria-controls', quote.id);
        else button.removeAttribute('aria-controls');
        const source = credits.get(quote) ?? matched.get(quote);
        let shortcut = row.querySelector('a');
        if (source) {
          if (!shortcut) {
            shortcut = document.createElement('a');
            shortcut.setAttribute('data-workveil-quote-source', 'summary');
            row.append(shortcut);
          }
          if (shortcut.href !== source.href) shortcut.href = source.href;
          if (shortcut.target !== source.target) shortcut.target = source.target;
          const rel = source.target === '_blank' && !source.relList.contains('noopener') ? (source.rel + ' noopener').trim() : source.rel;
          if (shortcut.rel !== rel) shortcut.rel = rel;
          const inferred = source === matched.get(quote);
          const label = inferred ? '定位本页原文' : '查看原发言';
          if (shortcut.textContent !== label) shortcut.textContent = label;
          const title = inferred ? source.title : label;
          if (shortcut.title !== title) shortcut.title = title;
        } else shortcut?.remove();
        setOpen(quote, quote.getAttribute(marker) === 'open');
        if (row.nextElementSibling !== quote) quote.before(row);
        active.add(quote);
      }
    }
    for (const [quote, fold] of folds) {
      if (active.has(quote)) continue;
      fold.row.remove();
      quote.removeAttribute(marker);
      folds.delete(quote);
    }
  }

  function collapse(event?: KeyboardEvent) {
    floorActions.collapse(event);
    if (event && (event.key !== 'Escape' || event.defaultPrevented || event.isComposing)) return;
    for (const [quote, { button }] of folds) {
      if (quote.getAttribute(marker) !== 'open' || (event && event.target !== button && !(event.target instanceof Node && quote.contains(event.target)))) continue;
      setOpen(quote, false);
      if (event) { event.preventDefault(); button.focus({ preventScroll:true }); }
    }
  }
  function reveal(link: Element) {
    const folded = link.closest('[data-workveil-quote-row]')?.nextElementSibling;
    if (folded instanceof HTMLElement) setOpen(folded, false);
    const quote = link.closest<HTMLElement>('[' + marker + '="closed"]');
    if (quote) setOpen(quote, true);
  }
  return { update, collapse, reveal };
}

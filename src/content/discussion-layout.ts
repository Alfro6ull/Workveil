import { postSelector, replyParts } from '../model/site-adapters';
import { postFragment } from '../model/quote-visit';

const marker = 'data-workveil-quote';
const buttonMark = 'data-workveil-quote-tools';
const blocked = '[hidden], [inert], [aria-hidden="true"], [data-workveil-rule="hide"]';
const rules = '[data-workveil-rule]';
const plain = (value?: string | null) => (value ?? '').replace(/\s+/g, ' ').trim();

export function createDiscussionLayout() {
  const buttons = new Map<HTMLElement, HTMLButtonElement>();

  function update(scope: HTMLElement | undefined, title: string, frames: Map<Element, string>) {
    const active = new Set<HTMLElement>();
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
      if (nga || phpbb) {
        const sources = nga ? '.quote a[href*="#pid"], a.block_txt[title="打开链接"][href*="#pid"]' : 'blockquote cite a[href]';
        for (const link of body.querySelectorAll<HTMLAnchorElement>(sources)) {
          if (link.origin !== location.origin || !postFragment.test(link.hash.slice(1)) || link.closest(rules + ',' + blocked)) continue;
          const nativePath = nga ? /\/read\.php$/i : /\/viewtopic\.php$/i;
          if (link.getAttribute('href')?.startsWith('#') || nativePath.test(link.pathname)) frames.set(link, 'reply-citation');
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
        if (!quote.querySelector(quotes) && plain(quote.textContent).length < 180 && quote.querySelectorAll('br').length < 6) continue;
        if (hasReply === undefined) {
          const copy = body.cloneNode(true) as Element;
          copy.querySelectorAll(quotes + ', ' + blocked + ',script,style,[' + buttonMark + '],[data-workveil-image-tools]').forEach(n => n.remove());
          hasReply = !!(plain(copy.textContent) || copy.querySelector('img:not([src="about:blank"]),video,iframe'));
        }
        if (!hasReply) continue;
        const who = quote.querySelector(nga ? ':scope > .userlink, :scope > cite' : ':scope > cite, :scope > div > cite');
        const by = who && !who.closest(blocked) && !who.querySelector(blocked) ? plain(who.textContent) : '';
        let button = buttons.get(quote);
        if (!button) {
          button = document.createElement('button');
          button.type = 'button';
          button.setAttribute(buttonMark, '');
          button.setAttribute('aria-expanded', 'false');
          quote.setAttribute(marker, 'closed');
          buttons.set(quote, button);
          button.addEventListener('click', () => toggle(quote));
        }
        const label = by ? '引用 · ' + by : '引用';
        if (button.textContent !== label) button.textContent = label;
        if (quote.id) button.setAttribute('aria-controls', quote.id);
        else button.removeAttribute('aria-controls');
        if (button.nextElementSibling !== quote || button.parentElement !== quote.parentElement) quote.before(button);
        active.add(quote);
      }
    }
    for (const [quote, button] of buttons) {
      if (active.has(quote)) continue;
      button.remove();
      quote.removeAttribute(marker);
      buttons.delete(quote);
    }
  }

  function toggle(quote: HTMLElement) {
    const open = quote.getAttribute(marker) !== 'open';
    quote.setAttribute(marker, open ? 'open' : 'closed');
    buttons.get(quote)?.setAttribute('aria-expanded', String(open));
  }

  function collapse(event?: KeyboardEvent) {
    if (event && (event.key !== 'Escape' || event.defaultPrevented || event.isComposing)) return;
    for (const [quote, button] of buttons) {
      if (quote.getAttribute(marker) !== 'open' || (event && event.target !== button && !(event.target instanceof Node && quote.contains(event.target)))) continue;
      toggle(quote);
      if (event) { event.preventDefault(); button.focus({ preventScroll:true }); }
    }
  }
  function reveal(link: Element) {
    const quote = link.closest<HTMLElement>('[' + marker + '="closed"]');
    if (quote && buttons.has(quote)) toggle(quote);
  }
  return { update, collapse, reveal };
}

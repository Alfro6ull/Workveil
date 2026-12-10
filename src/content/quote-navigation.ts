import { atQuotePage, postFragment, quoteMessage, quoteTrailLimit, returningTo, type QuoteOrigin, type QuoteVisit } from '../model/quote-visit';

const replySelector = '[data-workveil-frame="reply"]';
const citationSelector = 'a[data-workveil-frame="reply-citation"]';
const sourceSelector = 'a[data-workveil-quote-source]';
const blocked = '[hidden], [inert], [aria-hidden="true"], [data-workveil-rule="hide"]';

interface TabNavigation extends EventTarget {
  currentEntry: NavigationHistoryEntry | null;
  entries(): NavigationHistoryEntry[];
  traverseTo(key: string): { finished: Promise<NavigationHistoryEntry> };
}
const navigation = (window as Window & { navigation?: TabNavigation }).navigation;

function postAt(id: string) {
  return document.getElementById(id)?.closest<HTMLElement>(replySelector);
}
function citations(post: Element, fragment: string, source?: QuoteOrigin['source']) {
  const selector = source === 'summary' || source === 'matched' ? 'a[data-workveil-quote-source="' + source + '"]' : citationSelector;
  return Array.from(post.querySelectorAll<HTMLAnchorElement>(selector)).filter(a => a.hash.slice(1) === fragment);
}
function remember(visit: QuoteVisit | null) {
  return chrome.runtime.sendMessage({ type:quoteMessage, visit }).catch(() => false);
}

export function createQuoteNavigation(button: HTMLButtonElement, reveal: (link: Element) => void) {
  let visit: QuoteVisit | undefined;
  let pending = false;
  let navigating = false;
  let closed = false;

  function settle() {
    if (!visit || !pending || !atQuotePage(location.href, visit) || document.documentElement.dataset.workveilWorkspaceView !== 'document') return;
    const origin = visit.restore;
    const post = postAt(origin?.post ?? new URL(visit.url).hash.slice(1));
    if (!post?.getClientRects().length || post.closest(blocked)) return;
    pending = false;
    if (origin) {
      const link = citations(post, origin.citation, origin.source)[origin.occurrence];
      if (link) reveal(link);
      const target = link?.getClientRects().length ? link : post;
      const y = target === post ? origin.postTop : Math.min(innerHeight - 24, origin.linkTop);
      window.scrollBy({ top:target.getBoundingClientRect().top - y, behavior:'instant' });
      if (target instanceof HTMLAnchorElement) target.focus({ preventScroll:true });
    } else {
      post.scrollIntoView({ block:'start', behavior:'instant' });
      const permalink = post.querySelector<HTMLAnchorElement>('a[data-workveil-frame="reply-floor"][href], .postbody .author a.unread[href]');
      (permalink ?? post.querySelector<HTMLAnchorElement>('a[data-workveil-frame="reply-author"]'))?.focus({ preventScroll:true });
    }
    if (!visit.trail.length) { visit = undefined; void remember(null); }
  }

  function receive(next: QuoteVisit) {
    visit = next;
    pending = true;
    const last = next.trail.at(-1);
    button.hidden = !last;
    if (last) button.textContent = '↩ 返回' + (last.label ? ' ' + last.label : '刚才的回复');
    settle();
  }

  function move(next: QuoteVisit, local: boolean, navigate: () => void | Promise<unknown>) {
    if (navigating) return;
    const from = location.href;
    const saved = remember(next);
    const go = () => {
      if (closed || from !== location.href) return;
      visit = next;
      const result = navigate();
      if (local) {
        // The browser restores its own fragment scroll and focus during traversal.
        if (result) {
          navigating = true;
          void result.then(() => requestAnimationFrame(() => {
            navigating = false;
            if (!closed && visit === next) receive(next);
          }), () => { navigating = false; });
        } else receive(next);
      }
    };
    if (local) go();
    else {
      navigating = true;
      void saved.then(go).finally(() => { navigating = false; });
    }
  }

  function follow(event: MouseEvent) {
    if (!event.isTrusted || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey ||
        event.shiftKey || event.altKey || document.documentElement.dataset.workveilWorkspaceView !== 'document') return;
    const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>(citationSelector + ',' + sourceSelector);
    if (!link || link.hasAttribute('download') || link.origin !== location.origin ||
        (link.target && !['_blank','_self'].includes(link.target)) || link.closest(blocked)) return;
    const post = link.closest<HTMLElement>(replySelector);
    const sourceId = post?.querySelector(':scope > tbody > tr.postrow > td > a[id^="pid"][id$="Anchor"]')?.id || post?.id;
    const targetId = link.hash.slice(1);
    if (!post || !sourceId || !postFragment.test(sourceId) || !postFragment.test(targetId)) return;
    event.preventDefault();
    if (navigating) return;
    const destination = new URL(link.href);
    const currentTopic = new URL(location.href).searchParams.get('tid');
    const otherTopic = currentTopic && destination.searchParams.has('tid') && destination.searchParams.get('tid') !== currentTopic;
    const local = !otherTopic && !!postAt(targetId);
    const floor = post.querySelector('[data-workveil-frame="reply-floor"]');
    const author = post.querySelector('[data-workveil-frame="reply-author"]');
    const visibleText = (n: Element | null) => n?.getClientRects().length && !n.closest(blocked) && !n.querySelector(blocked) ? n.textContent?.trim() : '';
    const speaker = visibleText(author);
    const kind = link.dataset.workveilQuoteSource;
    const source = kind === 'summary' || kind === 'matched' ? kind : undefined;
    const origin: QuoteOrigin = {
      url:location.href, entry:navigation?.currentEntry?.key ?? '', post:sourceId, citation:targetId, source,
      occurrence:citations(post,targetId,source).indexOf(link), linkTop:link.getBoundingClientRect().top, postTop:post.getBoundingClientRect().top,
      label:(visibleText(floor) || (speaker ? speaker + ' 的回复' : '')).slice(0,160),
    };
    const url = local ? new URL(link.hash, location.href).href : destination.href;
    const next = { url, trail:[...(visit?.trail ?? []), origin].slice(-quoteTrailLimit) };
    move(next, local, () => { if (url !== location.href) location.assign(url); });
  }

  function back() {
    if (!visit?.trail.length || navigating) return;
    const next = returningTo(visit.trail, visit.trail.length - 1);
    const origin = next.restore!;
    const entry = navigation?.entries().find(e => e.key === origin.entry && e.url === origin.url);
    const local = entry?.sameDocument ?? (origin.url.split('#')[0] === location.href.split('#')[0] && !!postAt(origin.post));
    move(next, local, () => {
      if (entry && entry.key !== navigation?.currentEntry?.key) {
        return navigation!.traverseTo(entry.key).finished.catch(() => location.replace(origin.url));
      }
      if (local) history.replaceState(history.state, '', origin.url);
      else location.replace(origin.url);
    });
  }

  function onLocation() {
    if (!visit || atQuotePage(location.href, visit)) return;
    const index = visit.trail.map(s => s.url).lastIndexOf(location.href);
    if (index >= 0) {
      const next = returningTo(visit.trail, index);
      void remember(next);
      visit = next;
      requestAnimationFrame(() => { if (!closed && visit === next) receive(next); });
    } else {
      visit = undefined;
      pending = false;
      button.hidden = true;
      void remember(null);
    }
  }
  document.addEventListener('click', follow);
  navigation?.addEventListener('currententrychange', onLocation);
  window.addEventListener('popstate', onLocation);
  window.addEventListener('hashchange', onLocation);
  window.addEventListener('pageshow', onLocation);
  button.addEventListener('click', back);
  return {
    receive, settle,
    close() {
      closed = true;
      if (visit || navigating) void remember(null);
      document.removeEventListener('click', follow);
      navigation?.removeEventListener('currententrychange', onLocation);
      window.removeEventListener('popstate', onLocation);
      window.removeEventListener('hashchange', onLocation);
      window.removeEventListener('pageshow', onLocation);
      button.removeEventListener('click', back);
    },
  };
}

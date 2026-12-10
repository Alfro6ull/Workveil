import { phpbbPost, replyParts } from '../model/site-adapters';

const protectedBlock = '[hidden], [inert], [aria-hidden="true"], [data-workveil-rule]';
const ignored = 'blockquote,cite,.spoiler,.inline-attachment,.attachbox,script,style,template,button,input,img,svg,' +
  protectedBlock + ',[data-workveil-quote-row],[data-workveil-quote-source],[data-workveil-image-tools],[data-workveil-image-label],[data-workveil-attachment-trigger],[data-workveil-attachment-color],[data-workveil-video-tools],[data-workveil-group-tools]';
const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();

// Compare the author's own words. Quoted replies, attachment captions and controls
// can appear verbatim in several posts without being written by any of their authors.
function ownText(root: Element) {
  const parts: string[] = [];
  function read(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) { parts.push(node.textContent ?? ''); return; }
    if (!(node instanceof Element)) return;
    if (node.matches(ignored)) { parts.push(' '); return; }
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') { parts.push(' '); return; }
    const block = node.matches('br,p,div,li,pre,section');
    if (block) parts.push(' ');
    node.childNodes.forEach(read);
    if (block) parts.push(' ');
  }
  root.childNodes.forEach(read);
  return normalize(parts.join(''));
}

export function quoteCredit(quote: Element) {
  return quote.querySelector<HTMLElement>(':scope > cite, :scope > div > cite');
}

export function creditLabel(cite: Element) {
  return normalize(Array.from(cite.childNodes, n =>
    n instanceof Element && n.hasAttribute('data-workveil-quote-source') ? '' : n.textContent ?? '').join(''));
}

export function createLegacyQuoteSources() {
  const links = new Map<HTMLElement, HTMLAnchorElement>();

  function update(scope?: HTMLElement) {
    const active = new Set<HTMLElement>();
    const candidates = new Map<string, { id:number; body:Element; text?:string }[]>();
    const requests: { id:number; by:string; quote:HTMLElement; cite:HTMLElement }[] = [];
    // Modern phpBB citations already carry authors, profile URLs and post links.
    if (scope?.querySelector('blockquote cite:not(:has(a:not([data-workveil-quote-source])))')) {
      for (const post of scope.querySelectorAll<HTMLElement>(phpbbPost)) {
        const id = /^p(\d+)$/.exec(post.id);
        if (!id || post.closest(protectedBlock) || post.parentElement?.closest(phpbbPost) || !post.getClientRects().length) continue;
        const { author, body } = replyParts(post);
        const number = Number(id[1]);
        if (!Number.isSafeInteger(number) || body.closest(protectedBlock) || !body.getClientRects().length || getComputedStyle(body).visibility === 'hidden') continue;
        const name = normalize(author?.textContent ?? '');
        if (name && author?.matches('a[href]') && !author.closest(protectedBlock) && !author.querySelector(protectedBlock) && !body.querySelector('[data-workveil-rule]')) {
          const entries = candidates.get(name) ?? [];
          entries.push({ id:number, body });
          candidates.set(name, entries);
        }
        for (const quote of body.querySelectorAll<HTMLElement>('blockquote')) {
          const cite = quoteCredit(quote);
          if (!cite || quote.matches('[cite],[data-post-id]') || cite.hasAttribute('data-post-id') ||
              cite.querySelector(':not(a[data-workveil-quote-source="matched"])') || quote.closest(protectedBlock) || quote.querySelector('[data-workveil-rule]')) continue;
          const by = /^(.+?)\s+wrote:$/i.exec(creditLabel(cite))?.[1];
          if (by && !cite.closest(protectedBlock)) requests.push({ id:number, by, quote, cite });
        }
      }
    }
    for (const { id, by, quote, cite } of requests) {
      const earlier = candidates.get(by)?.filter(post => post.id < id);
      if (!earlier?.length) continue;
      const passage = ownText(quote);
      if (passage.length < 32) continue;
      const matches = earlier.filter(post => (post.text ??= ownText(post.body)).includes(passage));
      if (matches.length !== 1 || (matches[0].text !== passage && passage.length < 80)) continue;
      const href = '#p' + matches[0].id;
      let link = links.get(quote);
      if (!link) {
        link = document.createElement('a');
        link.setAttribute('data-workveil-quote-source', 'matched');
        link.textContent = '定位本页原文';
        link.title = '按作者和引文定位到本页相符的发言';
        links.set(quote, link);
      }
      if (link.getAttribute('href') !== href) link.setAttribute('href', href);
      if (link.parentElement !== cite) cite.append(link);
      active.add(quote);
    }
    for (const [quote, link] of links) {
      if (!active.has(quote)) { link.remove(); links.delete(quote); }
    }
    return links;
  }
  return { update };
}

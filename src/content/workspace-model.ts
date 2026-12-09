import { postSelector } from '../model/site-adapters';

const normalized = (value: string | null | undefined) => value?.replace(/\s+/g, ' ').trim() || '';
const topicRow = 'tr.topicrow, tr[data-topic-id], tr[data-thread-id]';
const product = '[itemtype$="/Product" i], [data-product-page], .product-page, .product_page, .view_game_page';
const semanticMain = 'main, [role="main"]';
const blocked = '[hidden], [inert], [aria-hidden="true"], [data-workveil-rule="hide"]';
export const workspaceStructure = `${semanticMain}, article, ${product}, ${postSelector}, ${topicRow}, #mw-content-text, h1, h2, h3, h4, [role="heading"], caption, title`;

function first(selector: string, scope: ParentNode = document) {
  return Array.from(scope.querySelectorAll<HTMLElement>(selector)).find(node => !node.closest(blocked));
}

export function describePage() {
  const wiki = first('#mw-content-text');
  const topics = first(topicRow)?.closest('table');
  const reply = first(postSelector);
  const products = Array.from(document.querySelectorAll<HTMLElement>(product)).filter(node =>
    !node.closest(blocked) && !node.parentElement?.closest(product));
  const item = products.length === 1 ? products[0] : undefined;
  const main = first(semanticMain);
  const articles = document.querySelectorAll('article');
  const scope = wiki ?? (reply && (reply.closest<HTMLElement>(semanticMain) ?? reply.parentElement)) ?? topics ??
    item ?? main ?? (articles.length === 1 ? articles[0] : document.body);
  const kind = wiki ? '技术手册' : reply ? '讨论记录' : topics ? '议题清单' : item ? '产品资料' : '参考资料';
  const nativeTitle = item && !wiki && !topics && !reply ? (first('h1', item) ?? first('h1')) : wiki ? document.querySelector<HTMLElement>('#firstHeading') :
    reply ? first('.topic-title, h1', scope) : first('h1, [role="heading"][aria-level="1"]', scope);
  const metaTitle = document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content;
  const heading = nativeTitle?.cloneNode(true) as HTMLElement | undefined;
  heading?.querySelectorAll('[data-workveil-decorative-emoji], [hidden], [aria-hidden="true"]').forEach(el => el.remove());
  const parts = normalized(metaTitle || document.title).split(/\s+[|–—-]\s+/);
  let title = normalized(heading?.textContent) || parts[0] || location.hostname;
  if (wiki && /^(首页|首頁|main page|home)$/i.test(title) && parts[1]) title = parts[1] + ' · ' + title;
  const author = item ? normalized(document.querySelector<HTMLMetaElement>('meta[name="author"], meta[name="twitter:creator"], meta[property="twitter:creator"]')?.content) : '';
  return { scope, kind, title, nativeTitle, author };
}

export interface Section { target: HTMLElement; name: string; nested?: boolean }

export function pageSections(scope: HTMLElement, kind: string, title: string): Section[] {
  const sections: Section[] = [];
  const discussion = kind === '讨论记录';
  const topics = kind === '议题清单';
  const candidates = scope.querySelectorAll<HTMLElement>(discussion ? postSelector : topics ? topicRow :
    'h2, h3, h4, [role="heading"], caption');
  for (const node of candidates) {
    if (node.closest(`${blocked}, nav, [role="navigation"], form, [role="search"], [data-workveil-workspace]`) ||
      !node.getClientRects().length || getComputedStyle(node).visibility !== 'visible') continue;
    let name: string;
    if (discussion) {
      name = normalized(node.dataset.author || node.querySelector('.postbody .author strong, [data-author], [rel="author"], .username, .author')?.textContent);
      if (name) name = (sections.length + 1) + ' · ' + name;
    } else if (topics) {
      const topic = node.querySelector('a.topic, a.topictitle, a.topic-title, [data-topic-title]') ?? node.querySelector('td:nth-child(2) a[href]');
      name = normalized(topic?.textContent);
    } else {
      name = normalized(node.innerText);
    }
    if (!name || name === title || sections.some(section => section.name === name)) continue;
    sections.push({ target: node, name, nested: !discussion && !topics && node.matches('h3, h4, [aria-level="3"], [aria-level="4"]') });
  }
  return sections;
}

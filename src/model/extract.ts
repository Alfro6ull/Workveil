import { Readability } from '@mozilla/readability';
import { collectSubtitles } from './subtitles';
import { safeImage, safeLink } from './markdown';
import { ruleAttribute } from './rules';
import { isSteamProduct, ngaPost, postSelector as posts, replyParts, steamRoot } from './site-adapters';
import type { Block, Inline, Snapshot, TableCell } from './snapshot';

const excluded = [
  'script', 'style', 'noscript', 'template', 'iframe', 'object', 'embed', 'svg', 'canvas',
  'input', 'select', 'textarea', 'video', 'audio', 'dialog', '[hidden]',
  '[data-workveil-attachment-trigger]', '[data-workveil-attachment-color]', '[data-workveil-cover]',
  '[data-workveil-workspace]', '[data-workveil-columns]', '[data-workveil-video-tools]', '[data-workveil-rail-toggle]', '[data-workveil-product-tools]', '[data-workveil-quote-row]', '[data-workveil-quote-source]',
  '[data-workveil-image-tools]', '[data-workveil-image-label]', '[data-workveil-floor-tools]',
  '[data-workveil-reader]', '[data-workveil-picker]',
].join(',');
const clutter = [
  'nav', 'form', 'button', '[role="navigation"]', '[role="toolbar"]', '[aria-hidden="true"]',
  '.ad-banner', '.advertisement', '.adsbygoogle', '[data-ad-slot]', '.floating-promo',
  '.avatar', '.user-avatar', '.author-avatar', '.post-avatar',
].join(',');
const keep = `[${ruleAttribute}="keep"]`;
const hide = `[${ruleAttribute}="hide"]`;

const anchorAttribute = 'data-workveil-source-fragment';
const normalize = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();

function snapshotId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function selectedFragment(region: Element | Range) {
  const container = document.createElement('div');
  const start = region instanceof Range ? region.commonAncestorContainer : region;
  const element = start instanceof Element ? start : start.parentElement;
  const fragment = element?.closest('[id]')?.id;
  if (fragment) container.setAttribute(anchorAttribute, fragment);
  if (region instanceof Range) {
    const selection = region.cloneContents();
    const link = element?.closest('a[href]');
    if (link) {
      const wrapper = link.cloneNode(false) as Element;
      wrapper.append(selection);
      container.append(wrapper);
    } else {
      container.append(selection);
    }
  } else {
    container.append(region.cloneNode(true));
  }
  return container;
}

function clean(root: ParentNode, url: string, steam = false) {
  root.querySelectorAll(`${excluded}, ${hide}`).forEach((element) => element.remove());
  root.querySelectorAll(clutter).forEach(element => {
    if (steam && element.matches('.sysreq_contents > .game_area_sys_req, .sysreq_contents')) return;
    if (!element.closest(keep) && !element.querySelector(keep)) element.remove();
  });
  root.querySelectorAll<HTMLElement>('[style]').forEach((element) => {
    // Steam's operating system tabs hide inactive panels in the page layout.
    if (steam && element.matches('.sysreq_contents > .game_area_sys_req, .sysreq_contents')) return;
    if (element.style.display === 'none' || element.style.visibility === 'hidden') element.remove();
  });
  root.querySelectorAll<HTMLElement>('[id]').forEach((element) => {
    element.setAttribute(anchorAttribute, element.id);
  });
  // Resolve links before Readability processes a detached clone.
  root.querySelectorAll('a[href]').forEach((link) => {
    const href = safeLink(link.getAttribute('href') ?? '', url);
    if (href) link.setAttribute('href', href);
    else link.removeAttribute('href');
  });
  root.querySelectorAll('img').forEach((image) => {
    const source = safeImage(
      image.getAttribute('data-lazy-src') || image.getAttribute('data-original-src') ||
      image.getAttribute('data-src') || image.getAttribute('data-original') ||
      image.getAttribute('src') || '', url);
    image.removeAttribute('srcset');
    if (source) image.setAttribute('src', source);
    else image.remove();
  });
}

function parts(node: Node, href?: string, format?: Inline['format']): Inline[] {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent?.replace(/\s+/g, ' ') ?? '';
    return text ? [{ text, ...(href && { href }), ...(format && { format }) }] : [];
  }
  if (!(node instanceof Element)) return [];
  if (node.tagName === 'BR') return [{ text: ' ' }];
  if (node.tagName === 'IMG') return [];
  const nextHref = node.tagName === 'A' ? node.getAttribute('href') ?? undefined : href;
  const nextFormat = node.matches('strong,b') ? 'strong' : node.matches('em,i') ? 'em' : node.matches('code,kbd,samp') ? 'code' : format;
  const nested = Array.from(node.childNodes).flatMap((child) => parts(child, nextHref, nextFormat));
  return node.matches('p,li,div,section,article') && nested.length
    ? [{ text: ' ' }, ...nested, { text: ' ' }]
    : nested;
}

function inlineOf(node: Node): Inline[] {
  const inline: Inline[] = [];
  for (const part of parts(node)) {
    if (!inline.length || inline.at(-1)?.text.endsWith(' ')) part.text = part.text.trimStart();
    if (part.text) inline.push(part);
  }
  const last = inline.at(-1);
  if (last) {
    last.text = last.text.trimEnd();
    if (!last.text) inline.pop();
  }
  return inline;
}

function rowsOf(table: HTMLTableElement): TableCell[][] {
  const rows = Array.from(table.rows);
  const remainingByGroup = new Map<Element | null, number>();
  return rows.map((row) => {
    if (!remainingByGroup.has(row.parentElement)) {
      remainingByGroup.set(row.parentElement, rows.filter((entry) => entry.parentElement === row.parentElement).length);
    }
    const groupRows = remainingByGroup.get(row.parentElement)!;
    remainingByGroup.set(row.parentElement, groupRows - 1);
    return Array.from(row.cells, cell => {
      const linked = cell.querySelector('a[href]') ? cell.cloneNode(true) as Element : undefined;
      for (const link of linked?.querySelectorAll('a[href]') ?? []) {
        if (link.textContent?.trim()) continue;
        const label = link.getAttribute('aria-label') || link.getAttribute('title') || link.querySelector('img[alt]')?.getAttribute('alt');
        if (label?.trim()) link.textContent = label;
      }
      const inline = linked && inlineOf(linked);
      return {
        text: normalize(cell.textContent) || normalize(inline?.map(part => part.text).join('')),
        ...(inline?.some(part => part.href) && { inline }),
        header: cell.tagName === 'TH',
        rowspan: cell.rowSpan === 0 ? groupRows : Math.min(groupRows, cell.rowSpan),
        colspan: cell.colSpan,
      };
    });
  });
}

function nearestFragment(element: Element, fallback?: string): string | undefined {
  let outerFragment: string | undefined;
  for (let current: Element | null = element; current; current = current.parentElement) {
    const fragment = current.getAttribute(anchorAttribute) ?? current.id;
    if (fragment && (current === element || current.matches('article,section,' + posts))) return fragment;
    if (fragment) outerFragment ??= fragment;
    if (current.matches('article,section')) {
      const heading = current.querySelector(':scope > :is(h1,h2,h3,h4,h5,h6)[id]');
      if (heading?.id) return heading.id;
    }
  }
  return fallback ?? outerFragment;
}

function isFeedLike(root: Element): boolean {
  // Avoid presenting a homepage or short-card feed as a complete article.
  // Forum threads and structured tables have their own semantic extraction paths.
  if (root.querySelector('table,' + posts) || root.matches(posts)) return false;

  const articles = Array.from(root.querySelectorAll('article'));
  const cardGroups = [
    '.card', '[class~="feed-item"]', '[class~="post-item"]',
    '[class~="result-item"]', '[class~="stream-item"]', '[class~="entry-card"]',
    '[class~="news-card"]', '[class~="content-card"]',
  ];
  const candidates = [articles, ...cardGroups.map(selector => Array.from(root.querySelectorAll(selector)))];
  for (const cards of candidates) {
    if (cards.length < 5) continue;
    const lengths = cards.map(card => normalize(card.textContent).length).sort((a, b) => a - b);
    const median = lengths[Math.floor(lengths.length / 2)] ?? 0;
    const maximum = lengths.at(-1) ?? 0;
    const linkedCards = cards.filter(card => card.querySelector('a[href]')).length;
    if (median > 0 && median < 600 && maximum < 1800 && linkedCards / cards.length >= 0.6) return true;
  }
  return false;
}

function extractBlocks(root: Element, base: string): Block[] {
  const result: Block[] = [];
  let precedingFragment: string | undefined;
  function add(element: Element, info: Omit<Block, 'id' | 'anchor'>) {
    const fragment = nearestFragment(element, precedingFragment);
    result.push({
      ...info,
      id: 'block-' + (result.length + 1),
      anchor: {
        ...(fragment && { fragment }),
        quote: normalize(info.text || info.rows?.flat().map((cell) => cell.text).join(' ')).slice(0, 180),
      },
    });
  }

  function addText(element: Element, kind: 'heading' | 'text' | 'quote', level?: number) {
    const inline = inlineOf(element);
    const text = normalize(inline.map((part) => part.text).join(''));
    if (text) add(element, { kind, text, inline, ...(level && { level }) });
  }

  function addImage(image: Element) {
    const imageUrl = safeImage(image.getAttribute('src') ?? '', base);
    if (!imageUrl) return;
    const caption = image.closest('figure')?.querySelector(':scope > figcaption');
    const text = normalize(caption?.textContent) || normalize(image.getAttribute('alt')) || '暂无文字说明';
    const href = safeLink(image.closest('a[href]')?.getAttribute('href') ?? '', base);
    add(image, { kind: 'attachment', text, imageUrl, ...(href && { inline: [{ text, href }] }) });
  }

  function addReply(post: Element) {
    const { nga, phpbb, body, author:authorElement, time:timeElement, floor:floorElement, quotes } = replyParts(post);
    const quoteElement = body.querySelector(quotes + ',[data-reply-to]');
    const author = normalize(post.getAttribute('data-author') || authorElement?.getAttribute('data-author') || authorElement?.textContent);
    const time = normalize(post.getAttribute('data-time') || timeElement?.getAttribute('datetime') ||
      timeElement?.getAttribute('data-time') || timeElement?.textContent);
    const floor = normalize(post.getAttribute('data-floor') || floorElement?.getAttribute('data-floor') || floorElement?.textContent);
    const citation = quoteElement?.querySelector('cite');
    const target = quoteElement?.querySelector(nga ? 'a.userlink' : phpbb ? 'cite a[href]' : 'a[href]') ?? post.querySelector('a[data-reply-to]');
    const replyTo = normalize(post.getAttribute('data-reply-to') || quoteElement?.getAttribute('data-reply-to') || target?.textContent ||
      target?.getAttribute('href') || quoteElement?.getAttribute('cite') || citation?.textContent);
    const copy = body.cloneNode(true) as Element;
    const metadata = body === post ? ',header,footer,[data-author],[rel="author"],.author,.username,time,[data-time],[data-floor],.floor' : '';
    copy.querySelectorAll(quotes + ',table,pre,figure' + metadata).forEach(node => node.remove());
    const inline = inlineOf(copy);
    const text = normalize(inline.map((part) => part.text).join(''));
    const anchor = nga ? post.querySelector('td > a[id^="pid"][id$="Anchor"]') : null;
    add(anchor ?? post, {
      kind: 'reply', text, inline,
      ...(author && { author }), ...(time && { time }), ...(floor && { floor }), ...(replyTo && { replyTo }),
    });
    const nested = quotes + ', table, pre';
    for (const rich of body.querySelectorAll(nested + ', img')) {
      const outer = rich.parentElement?.closest(nested);
      if (outer && body.contains(outer)) continue;
      if (nga && rich.matches('.quote')) {
        addText(rich, 'quote');
        rich.querySelectorAll('img').forEach(addImage);
      } else visit(rich);
    }
  }

  function visit(element: Element) {
    if (element.matches(posts)) {
      addReply(element);
      return;
    }
    if (element.matches('h1,h2,h3,h4,h5,h6')) {
      precedingFragment = nearestFragment(element);
      addText(element, 'heading', Number(element.tagName[1]));
      return;
    }
    if (element instanceof HTMLTableElement) {
      const rows = rowsOf(element);
      if (rows.some((row) => row.length)) add(element, { kind: 'table', text: normalize(element.caption?.textContent), rows });
      return;
    }
    if (element.matches('ul,ol')) {
      const items = Array.from(element.querySelectorAll(':scope > li'), inlineOf);
      if (items.length) add(element, {
        kind: 'list', text: normalize(element.textContent), ordered: element.tagName === 'OL', items,
      });
      element.querySelectorAll('li img').forEach(addImage);
      return;
    }
    if (element.tagName === 'PRE') {
      const text = element.textContent ?? '';
      if (text.trim()) add(element, { kind: 'code', text: text.replace(/\n$/, '') });
      return;
    }
    if (element.tagName === 'BLOCKQUOTE') {
      addText(element, 'quote');
      element.querySelectorAll('img').forEach(addImage);
      return;
    }
    if (element.tagName === 'IMG') {
      addImage(element);
      return;
    }
    if (element.tagName === 'FIGURE' && element.querySelector('img')) {
      for (const child of element.children) if (child.tagName !== 'FIGCAPTION') visit(child);
      return;
    }
    if (element.tagName === 'FIGCAPTION') return;
    if (element.matches('p,dt,dd') || !element.querySelector('article,section,div,p,h1,h2,h3,h4,h5,h6,blockquote,pre,ul,ol,table,figure,' + posts)) {
      addText(element, 'text');
      element.querySelectorAll('img').forEach(addImage);
      return;
    }

    // A structural wrapper can also have its own short text or inline links.
    let available: Inline[] = [];
    function flush() {
      const text = normalize(available.map((part) => part.text).join(''));
      if (text) add(element, { kind: 'text', text, inline: available });
      available = [];
    }
    for (const child of element.childNodes) {
      if (child instanceof Element && !child.matches('a,abbr,b,code,em,i,kbd,small,span,strong,sup,sub')) {
        flush();
        visit(child);
      } else {
        available.push(...parts(child));
        if (child instanceof Element) child.querySelectorAll('img').forEach(addImage);
      }
    }
    flush();
  }

  visit(root);
  return result;
}

export function extractSnapshot(region?: Element | Range): Snapshot | null {
  if (region instanceof Range && region.collapsed) return null;
  const url = document.URL;
  const base = document.baseURI;
  const capturedAt = new Date().toISOString();
  let title = normalize(document.title);
  let unsupportedMediaNotice: string | undefined;
  let root: Element;
  if (region) {
    const node = region instanceof Range ? region.commonAncestorContainer : region;
    const selected = node instanceof Element ? node : node.parentElement;
    if (selected?.closest(hide)) return null;
    root = selectedFragment(region);
    clean(root, base);
  } else {
    // Work exclusively on a clone. Semantic pages keep their structure instead
    // of letting Readability drop tightly formatted cells and short replies.
    const clone = document.cloneNode(true) as Document;
    const steam = isSteamProduct(new URL(url));
    const meaningfulSvg = Array.from(clone.querySelectorAll('svg')).filter(svg => {
      const width = Number.parseFloat(svg.getAttribute('width') ?? '');
      const height = Number.parseFloat(svg.getAttribute('height') ?? '');
      return (width >= 120 && height >= 80) || Boolean(svg.querySelector('image,foreignObject'));
    }).length;
    const canvases = Array.from(clone.querySelectorAll('canvas')).filter(canvas => canvas.width >= 120 && canvas.height >= 80).length;
    const frames = clone.querySelectorAll('iframe[title], iframe[src], object[data], embed[src]').length;
    const labels = [
      meaningfulSvg ? `SVG 图形 ${meaningfulSvg} 个` : '',
      canvases ? `Canvas 画布 ${canvases} 个` : '',
      frames ? `嵌入框架 ${frames} 个` : '',
    ].filter(Boolean);
    if (labels.length) unsupportedMediaNotice = `原页面还包含${labels.join('、')}。深度阅读暂不提取这些交互或图形内容，请通过来源页面查看。`;
    clean(clone, base, steam);
    const ngaThread = clone.querySelector(ngaPost)?.closest('#m_posts_c');
    if (ngaThread) title = normalize(clone.querySelector('#currentTopicName')?.textContent) || title;
    const semantic = ngaThread ?? clone.querySelector('main, [role="main"]')
      ?? (clone.querySelectorAll('article').length === 1 ? clone.querySelector('article') : null)
      ?? clone.body;
    const retained = [...clone.querySelectorAll(keep)];
    if (!retained.length && !steam && isFeedLike(semantic)) return null;
    const product = steam && !retained.length ? steamRoot(clone, capturedAt) : undefined;
    if (product) {
      root = product;
    } else if (retained.some(element => !semantic.contains(element))) {
      const assembled = clone.createElement('div');
      const outside = retained.filter(element => !semantic.contains(element) && !element.contains(semantic) &&
        !element.parentElement?.closest(keep));
      const sections = [...outside, semantic].sort((a, b) =>
        a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
      assembled.append(...sections);
      root = assembled;
    } else if (retained.length || semantic.querySelector('table,' + posts) || semantic.matches(posts)) {
      root = semantic;
    } else {
      const article = new Readability(clone.cloneNode(true) as Document, { keepClasses: true }).parse();
      if (article?.content) {
        root = new DOMParser().parseFromString(article.content, 'text/html').body;
        title = normalize(article.title) || title;
      } else {
        root = semantic;
      }
    }
  }
  const blocks = extractBlocks(root, base);
  const media = region instanceof Range ? undefined : collectSubtitles(region ?? document);
  if (media) blocks.push(...media.blocks);
  if (!media?.hasVideo && !blocks.some(block => block.text || block.rows?.length)) return null;
  return {
    id: snapshotId(),
    version: 1,
    title: title || new URL(url).hostname,
    url,
    capturedAt,
    kind: blocks.some(block => block.kind === 'reply') ? 'discussion' : media?.blocks.length ? 'transcript' : 'handbook',
    ...([unsupportedMediaNotice, media?.hasVideo ? media.notice : undefined].filter(Boolean).length
      ? { mediaNotice: [unsupportedMediaNotice, media?.hasVideo ? media.notice : undefined].filter(Boolean).join(' ') }
      : {}),
    blocks,
  };
}

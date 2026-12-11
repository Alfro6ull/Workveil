import { describePage, pageSections, workspaceStructure, type Section } from './workspace-model';
import { mediaViewerFrame } from './media-viewer';
import { productFields } from './product-data';
import { createProductLayout } from './product-layout';
import { createDiscussionLayout } from './discussion-layout';
import { createQuoteNavigation } from './quote-navigation';
import { ngaWindow } from './nga-floor-actions';
import { postSelector } from '../model/site-adapters';

const hostAttribute = 'data-workveil-workspace';
const frameAttribute = 'data-workveil-frame';
const viewAttribute = 'data-workveil-workspace-view';
const exempt = 'script, style, link, template, noscript, dialog, [role="dialog"], [aria-modal="true"], [popover], [role="alert"], [role="status"], [aria-live], [data-workveil-cover], [data-workveil-reader], [data-workveil-picker]';
const owned = '[data-workveil-image-tools], [data-workveil-image-label], [data-workveil-decorative-emoji], [data-workveil-rail-toggle], [data-workveil-video-tools], [data-workveil-product-tools], [data-workveil-quote-row], [data-workveil-quote-source], [data-workveil-floor-tools]';
const markup = `
  <header class="bar">
    <div class="brand"><svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3.5 4.5h6.2c1 0 1.7.35 2.3.95.6-.6 1.3-.95 2.3-.95h6.2v14h-6.2c-1 0-1.7.35-2.3 1-.6-.65-1.3-1-2.3-1H3.5zM12 5.5v13M6 8h3.5M6 11h3.5"/></svg><strong>资料工作台</strong></div>
    <div class="actions"><button class="menu" type="button" aria-controls="outline" aria-expanded="false">页面目录</button><button class="tools" type="button" aria-pressed="false">站点工具</button><button class="exit" type="button">返回原网页</button></div>
  </header>
  <button class="quote-back" type="button" hidden></button>
  <nav id="outline" aria-label="本页目录"><div class="rail-title">本页目录</div>
    <div class="search"><input type="search" aria-label="筛选目录" placeholder="筛选目录" autocomplete="off"></div>
    <div class="links"></div><p class="empty" hidden>没有匹配的章节</p>
  </nav>
  <div class="intro"><div class="type"></div><div class="title" role="heading" aria-level="1"></div>
    <div class="source"><span>来源</span><b></b><span class="post-count" hidden></span></div><dl class="facts" aria-label="产品资料" hidden></dl>
    <section class="offers" aria-labelledby="offers-title" hidden><h2 id="offers-title">报价明细</h2>
      <table aria-labelledby="offers-title"><thead><tr><th scope="col">版本或内容</th><th scope="col">页面报价</th><th scope="col">原站入口</th></tr></thead><tbody id="offer-rows"></tbody></table>
      <button type="button" class="more-offers" aria-controls="offer-rows" aria-expanded="false" hidden></button>
    </section></div>`;

const style = `
:host { all:initial; display:block; color-scheme:light; direction:ltr; font:14px/1.5 system-ui,"PingFang SC","Microsoft YaHei",sans-serif; color:#17283d; text-align:start }
*,*::before,*::after { box-sizing:border-box } [hidden] { display:none !important }
button,input { font:inherit; color:inherit } button { cursor:pointer } button:focus-visible,input:focus-visible { outline:2px solid #418cff; outline-offset:2px }
.bar { position:fixed; inset:0 0 auto; height:52px; z-index:2147483000; display:flex; align-items:center; padding:0 26px; gap:20px; background:#1c304a; color:white; border-bottom:1px solid #12263d }
.brand,.actions,.source { display:flex; align-items:center }.brand { gap:10px; flex:none }.brand strong { font-size:16px; font-weight:650; letter-spacing:.025em }.brand svg {color:#a6c8fa}
.actions { gap:8px; margin-inline-start:auto }.actions button { background:transparent; border:1px solid transparent; color:#edf3fa; padding:5px 10px; font-size:13px; border-radius:4px; white-space:nowrap }
.actions button:hover,.actions button[aria-pressed="true"] { background:#314a66 }.actions .exit { border-color:#60738b }.actions .menu { display:none }
nav { position:fixed; inset:52px auto 0 0; width:216px; z-index:2147482999; background:#f5f7fa; border-right:1px solid #dce2e9; padding:32px 14px; overflow:auto; overscroll-behavior:contain }
.rail-title,.search { margin:0 10px 14px }.rail-title,.type { color:#54677e; font-size:12px; font-weight:650; letter-spacing:.06em }
.search input { width:100%; padding:6px 9px; border:1px solid #cbd5e1; background:white; border-radius:4px; font-size:13px }
.links button { display:block; width:100%; border:0; border-inline-start:3px solid transparent; background:none; text-align:start; padding:7px 10px; color:#394c63; font-size:13px; line-height:1.45; overflow-wrap:anywhere; border-radius:0 4px 4px 0 }
.links button.nested { padding-inline-start:23px }.links button:hover { background:#e9edf3 }.links button[aria-current="location"] { color:#204f84; background:#e3ecf7; border-inline-start-color:#3871ab; font-weight:650 }
.empty { color:#566678; margin:0 10px; font-size:13px }
.intro { padding:30px 0 20px; border-bottom:1px solid #d9e1e9; margin:0 0 22px }.type { color:#44658a }.title { margin:6px 0 10px; color:#18283b; font-weight:650; font-size:clamp(24px,2.6vw,35px); line-height:1.23; overflow-wrap:anywhere; letter-spacing:-.025em }.source { gap:10px; color:#677587; font-size:13px }.source b { color:#3c5069; font-weight:500; overflow-wrap:anywhere }
:host([data-full]) :is(nav,.intro,.actions .menu) { display:none }
:host([data-full]) .bar { inset:auto 0 0; height:44px }
.facts { display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);margin:18px 0 0;border:1px solid #d8e1e9;border-radius:5px;background:#f7f9fb }
.facts > div { padding:10px 15px;min-width:0 }.facts > div + div { border-inline-start:1px solid #d8e1e9 }
.facts dt { color:#53677e;font-size:12px;font-weight:600 }.facts dd { margin:3px 0 0;color:#203650;font-size:14px;font-weight:550;overflow-wrap:anywhere }
.intro:has(.facts:not([hidden])) { border-bottom:0;padding-bottom:0;margin-bottom:12px }
.post-count { padding-inline-start:10px;border-inline-start:1px solid #cbd5df }
.quote-back { position:fixed;inset:auto max(16px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) auto;z-index:2147482998;
  max-width:calc(100vw - 32px);padding:8px 14px;border:1px solid #476588;border-radius:5px;background:#213c5b;color:white;
  box-shadow:0 2px 8px #112e4e24;font-size:14px;font-weight:550;overflow:hidden;white-space:nowrap;text-overflow:ellipsis }
.quote-back:hover {background:#2e4c6d}:host([data-full]) .quote-back {display:none}
.intro:has(.post-count:not([hidden])) { border:0;margin-bottom:0 }.source { flex-wrap:wrap }
.offers { margin:18px 0 16px;color:#263b50 }.offers h2 { font-size:17px;line-height:1.4;margin:0 0 8px;font-weight:650 }
.offers table { border-collapse:collapse;width:100%;table-layout:fixed;text-align:start;font-size:14px;line-height:1.4 }
.offers th,.offers td { text-align:start;padding:8px 12px;vertical-align:middle;border-bottom:1px solid #dce3e9;overflow-wrap:anywhere }
.offers thead th { background:#f2f5f8;color:#475c71;font-size:12px;font-weight:600;border-top:1px solid #dce3e9 }
.offers th:nth-child(2) { width:29% }.offers th:nth-child(3) { width:108px }
.offers tbody th { font-weight:550 }.offers small { display:block;color:#52667a;font-size:12px;font-weight:400;margin-top:2px }
.offers td strong { font-weight:600;font-variant-numeric:tabular-nums }.offer-sale { display:flex;align-items:baseline;flex-wrap:wrap;gap:0 7px;font-size:12px;margin-top:2px }
.offer-sale span { color:#236450;font-weight:600 }.offer-sale s { color:#58697b }
.offers button,.offers a { color:#225688;background:none;border:0;font:500 13px/1.4 system-ui,sans-serif;cursor:pointer;text-decoration:underline;text-underline-offset:3px;padding:5px 0;white-space:nowrap }
.offers a { display:inline-block }.offers a:focus-visible { outline:2px solid #418cff;outline-offset:2px }.offers .more-offers { margin:5px 0 0;padding:7px 2px }
@media(max-width:640px) { .offers { margin:13px 0 }.offers th,.offers td { padding:7px 5px }.offers th:nth-child(2){width:29%}.offers th:nth-child(3){width:79px}.offer-sale{column-gap:5px}.offers table{font-size:13px} }
@media(max-width:640px) { .facts{grid-auto-flow:row;margin-top:12px}.facts>div{display:grid;grid-template-columns:4.2em 1fr;align-items:baseline;padding:7px 11px}.facts>div+div{border-inline-start:0;border-block-start:1px solid #e0e6ec}.facts dd{margin:0} }
@media(max-width:900px) { .bar { padding:0 14px; gap:8px }.actions { gap:2px }.actions .menu { display:block }.actions button { padding:5px 7px } nav { display:none; width:min(270px,83vw); box-shadow:5px 8px 20px #20304426 } :host([data-menu]) nav { display:block }.intro { padding:21px 0 16px; margin-bottom:16px } }
@media(max-width:350px) { .brand svg {display:none}.bar {padding:0 8px}.actions button {padding:5px}.brand strong {font-size:14px} }`;

export function mountWorkspace(exit: () => void, layoutChanged: () => void) {
  const host = document.createElement('div');
  host.setAttribute(hostAttribute, '');
  const shadow = host.attachShadow({ mode: 'open' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(style);
  shadow.adoptedStyleSheets = [sheet];
  shadow.innerHTML = markup;
  const get = <T extends HTMLElement>(selector: string) => shadow.querySelector<T>(selector)!;
  const links = get('.links');
  const search = get<HTMLInputElement>('input');
  const tools = get<HTMLButtonElement>('.tools');
  const menu = get<HTMLButtonElement>('.menu');
  const html = document.documentElement;
  const product = createProductLayout(get<HTMLDListElement>('.facts'), get('.offers'));
  const discussion = createDiscussionLayout(queueRefresh);
  const quoteNavigation = createQuoteNavigation(get<HTMLButtonElement>('.quote-back'), discussion.reveal);
  const frames = new Map<Element, string>();
  let sections: Section[] = [];
  let scope: HTMLElement;
  let columnHead: HTMLTableSectionElement | undefined;
  let full = false;
  let isProduct = false;
  let isDiscussion = false;
  let documentScroll = 0;
  let refreshTimer = 0;
  let scrollFrame = 0;
  let purchaseScope: Element | null = null;
  const purchaseObserver = new MutationObserver(queueRefresh);

  function menuOpen(open: boolean) {
    host.toggleAttribute('data-menu', open);
    menu.setAttribute('aria-expanded', String(open));
  }
  function filter() {
    const query = search.value.trim().toLocaleLowerCase();
    let count = 0;
    for (const link of links.querySelectorAll('button')) {
      link.hidden = !link.textContent?.toLocaleLowerCase().includes(query);
      if (!link.hidden) count++;
    }
    get('.empty').hidden = count !== 0;
  }
  function highlight() {
    scrollFrame = 0;
    let active = 0;
    if (window.scrollY > 5) {
      for (let i = 0; i < sections.length; i++) {
        const box = sections[i].target.getBoundingClientRect();
        if (box.height && box.top <= 80) active = i + 1;
      }
    }
    const previous = links.querySelector('[aria-current]');
    if (previous !== links.children[active]) {
      previous?.removeAttribute('aria-current');
      links.children[active]?.setAttribute('aria-current', 'location');
    }
  }
  function onScroll() {
    if (!full && !scrollFrame) scrollFrame = requestAnimationFrame(highlight);
  }
  function renderLinks(next: Section[]) {
    if (links.childElementCount && next.length === sections.length &&
      next.every((s, i) => s.target === sections[i].target && s.name === sections[i].name && s.nested === sections[i].nested)) return;
    sections = next;
    const nodes = [{ name: '概览', nested: false }, ...next].map(section => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = section.name;
      button.classList.toggle('nested', Boolean(section.nested));
      return button;
    });
    links.replaceChildren(...nodes);
    get('.search').hidden = next.length < 5;
    if (next.length < 5) search.value = '';
    filter();
    highlight();
  }
  function refresh() {
    const page = describePage();
    scope = page.scope;
    isProduct = page.kind === '产品资料';
    isDiscussion = page.kind === '讨论记录';
    const purchase = isProduct && !full ? scope.querySelector('#game_area_purchase') : null;
    if (purchase !== purchaseScope) {
      purchaseObserver.disconnect();
      if (purchase) purchaseObserver.observe(purchase, { subtree:true, attributes:true,
        attributeFilter:['class','style','href','hidden','inert','disabled','aria-disabled','aria-hidden'] });
      purchaseScope = purchase;
    }
    if (columnHead && columnHead.parentElement !== scope) { columnHead.remove(); columnHead = undefined; }
    if (scope instanceof HTMLTableElement && !scope.tHead && !scope.querySelector('th')) {
      // Supply names only when the cells themselves identify all four fields.
      const row = scope.querySelector<HTMLTableRowElement>('tr.topicrow, tr[data-topic-id], tr[data-thread-id]');
      const selectors = ['.replies', '.topic, .topictitle', '.author', '.replydate'];
      if (row?.cells.length === 4 && selectors.every((s, i) => row.cells[i].querySelector(s))) {
        columnHead = scope.createTHead();
        columnHead.setAttribute('data-workveil-columns', '');
        const labels = columnHead.insertRow();
        for (const name of ['回复', '议题', '发起人', '最近回复']) {
          const th = document.createElement('th');
          th.scope = 'col';
          th.textContent = name;
          labels.append(th);
        }
      }
    }
    if (host.parentElement !== document.body) document.body.prepend(host);
    const next = new Map<Element, string>();
    if (scope !== document.body) {
      next.set(scope, 'content');
      for (let branch: Element = scope; branch.parentElement; branch = branch.parentElement) {
        const parent = branch.parentElement;
        if (parent === html) break;
        if (parent !== document.body) next.set(parent, 'path');
        for (const sibling of parent.children) {
          if (sibling === branch || sibling === host || sibling.matches(exempt) ||
              (isDiscussion && scope.id === 'm_posts_c' && sibling.matches(ngaWindow))) continue;
          next.set(sibling, mediaViewerFrame(sibling) ?? 'aside');
        }
      }
    }
    // A source title with buttons, anchors or other controls remains operable.
    const nativeLink = page.nativeTitle?.querySelector<HTMLAnchorElement>('a[href]');
    const selfLink = nativeLink && nativeLink.origin === location.origin && nativeLink.pathname === location.pathname &&
      nativeLink.search === location.search;
    if (page.nativeTitle && scope.contains(page.nativeTitle) &&
      (!nativeLink || selfLink) && !page.nativeTitle.querySelector('button, input, [tabindex]')) {
      next.set(page.nativeTitle, 'title');
    }
    product.update(isProduct && !full ? scope : undefined, page.title, next);
    discussion.update(isDiscussion && !full ? scope : undefined, page.title, next);
    for (const [el, tag] of frames) {
      if (next.get(el) === tag) continue;
      if (el.getAttribute(frameAttribute) === tag) el.removeAttribute(frameAttribute);
      frames.delete(el);
    }
    for (const [el, tag] of next) {
      if (el.hasAttribute(frameAttribute)) continue;
      el.setAttribute(frameAttribute, tag);
      frames.set(el, tag);
    }
    html.setAttribute('data-workveil-document-kind', page.kind);
    get('.type').textContent = page.kind;
    get('.title').textContent = page.title;
    get('.source b').textContent = location.hostname;
    if (!full) {
      renderLinks(pageSections(scope, page.kind, page.title));
      const label = isDiscussion ? '本页发言' : '本页目录';
      get('.rail-title').textContent = label;
      get('nav').setAttribute('aria-label', label);
      search.placeholder = isDiscussion ? '筛选发言' : '筛选目录';
      search.setAttribute('aria-label', search.placeholder);
      get('.empty').textContent = isDiscussion ? '没有匹配的发言' : '没有匹配的章节';
      get('.post-count').hidden = !isDiscussion;
      if (isDiscussion) get('.post-count').textContent = '本页 ' + sections.length + ' 条发言';
      quoteNavigation.settle();
    }
  }
  function queueRefresh() {
    if (!refreshTimer) refreshTimer = window.setTimeout(() => { refreshTimer = 0; refresh(); }, 80);
  }
  function setView(showFull: boolean) {
    full = showFull;
    html.setAttribute(viewAttribute, full ? 'full' : 'document');
    host.toggleAttribute('data-full', full);
    tools.textContent = full ? '回到资料页' : '站点工具';
    tools.setAttribute('aria-pressed', String(full));
    menuOpen(false);
    refresh();
  }
  links.addEventListener('click', event => {
    const button = event.target instanceof Element && event.target.closest('button');
    if (!button) return;
    const section = sections[Array.prototype.indexOf.call(links.children, button) - 1];
    if (section) section.target.scrollIntoView({ block: 'start', behavior: 'instant' });
    else window.scrollTo({ top: 0, behavior: 'instant' });
    if (host.hasAttribute('data-menu')) { menuOpen(false); menu.focus({ preventScroll: true }); }
    onScroll();
  });
  search.addEventListener('input', filter);
  menu.addEventListener('click', () => {
    const open = !host.hasAttribute('data-menu');
    menuOpen(open);
    if (open) (get('.search').hidden ? links.querySelector('button') : search)?.focus();
  });
  tools.addEventListener('click', () => {
    if (!full) documentScroll = window.scrollY;
    setView(!full);
    layoutChanged();
    window.scrollTo({ top: full ? 0 : documentScroll, behavior: 'instant' });
  });
  get('.exit').addEventListener('click', exit);
  function foldedPageStart(target: Element) {
    return target.id === 'top' && target.closest('[data-workveil-frame="aside"]') && !target.getClientRects().length &&
      Boolean(target.compareDocumentPosition(scope) & Node.DOCUMENT_POSITION_FOLLOWING);
  }
  // Repeated activation of the same fragment does not fire hashchange.
  function followPageStart(event: MouseEvent) {
    if (full || location.hash !== '#top' || event.defaultPrevented || event.button !== 0 ||
      event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href]');
    if (!link || link.href !== location.href || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    const target = document.getElementById('top');
    if (target && foldedPageStart(target)) window.scrollTo({ top: 0, behavior: 'instant' });
  }
  function revealFragment() {
    if (full || !location.hash) return;
    let id;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    const target = document.getElementById(id);
    if (!target || !target.closest('[data-workveil-frame="aside"]') || target.getClientRects().length) return;
    if (foldedPageStart(target)) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    documentScroll = window.scrollY;
    setView(true);
    layoutChanged();
    target.scrollIntoView();
  }
  window.addEventListener('hashchange', revealFragment);
  document.addEventListener('click', followPageStart);
  const dismissMenu = (event: Event) => {
    if (!host.hasAttribute('data-menu')) return;
    if (event instanceof KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      menu.focus({ preventScroll: true });
    } else if (event.composedPath().includes(host)) return;
    menuOpen(false);
  };
  setView(false);
  const observer = new MutationObserver(records => {
    if (!host.isConnected || !scope.isConnected || records.some(r => {
      const el = r.target instanceof Element ? r.target : r.target.parentElement;
      if (!el || el.closest(owned)) return false;
      if (['hidden','inert','aria-hidden'].includes(r.attributeName ?? '')) return isDiscussion && !!el.closest(postSelector);
      if (r.attributeName === 'href') return isDiscussion && !!el.closest(postSelector);
      if (r.type === 'attributes') return r.attributeName === 'data-workveil-rule' || (isProduct && (scope.contains(el) || el.matches('meta'))) ||
        (isDiscussion && !!el.closest(postSelector));
      if (isDiscussion && el.closest(postSelector) && (r.type === 'characterData' ||
        [...r.addedNodes, ...r.removedNodes].some(n => !(n instanceof Element) || !n.matches(owned)))) return true;
      if (isProduct && (el.closest(productFields) || [...r.addedNodes, ...r.removedNodes].some(n =>
        n instanceof Element && (n.matches(productFields + ', .columns, .right_col, .screenshot_list, .video_embed, .highlight_ctn') ||
        n.querySelector(productFields))))) return true;
      if (el.closest('title,h1,h2,h3,h4,caption,[role="heading"]')) return true;
      if (r.target === document.body || frames.get(el) === 'path') return true;
      return [...r.addedNodes, ...r.removedNodes].some(n => n instanceof Element && !n.matches(owned) &&
        (n.matches(workspaceStructure) || n.querySelector(workspaceStructure)));
    })) queueRefresh();
  });
  observer.observe(html, { childList:true, characterData:true, subtree:true, attributes:true, attributeFilter:['data-workveil-rule','content','itemprop','data-os','data-author','data-floor','data-time','datetime','href','hidden','inert','aria-hidden'] });
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', queueRefresh);
  document.addEventListener('keydown', dismissMenu);
  function collapse(event?: KeyboardEvent) { product.collapse(event); discussion.collapse(event); }
  document.addEventListener('keydown', collapse);
  const pauseFoldedMedia = (event: Event) => {
    if (event.target instanceof HTMLMediaElement && event.target.closest('[data-workveil-product-fold="closed"]')) event.target.pause();
  };
  document.addEventListener('play', pauseFoldedMedia, true);
  document.addEventListener('pointerdown', dismissMenu);
  return {
    refresh: queueRefresh,
    receiveQuote: quoteNavigation.receive,
    collapse,
    close() {
      observer.disconnect();
      purchaseObserver.disconnect();
      quoteNavigation.close();
      product.update(undefined, '', new Map());
      discussion.update(undefined, '', new Map());
      clearTimeout(refreshTimer);
      cancelAnimationFrame(scrollFrame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', queueRefresh);
      document.removeEventListener('keydown', dismissMenu);
      document.removeEventListener('keydown', collapse);
      document.removeEventListener('play', pauseFoldedMedia, true);
      document.removeEventListener('pointerdown', dismissMenu);
      for (const [el, tag] of frames) if (el.getAttribute(frameAttribute) === tag) el.removeAttribute(frameAttribute);
      window.removeEventListener('hashchange', revealFragment);
      document.removeEventListener('click', followPageStart);
      columnHead?.remove();
      html.removeAttribute('data-workveil-document-kind');
      html.removeAttribute(viewAttribute);
      host.remove();
    },
  };
}

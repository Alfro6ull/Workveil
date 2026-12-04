import { safeImage, safeLink, snapshotMarkdown, tableText } from '../model/markdown';
import type { Block, Inline, Snapshot } from '../model/snapshot';
import { readerStyle } from './reader-style';

interface ReaderActions {
  close: () => void;
  save?: (snapshot: Snapshot) => Promise<void>;
  locate?: (block: Block) => void;
  refresh?: () => void;
  mountWorkNote?: (toggle: HTMLButtonElement, section: HTMLElement, scroll: HTMLElement) => () => void;
}

interface Attachment {
  trigger: HTMLButtonElement;
  color: HTMLButtonElement;
  preview: HTMLDivElement;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, action: () => void, className = '') {
  const control = element('button', className, label);
  control.type = 'button';
  control.addEventListener('click', action);
  return control;
}

function externalLink(label: string, url: string) {
  const link = element('a', '', label);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function appendInline(parent: HTMLElement, parts: Inline[] | undefined, fallback: string, base: string) {
  if (!parts?.length) {
    parent.textContent = fallback;
    return;
  }
  for (const part of parts) {
    const format = part.format;
    const formatted = format === 'strong' || format === 'em' || format === 'code';
    const content = formatted ? element(format, '', part.text) : document.createTextNode(part.text);
    const url = part.href && safeLink(part.href, base);
    if (url) {
      const link = externalLink('', url);
      link.append(content);
      parent.append(link);
    } else {
      parent.append(content);
    }
  }
}

function exportMarkdown(snapshot: Snapshot, root: HTMLElement) {
  const file = new Blob([snapshotMarkdown(snapshot)], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(file);
  const link = element('a');
  link.href = url;
  const title = snapshot.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 100);
  link.download = `${title || 'Workveil'}.md`;
  root.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text: string, shadow: ShadowRoot, root: HTMLElement) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    const selection = element('textarea');
    selection.value = text;
    selection.readOnly = true;
    selection.style.cssText = 'position: fixed; inset: 0 auto auto 0; opacity: 0; pointer-events: none;';
    const previous = shadow.activeElement;
    root.append(selection);
    let copied = false;
    try {
      selection.focus({ preventScroll: true });
      selection.select();
      copied = document.execCommand('copy');
    } finally {
      selection.remove();
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    }
    if (!copied) throw new Error('Clipboard unavailable');
  }
}

function renderTable(block: Block, base: string) {
  const table = element('table');
  if (block.text) table.createCaption().textContent = block.text;
  const body = table.createTBody();
  for (const row of block.rows ?? []) {
    const tr = body.insertRow();
    for (const { text, inline, header, rowspan, colspan } of row) {
      const cell = element(header ? 'th' : 'td');
      appendInline(cell, inline, text, base);
      cell.rowSpan = rowspan;
      cell.colSpan = colspan;
      tr.append(cell);
    }
  }
  const wrap = element('div', 'table-wrap');
  wrap.append(table);
  return wrap;
}

function renderReply(block: Block, base: string) {
  const reply = element('article', 'reply');
  const meta = element('header');
  if (block.author) meta.append(element('strong', '', block.author));
  for (const text of [block.floor, block.time, block.replyTo && `回复 ${block.replyTo}`]) {
    if (!text) continue;
    if (meta.childNodes.length) meta.append(' · ');
    meta.append(text);
  }
  const body = element('p', 'reply-body');
  appendInline(body, block.inline, block.text, base);
  if (meta.childNodes.length) reply.append(meta);
  reply.append(body);
  return reply;
}

export function renderExcerpt(block: Block, base: string): HTMLElement {
  switch (block.kind) {
    case 'subtitle': {
      const line = element('p', 'subtitle');
      const timing = element('span', 'subtitle-time', formatTime(block.startSeconds ?? 0) + ' – ' + formatTime(block.endSeconds ?? 0));
      line.append(timing, document.createTextNode(' ' + block.text));
      return line;
    }
    case 'heading': {
      const level = Math.min(6, Math.max(2, Math.trunc(block.level ?? 2)));
      const heading = element(`h${level}` as 'h2');
      appendInline(heading, block.inline, block.text, base);
      return heading;
    }
    case 'list': {
      const list = element(block.ordered ? 'ol' : 'ul');
      for (const parts of block.items ?? []) {
        const item = element('li');
        appendInline(item, parts, '', base);
        list.append(item);
      }
      return list.childNodes.length ? list : element('p', '', block.text);
    }
    case 'code': {
      const pre = element('pre');
      pre.append(element('code', '', block.text));
      return pre;
    }
    case 'table':
      return renderTable(block, base);
    case 'reply':
      return renderReply(block, base);
    case 'attachment': {
      const url = block.imageUrl && safeImage(block.imageUrl, base);
      if (!url) return element('p', '', block.text || '暂无文字说明');
      const details = element('details', 'excerpt-attachment');
      const toggle = element('summary', '', block.text || '查看图片');
      const image = element('img');
      image.alt = block.text;
      image.referrerPolicy = 'no-referrer';
      image.decoding = 'async';
      const color = button('灰度', () => {
        const grayscale = image.toggleAttribute('data-grayscale');
        color.setAttribute('aria-pressed', String(grayscale));
      });
      color.setAttribute('aria-pressed', 'false');
      details.append(toggle, color, image);
      details.addEventListener('toggle', () => {
        if (details.open && !image.hasAttribute('src')) image.src = url;
      });
      details.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !details.open) return;
        event.preventDefault();
        details.open = false;
        toggle.focus({ preventScroll: true });
      });
      return details;
    }
    case 'quote':
    case 'text': {
      const body = element(block.kind === 'quote' ? 'blockquote' : 'p');
      appendInline(body, block.inline, block.text, base);
      return body;
    }
  }
}

export function mountReader(host: HTMLElement, snapshot: Snapshot, actions: ReaderActions) {
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(readerStyle);
  shadow.adoptedStyleSheets = [sheet];

  const root = element('div', 'reader');
  const toolbar = element('header', 'toolbar');
  const workspace = element('div', 'workspace');
  const sidebar = element('aside', 'sidebar');
  const scroll = element('main', 'scroll');
  scroll.dataset.readerScroll = '';
  scroll.setAttribute('aria-label', '阅读区');
  scroll.tabIndex = 0;
  const content = element('article', 'document');
  content.dataset.readerDocument = snapshot.kind;
  const title = element('h1', '', snapshot.title);
  title.dir = 'auto';
  const source = element('div', 'source');
  const sourceUrl = safeLink(snapshot.url, snapshot.url);
  const captured = new Date(snapshot.capturedAt);
  if (sourceUrl) {
    const sourceLink = externalLink('查看来源', sourceUrl);
    sourceLink.dataset.readerSource = '';
    source.append(sourceLink);
  }
  if (!Number.isNaN(captured.valueOf())) {
    if (source.childNodes.length) source.append(' · ');
    const time = element('time', '', captured.toLocaleString());
    time.dateTime = snapshot.capturedAt;
    source.append('采集于 ', time);
  }
  content.append(title, source);
  const counts = {
    headings: snapshot.blocks.filter(block => block.kind === 'heading').length,
    tables: snapshot.blocks.filter(block => block.kind === 'table').length,
    attachments: snapshot.blocks.filter(block => block.kind === 'attachment').length,
    replies: snapshot.blocks.filter(block => block.kind === 'reply').length,
    subtitles: snapshot.blocks.filter(block => block.kind === 'subtitle').length,
  };
  const countLabels = [
    `内容块 ${snapshot.blocks.length}`,
    counts.headings ? `标题 ${counts.headings}` : '',
    counts.tables ? `表格 ${counts.tables}` : '',
    counts.attachments ? `图片附件 ${counts.attachments}` : '',
    counts.replies ? `讨论回复 ${counts.replies}` : '',
    counts.subtitles ? `字幕片段 ${counts.subtitles}` : '',
  ].filter(Boolean);
  const summary = element('p', 'content-summary', countLabels.join(' · '));
  summary.dataset.readerSummary = '';
  content.append(summary);
  if (snapshot.mediaNotice) content.append(element('p', 'media-notice', snapshot.mediaNotice));
  scroll.append(content);

  const status = element('span', 'status');
  status.setAttribute('role', 'status');
  const download = button('导出 Markdown', () => exportMarkdown(snapshot, root));
  download.dataset.readerExport = '';
  toolbar.append(download);
  if (actions.save) {
    const save = actions.save;
    const saveButton = button('保存快照', async () => {
      saveButton.disabled = true;
      status.textContent = '正在保存…';
      try {
        await save(snapshot);
        saveButton.textContent = '已保存';
        status.textContent = '快照已保存到资料库。';
      } catch {
        saveButton.disabled = false;
        status.textContent = '保存失败，请重试。';
      }
    }, 'primary');
    saveButton.dataset.readerSave = '';
    toolbar.prepend(saveButton);
  }
  const refresh = actions.refresh;
  const update = refresh && button('有新内容 · 更新阅读视图', refresh, 'update');
  if (update) {
    update.dataset.readerRefresh = '';
    update.hidden = true;
    toolbar.append(update);
  }
  const close = button('关闭阅读器', actions.close);
  close.dataset.readerClose = '';
  toolbar.append(status, close);

  const attachments: Attachment[] = [];
  const blocks = new Map<string, HTMLElement>();
  const tocButtons = new Map<string, HTMLButtonElement>();
  const toc = element('nav', 'toc');
  toc.dataset.readerToc = '';
  toc.setAttribute('aria-label', '目录');
  const tocList = element('ol');
  toc.append(element('h2', '', '目录'), tocList);
  let attachmentCount = 0;

  function setAttachment(attachment: Attachment, open: boolean, restoreFocus = false) {
    attachment.preview.hidden = !open;
    attachment.color.hidden = !open;
    attachment.trigger.setAttribute('aria-expanded', String(open));
    if (restoreFocus) attachment.trigger.focus({ preventScroll: true });
  }

  function collapseAttachments() {
    for (const attachment of attachments) {
      if (attachment.preview.hidden) continue;
      const active = shadow.activeElement;
      const focusInside = active === attachment.color || attachment.preview.contains(active);
      setAttachment(attachment, false, focusInside);
    }
  }

  function renderAttachment(block: Block, wrapper: HTMLElement) {
    const index = ++attachmentCount;
    const description = block.text.trim() || '暂无文字说明';
    const label = `图 ${index} · ${description}`;
    const url = block.imageUrl && safeImage(block.imageUrl, snapshot.url);
    if (!url) {
      wrapper.append(element('p', '', label));
      return;
    }

    const preview = element('div', 'attachment-preview');
    preview.id = `reader-attachment-${index}`;
    const figure = element('figure');
    const image = element('img');
    image.alt = block.text.trim();
    image.referrerPolicy = 'no-referrer';
    image.decoding = 'async';
    const message = element('p', 'status', '图片目前无法加载。');
    message.hidden = true;
    message.setAttribute('role', 'status');
    image.addEventListener('error', () => { message.hidden = false; });
    image.addEventListener('load', () => { message.hidden = true; });
    figure.append(image);
    if (block.text.trim()) figure.append(element('figcaption', '', block.text));
    preview.append(figure, message);
    const sourceHref = block.inline?.find(part => part.href)?.href;
    const originalUrl = sourceHref && safeLink(sourceHref, snapshot.url);
    if (originalUrl) preview.append(externalLink('打开图片链接', originalUrl));

    const trigger = button(label, () => {
      const open = preview.hidden;
      if (open && !image.hasAttribute('src')) image.src = url;
      setAttachment(attachment, open);
    });
    trigger.dataset.readerAttachment = '';
    trigger.setAttribute('aria-controls', preview.id);
    const color = button('灰度', () => {
      const grayscale = image.toggleAttribute('data-grayscale');
      color.setAttribute('aria-pressed', String(grayscale));
    });
    color.dataset.readerAttachmentColor = '';
    color.setAttribute('aria-pressed', 'false');

    const attachment = { trigger, color, preview };
    attachments.push(attachment);
    const controls = element('div', 'attachment-controls');
    controls.append(trigger, color);
    wrapper.append(controls, preview);
    setAttachment(attachment, false);
  }

  for (const block of snapshot.blocks) {
    const wrapper = element('section', 'block');
    wrapper.id = `reader-block-${block.id}`;
    wrapper.dataset.blockId = block.id;
    wrapper.dataset.blockKind = block.kind;
    wrapper.tabIndex = -1;
    wrapper.dir = 'auto';
    switch (block.kind) {
      case 'heading': {
        const level = Math.min(6, Math.max(2, Math.trunc(block.level ?? 2)));
        wrapper.append(renderExcerpt(block, snapshot.url));
        const item = element('li');
        const jump = button(block.text, () => jumpToBlock(block.id, true));
        jump.dataset.readerTocBlock = block.id;
        jump.style.setProperty('--indent', String(Math.min(3, level - 2)));
        tocButtons.set(block.id, jump);
        item.append(jump);
        tocList.append(item);
        break;
      }
      case 'table': {
        const copyActions = element('div', 'table-actions');
        for (const format of ['tsv', 'markdown'] as const) {
          const formatLabel = format === 'tsv' ? 'TSV' : 'Markdown';
          const copy = button(`复制 ${formatLabel}`, async () => {
            try {
              await copyText(tableText(block.rows ?? [], format, snapshot.url), shadow, root);
              status.textContent = `已复制 ${formatLabel}。`;
            } catch {
              status.textContent = '无法写入剪贴板。';
            }
          });
          copy.dataset.readerCopy = format;
          copyActions.append(copy);
        }
        wrapper.append(copyActions, renderExcerpt(block, snapshot.url));
        break;
      }
      case 'attachment':
        renderAttachment(block, wrapper);
        break;
      default:
        wrapper.append(renderExcerpt(block, snapshot.url));
    }
    const locate = actions.locate;
    if (locate) {
      const locateButton = button(block.kind === 'subtitle' ? '定位到字幕' : '定位原文', () => locate(block), 'locate');
      locateButton.dataset.readerLocate = '';
      wrapper.append(locateButton);
    }
    blocks.set(block.id, wrapper);
    content.append(wrapper);
  }

  function activeBlock(): Block | undefined {
    const baseline = scroll.getBoundingClientRect().top + 44;
    let current = snapshot.blocks[0];
    for (const block of snapshot.blocks) {
      const wrapper = blocks.get(block.id);
      if (wrapper && wrapper.getBoundingClientRect().top > baseline) break;
      current = block;
    }
    return current;
  }

  function jumpToBlock(id: string, focus = false) {
    const wrapper = blocks.get(id);
    if (!wrapper) return;
    scroll.scrollTop += wrapper.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 16;
    if (focus) wrapper.focus({ preventScroll: true });
  }

  let currentHeading: HTMLButtonElement | undefined;
  scroll.addEventListener('scroll', () => {
    const active = activeBlock();
    let heading: HTMLButtonElement | undefined;
    for (const block of snapshot.blocks) {
      heading = tocButtons.get(block.id) ?? heading;
      if (block === active) break;
    }
    if (currentHeading === heading) return;
    currentHeading?.removeAttribute('aria-current');
    heading?.setAttribute('aria-current', 'location');
    currentHeading = heading;
  }, { passive: true });

  const search = element('form', 'search');
  const searchInput = element('input');
  searchInput.id = 'reader-search';
  searchInput.type = 'search';
  searchInput.dataset.readerSearch = '';
  const searchLabel = element('label', '', '查找正文');
  searchLabel.htmlFor = searchInput.id;
  const resultCount = element('div', 'search-count');
  resultCount.setAttribute('role', 'status');
  const results = element('ol', 'search-results');
  results.dataset.readerSearchResults = '';
  const indexed = snapshot.blocks.map(block => {
    const table = block.rows?.flatMap(row => row.map(cell => cell.text)).join(' ');
    const text = [block.text, block.author, block.floor, block.time, block.replyTo, table].filter(Boolean).join(' ');
    return { block, text, normalized: text.toLocaleLowerCase() };
  });
  let matches: typeof indexed = [];
  let matchIndex = -1;

  function selectResult(index: number, focusBlock = false) {
    const selected = matches[index];
    if (!selected) return;
    if (matchIndex >= 0) {
      blocks.get(matches[matchIndex].block.id)?.removeAttribute('data-found');
      results.children[matchIndex]?.firstElementChild?.removeAttribute('aria-current');
    }
    matchIndex = index;
    blocks.get(selected.block.id)?.setAttribute('data-found', '');
    results.children[index]?.firstElementChild?.setAttribute('aria-current', 'true');
    jumpToBlock(selected.block.id, focusBlock);
    resultCount.textContent = `${index + 1} / ${matches.length} 个区块`;
  }

  searchInput.addEventListener('input', () => {
    if (matchIndex >= 0) blocks.get(matches[matchIndex].block.id)?.removeAttribute('data-found');
    matchIndex = -1;
    const query = searchInput.value.trim().toLocaleLowerCase();
    matches = query ? indexed.filter(record => record.normalized.includes(query)) : [];
    results.replaceChildren();
    const entries = document.createDocumentFragment();
    for (const [index, { block, text, normalized }] of matches.slice(0, 30).entries()) {
      const item = element('li');
      const hit = normalized.indexOf(query);
      const start = Math.max(0, hit - 20);
      const end = Math.min(text.length, hit + query.length + 40);
      const snippet = `${start ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
      const result = button(snippet || block.text, () => selectResult(index, true));
      result.dataset.readerSearchBlock = block.id;
      item.append(result);
      entries.append(item);
    }
    results.append(entries);
    resultCount.textContent = query ? `${matches.length} 个匹配区块` : '';
  });
  search.addEventListener('submit', event => {
    event.preventDefault();
    if (matches.length) selectResult((matchIndex + 1) % matches.length);
  });

  root.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    const target = shadow.activeElement;
    const open = attachments.filter(item => !item.preview.hidden);
    const attachment = open.find(item =>
      target === item.trigger || target === item.color || item.preview.contains(target)) ?? open.at(-1);
    if (!attachment) return;
    event.preventDefault();
    event.stopPropagation();
    setAttachment(attachment, false, true);
  });

  search.append(searchLabel, searchInput, resultCount, results);
  sidebar.append(search);
  if (tocButtons.size) sidebar.append(toc);
  workspace.append(sidebar, scroll);
  root.append(toolbar, workspace);
  shadow.replaceChildren(root);

  let detachWorkNote: (() => void) | undefined;
  if (actions.mountWorkNote) {
    const section = element('section', 'work-note');
    section.id = 'reader-work-note';
    section.hidden = true;
    const toggle = element('button');
    toggle.type = 'button';
    toggle.setAttribute('aria-controls', section.id);
    toolbar.insertBefore(toggle, status);
    content.prepend(section);
    detachWorkNote = actions.mountWorkNote(toggle, section, scroll);
  }

  return {
    activeBlock,
    detachWorkNote,
    jumpToBlock: (id: string) => jumpToBlock(id),
    collapseAttachments,
    showUpdate: () => { if (update) update.hidden = false; },
  };
}
import { formatTime } from '../model/subtitles';

import type { Collection, CollectionLayout, CollectionView, Entry } from '../model/collection';
import { changeCollection, createCollection, listCollections } from '../model/collections';
import { safeLink, snapshotMarkdown } from '../model/markdown';
import { officeFile } from '../model/office';
import type { Block, Snapshot } from '../model/snapshot';
import { getSnapshot } from '../model/storage';
import { renderExcerpt } from './reader';
import { mountSources } from './studio-sources';

function get<T extends HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

const collectionSelect = get<HTMLSelectElement>('studio-collection');
const titleInput = get<HTMLInputElement>('studio-new-title');
const view = get<HTMLSelectElement>('studio-view');
const layout = get<HTMLSelectElement>('studio-layout');
const entries = get('studio-entries');
const index = get('studio-index');
const scroll = get('studio-scroll');
const status = get('studio-status');
const editor = get<HTMLFormElement>('studio-entry-form');
const editorText = get<HTMLTextAreaElement>('studio-entry-text');
const exportButton = get<HTMLButtonElement>('studio-export');
const printButton = get<HTMLButtonElement>('studio-print');
const readingButton = get<HTMLButtonElement>('studio-reading');
const officeFormats = ['docx', 'xlsx'] as const;
const officeButtons = officeFormats.map(format => get<HTMLButtonElement>('studio-export-' + format));
const snapshots = new Map<string, Snapshot>();
const cards = new Map<string, HTMLElement>();
const openDetails = new Set<string>();
const collectionKey = 'workveil:studio:collection';
const readingKey = (id: string) => 'workveil:studio:reading:' + id;

let collection: Collection | undefined;
let editorKind: 'heading' | 'note' = 'note';
let editingId: string | undefined;
let editorReturn: HTMLElement | undefined;
let activeId: string | undefined;
let selectedRequest = 0;
let dragId: string | undefined;
let readingTimer: number | undefined;
let programmaticScroll: number | undefined;

function action(text: string, onClick: (event: MouseEvent) => void) {
  const button = element('button', text);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function protect(run: () => Promise<unknown>) {
  void run().catch(error => {
    status.textContent = error instanceof Error ? error.message : '操作失败，请重试。';
  });
}

function excerpt(entry: Entry) {
  if (entry.kind !== 'clip') return {};
  const snapshot = snapshots.get(entry.snapshotId);
  return { snapshot, block: snapshot?.blocks.find(block => block.id === entry.blockId) };
}

function isHeading(entry: Entry) {
  return entry.kind === 'note' && entry.text.startsWith('# ');
}

function label(entry: Entry) {
  if (entry.kind === 'note') return (isHeading(entry) ? entry.text.slice(2) : entry.text).trim().slice(0, 72);
  const { block, snapshot } = excerpt(entry);
  return block?.text.trim().slice(0, 72) || snapshot?.title || '来源摘录';
}

function sourceLink(snapshot: Snapshot, block: Block) {
  const source = safeLink(snapshot.url, snapshot.url);
  if (!source) return undefined;
  const url = new URL(source);
  if (block.anchor.fragment) url.hash = block.anchor.fragment.replace(/^#/, '');
  else if (block.anchor.quote.trim()) {
    const quote = Array.from(block.anchor.quote.trim()).slice(0, 120).join('');
    url.hash = ':~:text=' + encodeURIComponent(quote).replace(/-/g, '%2D');
  }
  const link = element('a', snapshot.title);
  link.dataset.entrySource = '';
  link.setAttribute('aria-label', `定位原文 · ${snapshot.title}`);
  link.href = url.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function jump(id: string, focus?: boolean) {
  const card = cards.get(id);
  if (!card) return;
  scroll.scrollTop += card.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 20;
  programmaticScroll = scroll.scrollTop;
  if (focus) card.focus({ preventScroll: true });
  rememberReading(id);
}

function storeReading(id: string | undefined) {
  const current = collection;
  if (current && id) localStorage.setItem(readingKey(current.id), id);
}

function rememberReading(id: string) {
  if (activeId === id || !collection?.entries.some(entry => entry.id === id)) return;
  cards.get(activeId ?? '')?.removeAttribute('data-active');
  activeId = id;
  cards.get(id)?.setAttribute('data-active', '');
  storeReading(id);
  const collectionId = collection.id;
  window.clearTimeout(readingTimer);
  readingTimer = window.setTimeout(() => {
    protect(() => changeCollection(collectionId, draft => {
      if (draft.entries.some(entry => entry.id === id)) draft.readingId = id;
    }));
  }, 160);
}

function readingFromScroll() {
  const previous = programmaticScroll;
  programmaticScroll = undefined;
  if (previous === scroll.scrollTop) return;
  if (!cards.size) return;
  const baseline = scroll.getBoundingClientRect().top + 48;
  const all = [...cards.entries()];
  if (activeId && all.some(([id, card]) => {
    const { top, bottom } = card.getBoundingClientRect();
    return id === activeId && top <= baseline && bottom >= baseline;
  })) return;
  const inView = all.find(([, card]) => card.getBoundingClientRect().bottom > baseline);
  if (inView) rememberReading(inView[0]);
}

async function commit(change: (draft: Collection) => void, anchor?: string, focusAction?: string) {
  const current = collection;
  if (!current) throw new Error('请选择资料集。');
  const updated = await changeCollection(current.id, draft => {
    change(draft);
    if (anchor && draft.entries.some(entry => entry.id === anchor)) draft.readingId = anchor;
  });
  if (collection?.id !== updated.id) return;
  const previousAnchor = anchor ?? activeId;
  collection = updated;
  render();
  const restore = updated.entries.some(entry => entry.id === previousAnchor) ? previousAnchor : updated.readingId;
  if (restore) {
    jump(restore);
    if (focusAction) {
      const card = cards.get(restore);
      const control = card?.querySelector<HTMLButtonElement>(`[data-entry-action="${focusAction}"]`);
      if (control && !control.disabled) control.focus({ preventScroll: true });
      else card?.focus({ preventScroll: true });
    }
  }
}

function insertRelative(draft: Collection, id: string, target: string, after: boolean) {
  if (id === target) return;
  const from = draft.entries.findIndex(entry => entry.id === id);
  if (from < 0 || !draft.entries.some(entry => entry.id === target)) return;
  const [moving] = draft.entries.splice(from, 1);
  const to = draft.entries.findIndex(entry => entry.id === target);
  draft.entries.splice(to + Number(after), 0, moving);
}

function move(id: string, offset: -1 | 1) {
  protect(() => commit(draft => {
    const from = draft.entries.findIndex(entry => entry.id === id);
    const target = draft.entries[from + offset];
    if (from >= 0 && target) insertRelative(draft, id, target.id, offset > 0);
  }, id, offset > 0 ? 'down' : 'up'));
}

function openEditor(kind: 'heading' | 'note', trigger: HTMLElement, entry?: Entry) {
  editorKind = kind;
  editingId = entry?.id;
  editorReturn = trigger;
  get('studio-entry-label').textContent = kind === 'heading' ? '个人标题' : '批注';
  editorText.value = entry?.kind === 'note' ? (kind === 'heading' ? entry.text.slice(2) : entry.text) : '';
  editor.hidden = false;
  editorText.focus();
}

function closeEditor(restoreFocus = false) {
  editor.hidden = true;
  editor.reset();
  if (restoreFocus) editorReturn?.focus({ preventScroll: true });
  editorReturn = undefined;
  editingId = undefined;
}

function renderEntry(entry: Entry, position: number, current: Collection) {
  const card = element('section');
  card.className = 'entry';
  card.id = 'studio-entry-' + entry.id;
  card.tabIndex = -1;
  card.dataset.entryId = entry.id;
  card.dataset.entryKind = entry.kind;

  const { block, snapshot } = excerpt(entry);
  const toolbar = element('div');
  toolbar.className = 'card-actions';
  const grip = element('span', '⠿');
  grip.className = 'drag-grip';
  grip.title = '拖动排序';
  grip.draggable = true;
  grip.setAttribute('aria-hidden', 'true');
  toolbar.append(grip);

  const up = action('上移', () => move(entry.id, -1));
  up.dataset.entryAction = 'up';
  up.disabled = position === 0;
  const down = action('下移', () => move(entry.id, 1));
  down.dataset.entryAction = 'down';
  down.disabled = position === current.entries.length - 1;
  toolbar.append(up, down);
  if (entry.kind === 'note') {
    const edit = action('编辑', event => openEditor(isHeading(entry) ? 'heading' : 'note', event.currentTarget as HTMLElement, entry));
    edit.dataset.entryAction = 'edit';
    toolbar.append(edit);
  }
  const remove = action('移除', () => {
    const next = current.entries[position + 1] ?? current.entries[position - 1];
    protect(() => commit(draft => {
      draft.entries = draft.entries.filter(item => item.id !== entry.id);
      if (draft.readingId === entry.id) delete draft.readingId;
    }, next?.id, 'remove'));
  });
  remove.dataset.entryAction = 'remove';
  toolbar.append(remove);
  card.append(toolbar);

  if (entry.kind === 'note') {
    card.dataset.entryBlock = isHeading(entry) ? 'heading' : 'note';
    const text = element(isHeading(entry) ? 'h3' : 'p', isHeading(entry) ? entry.text.slice(2) : entry.text);
    text.className = 'personal';
    card.append(text);
  } else if (block && snapshot) {
    card.dataset.entryBlock = block.kind;
    const content = renderExcerpt(block, snapshot.url);
    if (current.view === 'workbook' && block.kind !== 'table') {
      const details = element('details');
      details.className = 'workbook-details';
      details.open = openDetails.has(entry.id);
      details.addEventListener('toggle', () => {
        if (details.open) openDetails.add(entry.id);
        else openDetails.delete(entry.id);
      });
      details.append(element('summary', label(entry)), content);
      card.append(details);
    } else {
      if (current.view === 'workbook' && block.kind === 'table' && !block.text) {
        const sheet = element('h3', '来源表格');
        sheet.className = 'sheet-name';
        card.append(sheet);
      }
      card.append(content);
    }
    const origin = sourceLink(snapshot, block);
    if (origin) {
      const footer = element('footer');
      footer.append(origin);
      card.append(footer);
    }
  } else {
    card.append(element('p', '此摘录的来源已不可用。'));
  }

  grip.addEventListener('dragstart', event => {
    if (!event.dataTransfer) return;
    dragId = entry.id;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', entry.id);
  });
  grip.addEventListener('dragend', () => { dragId = undefined; });
  card.addEventListener('dragover', event => {
    if (dragId && dragId !== entry.id) event.preventDefault();
  });
  card.addEventListener('drop', event => {
    if (!dragId || dragId === entry.id) return;
    event.preventDefault();
    const dragged = dragId;
    dragId = undefined;
    const bounds = card.getBoundingClientRect();
    const after = event.clientY > bounds.top + bounds.height / 2;
    protect(() => commit(draft => insertRelative(draft, dragged, entry.id, after), dragged));
  });
  card.addEventListener('keydown', event => {
    if (document.body.dataset.studioMode === 'reading') return;
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    move(entry.id, event.key === 'ArrowUp' ? -1 : 1);
  });
  cards.set(entry.id, card);
  return card;
}

function render() {
  if (!collection) return;
  const current = collection;
  cards.clear();
  view.value = current.view;
  layout.value = current.layout;
  get('studio-title').textContent = current.title;
  document.title = current.title + ' · Workveil';
  entries.dataset.view = current.view;
  entries.dataset.layout = current.layout;
  entries.replaceChildren();
  index.replaceChildren();
  index.hidden = current.view !== 'knowledge' || !current.entries.length;
  exportButton.disabled = printButton.disabled = !current.entries.length;
  officeButtons.forEach(button => { button.disabled = !current.entries.length; });

  if (!current.entries.length) {
    activeId = undefined;
    const empty = element('p', '从左侧选取来源区块，或先添加标题和批注。');
    empty.className = 'empty';
    entries.append(empty);
    return;
  }
  const toc = element('ol');
  let group: HTMLElement = entries;
  let sourceId: string | undefined;
  let personalChapter = false;
  current.entries.forEach((entry, position) => {
    if (current.layout === 'chapters') {
      const incoming = entry.kind === 'clip' ? entry.snapshotId : sourceId;
      if (isHeading(entry)) personalChapter = true;
      if (position === 0 || isHeading(entry) || (!personalChapter && incoming !== sourceId)) {
        group = element('section');
        group.className = 'chapter';
        if (incoming && !personalChapter) {
          const heading = element('h3', snapshots.get(incoming)?.title || '来源摘录');
          heading.className = 'chapter-title';
          group.append(heading);
        }
        entries.append(group);
      }
      sourceId = incoming;
    }
    group.append(renderEntry(entry, position, current));
    if (!index.hidden) {
      const item = element('li');
      item.append(action(label(entry), () => jump(entry.id, true)));
      toc.append(item);
    }
  });
  if (!index.hidden) index.append(element('h3', '目录'), toc);
  if (activeId) cards.get(activeId)?.setAttribute('data-active', '');
}

function escapeMarkdown(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\`*_{}\[\]()#+.!|~]/g, '\\$&');
}

function download(collection: Collection) {
  const sections = ['# ' + escapeMarkdown(collection.title)];
  let group: { snapshot: Snapshot; blocks: Block[] } | undefined;
  function flush() {
    if (!group) return;
    sections.push(snapshotMarkdown({ ...group.snapshot, blocks: group.blocks }).trim().replace(/^# /, '## '));
    group = undefined;
  }
  for (const entry of collection.entries) {
    if (entry.kind === 'note') {
      flush();
      sections.push(isHeading(entry) ? '## ' + escapeMarkdown(entry.text.slice(2)) : escapeMarkdown(entry.text));
      continue;
    }
    const { snapshot, block } = excerpt(entry);
    if (!snapshot || !block) {
      flush();
      sections.push('此摘录的来源已不可用。');
      continue;
    }
    if (group?.snapshot.id !== snapshot.id) {
      flush();
      group = { snapshot, blocks: [] };
    }
    group.blocks.push(block);
  }
  flush();
  downloadFile(collection.title, 'md', new Blob([sections.join('\n\n') + '\n'], { type: 'text/markdown;charset=utf-8' }));
}

function downloadFile(title: string, extension: string, file: Blob) {
  const url = URL.createObjectURL(file);
  const link = element('a');
  link.href = url;
  const filename = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim();
  link.download = (filename || 'Workveil') + '.' + extension;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function selectCollection(next: Collection) {
  const request = ++selectedRequest;
  collectionSelect.value = next.id;
  const required = new Set(next.entries.flatMap(entry => entry.kind === 'clip' ? [entry.snapshotId] : []));
  await Promise.all([...required].filter(id => !snapshots.has(id)).map(async id => {
    const snapshot = await getSnapshot(id);
    if (snapshot) snapshots.set(id, snapshot);
  }));
  if (selectedRequest !== request) return;
  closeEditor();
  collection = next;
  localStorage.setItem(collectionKey, next.id);
  const stored = localStorage.getItem(readingKey(next.id));
  activeId = undefined;
  render();
  scroll.scrollTop = 0;
  const anchor = stored && cards.has(stored) ? stored : next.readingId;
  if (anchor && cards.has(anchor)) jump(anchor);
}

async function updateCollections(selectId?: string) {
  const collections = await listCollections();
  if (!collections.length) collections.push(await createCollection('我的资料集'));
  collectionSelect.replaceChildren(...collections.map(item => {
    const option = element('option', item.title);
    option.value = item.id;
    return option;
  }));
  const target = collections.find(item => item.id === (selectId ?? localStorage.getItem(collectionKey))) ?? collections[0];
  await selectCollection(target);
}

mountSources(get('studio-sources'), async (snapshot, ids) => {
  const allowed = new Set(snapshot.blocks.map(block => block.id));
  const requested = [...new Set(ids)].filter(id => allowed.has(id));
  if (!requested.length) return;
  snapshots.set(snapshot.id, snapshot);
  const additions: Entry[] = requested.map(blockId => ({ id: crypto.randomUUID(), kind: 'clip', snapshotId: snapshot.id, blockId }));
  await commit(draft => { draft.entries.push(...additions); }, additions[0].id);
  status.textContent = `已添加 ${additions.length} 个区块。`;
});

collectionSelect.addEventListener('change', () => protect(() => updateCollections(collectionSelect.value)));
get<HTMLFormElement>('studio-create-form').addEventListener('submit', event => {
  event.preventDefault();
  const value = titleInput.value.trim();
  if (!value) return;
  protect(async () => {
    const create = get<HTMLButtonElement>('studio-create');
    create.disabled = true;
    try {
      const newCollection = await createCollection(value);
      titleInput.value = '';
      await updateCollections(newCollection.id);
    } finally {
      create.disabled = false;
    }
  });
});
view.addEventListener('change', () => {
  const next = view.value as CollectionView;
  protect(() => commit(draft => { draft.view = next; }));
});
layout.addEventListener('change', () => {
  const next = layout.value as CollectionLayout;
  protect(() => commit(draft => { draft.layout = next; }));
});
for (const kind of ['heading', 'note'] as const) {
  const control = get<HTMLButtonElement>('studio-add-' + kind);
  control.addEventListener('click', () => openEditor(kind, control));
}
get('studio-entry-cancel').addEventListener('click', () => closeEditor(true));
editor.addEventListener('submit', event => {
  event.preventDefault();
  const value = editorText.value.trim();
  if (!value) return;
  const text = editorKind === 'heading' ? '# ' + value.replace(/\s*\n\s*/g, ' ') : value;
  const id = editingId ?? crypto.randomUUID();
  const wasEditing = Boolean(editingId);
  protect(async () => {
    const save = get<HTMLButtonElement>('studio-entry-save');
    save.disabled = true;
    try {
      await commit(draft => {
        const previous = draft.entries.find(entry => entry.id === id);
        if (previous?.kind === 'note') previous.text = text;
        else if (!wasEditing) draft.entries.push({ id, kind: 'note', text });
      }, id, 'edit');
      closeEditor();
    } finally {
      save.disabled = false;
    }
  });
});
editor.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeEditor(true);
});

scroll.addEventListener('scroll', readingFromScroll, { passive: true });
readingButton.addEventListener('click', () => {
  readingFromScroll();
  const card = cards.get(activeId ?? '');
  const previous = card && card.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
  const reading = document.body.dataset.studioMode !== 'reading';
  document.body.dataset.studioMode = reading ? 'reading' : 'editing';
  readingButton.setAttribute('aria-pressed', String(reading));
  readingButton.textContent = reading ? '返回编辑' : '阅读模式';
  if (card && previous !== undefined) {
    scroll.scrollTop += card.getBoundingClientRect().top - scroll.getBoundingClientRect().top - previous;
    programmaticScroll = scroll.scrollTop;
  }
});
entries.addEventListener('focusin', event => {
  const card = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-entry-id]') : undefined;
  if (card?.dataset.entryId) rememberReading(card.dataset.entryId);
});
exportButton.addEventListener('click', () => { if (collection) download(collection); });
officeButtons.forEach((button, index) => button.addEventListener('click', () => {
  if (!collection) return;
  const format = officeFormats[index];
  try {
    const bytes = officeFile(format, collection, snapshots);
    const type = format === 'docx' ? 'wordprocessingml.document' : 'spreadsheetml.sheet';
    downloadFile(collection.title, format, new Blob([Uint8Array.from(bytes).buffer], {
      type: 'application/vnd.openxmlformats-officedocument.' + type,
    }));
    const menu = button.closest('details');
    if (menu) {
      menu.open = false;
      menu.querySelector('summary')?.focus();
    }
  } catch {
    status.textContent = '无法导出文件，请重试。';
  }
}));
printButton.addEventListener('click', () => window.print());
let closedForPrint: HTMLDetailsElement[] = [];
window.addEventListener('beforeprint', () => {
  closedForPrint = [...entries.querySelectorAll<HTMLDetailsElement>('details.workbook-details:not([open])')];
  for (const detail of closedForPrint) detail.open = true;
});
window.addEventListener('afterprint', () => {
  for (const detail of closedForPrint) detail.open = false;
  closedForPrint = [];
});
protect(() => updateCollections());

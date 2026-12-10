import { isAction, type Action, type ActionResponse, type Mode, type PageMode, type WorkMode } from '../model/protocol';
import { createCover } from './cover';
import { mountWorkspace } from './workspace';
import { createLightMode } from './light';
import { extractSnapshot } from '../model/extract';
import type { Block, Snapshot } from '../model/snapshot';
import { showReader, sourceElement } from './deep';
import { pickRegion } from './picker';
import { createRules } from './rules';
import { seekSubtitle } from '../model/subtitles';
import { authorizeWorkNote } from '../model/work-note';
import { createWorkNote } from './work-note';
import { atQuotePage, type QuoteVisit } from '../model/quote-visit';

const attribute = 'data-workveil-mode';

// Keep the text at the top of the viewport in place when an image above it collapses.
function readingAnchor(): Element | undefined {
  const x = Math.floor(innerWidth / 2);
  for (const y of [1, 40, Math.floor(innerHeight / 3)]) {
    for (const hit of document.elementsFromPoint(x, y)) {
      if (hit.closest('[data-workveil-workspace]') || hit === document.documentElement || hit === document.body || hit instanceof HTMLImageElement) continue;
      const position = getComputedStyle(hit).position;
      if (position !== 'fixed' && position !== 'sticky') return hit;
    }
  }
}

function createController() {
  const root = document.documentElement;
  const initialAttribute = root.getAttribute(attribute);
  let mode: Mode = 'original';
  let lastWorkMode: WorkMode = 'compact';
  let lastPageMode: PageMode = 'compact';
  let returnMode: 'original' | PageMode = 'original';
  let reader: ReturnType<typeof showReader> | undefined;
  let readingSnapshot: Snapshot | undefined;
  let workNote = createWorkNote();
  let cancelPicker: (() => void) | undefined;
  let interaction = 0;
  let latestNotice: string | undefined;
  const light = createLightMode();
  let workspace: ReturnType<typeof mountWorkspace> | undefined;
  const rules = createRules();
  function collapse() {
    light.collapseAttachments();
    workspace?.collapse();
    reader?.collapseAttachments();
  }
  const cover = createCover(collapse);

  function sourceMode(next: 'original' | PageMode, block?: Block) {
    reader?.dismiss();
    reader = undefined;
    readingSnapshot = undefined;
    const atStart = window.scrollY <= 1;
    const anchor = atStart ? undefined : readingAnchor();
    const before = anchor?.getBoundingClientRect().top;
    if (next !== 'compact') { workspace?.close(); workspace = undefined; }
    if (next !== 'original') {
      lastWorkMode = lastPageMode = next;
      root.setAttribute(attribute, next);
      rules.apply();
      light.enter();
      if (next === 'compact') {
        workspace ??= mountWorkspace(() => { if (!cover.active) sourceMode('original'); }, light.refreshVisible);
        light.refreshGroups();
      }
    } else {
      light.exit();
      rules.clear();
      if (initialAttribute === null) root.removeAttribute(attribute);
      else root.setAttribute(attribute, initialAttribute);
    }
    mode = next;
    const source = block && sourceElement(block);
    if (source) source.scrollIntoView({ block: 'start', behavior: 'instant' });
    else if (atStart) window.scrollTo({ top: 0, behavior: 'instant' });
    else if (anchor?.getClientRects().length && before !== undefined) {
      const shift = anchor.getBoundingClientRect().top - before;
      if (shift) window.scrollBy({ top: shift, behavior: 'instant' });
    }
  }

  function deep(region?: Element | Range): string | undefined {
    const oldPosition = reader?.activeBlock();
    const readingNote = workNote.atFront;
    const visibleSection = readingAnchor()?.closest('[id]')?.id;
    rules.apply();
    const snapshot = extractSnapshot(region);
    if (!snapshot) {
      sourceMode(lastPageMode);
      return '当前页没有可整理的正文。已收起图片，可点「选择正文区域」手动指定范围。';
    }
    if (mode !== 'deep') returnMode = mode;
    workspace?.close();
    workspace = undefined;
    light.exit();
    reader?.dismiss();
    root.setAttribute(attribute, 'deep');
    mode = lastWorkMode = 'deep';
    readingSnapshot = snapshot;
    reader = showReader(snapshot, (block, locate) => {
      sourceMode(returnMode, block);
      if (locate && block?.kind === 'subtitle') seekSubtitle(block);
    }, () => {
      if (region instanceof Element && !region.isConnected) deep();
      else deep(region);
    }, workNote);
    const position = oldPosition
      ? snapshot.blocks.find(block => block.anchor.quote === oldPosition.anchor.quote)
      : snapshot.blocks.find(block => visibleSection && block.anchor.fragment === visibleSection);
    if (position && !readingNote) reader.jumpToBlock(position.id);
  }

  async function handle(action: Action): Promise<ActionResponse> {
    let notice: string | undefined;
    if (!['status', 'collapse', 'unmute', 'capture'].includes(action)) {
      interaction++;
      cancelPicker?.();
      cancelPicker = undefined;
    }
    if (action === 'capture') {
      if (cover.active) return { ok: false, error: '请先结束临时遮挡，再选取资料。' };
      const selection = window.getSelection();
      const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0).cloneRange() : undefined;
      const snapshot = !range && readingSnapshot ? readingSnapshot : extractSnapshot(range);
      return snapshot ? { ok: true, mode, covered: false, snapshot }
        : { ok: false, error: '未找到可采集的内容，可选择一段原文后再试。' };
    }
    if (['toggle', 'light', 'compact', 'deep', 'select', 'auto-light', 'auto-compact', 'auto-deep'].includes(action)) await rules.ready();
    if (action === 'cover') {
      if (cover.active) cover.close();
      else cover.open();
    } else if (action === 'collapse') {
      collapse();
    } else if ((action === 'light' || action === 'compact') && !cover.active) {
      if (mode !== action) sourceMode(action, reader?.activeBlock());
    } else if (action === 'auto-light' || action === 'auto-compact' || action === 'auto-deep') {
      if (mode === 'original' && !cover.active) {
        if (action === 'auto-deep') notice = deep();
        else sourceMode(action === 'auto-light' ? 'light' : 'compact');
      }
    } else if (action === 'undo-rule' && !cover.active) {
      const undone = await rules.undo();
      if (undone && mode === 'deep') deep();
      notice = undone ? '已撤销最近一条适用规则。' : '当前页面没有可撤销的规则。';
    } else if ((action.startsWith('hide-') || action.startsWith('keep-')) && !cover.active) {
      const previous = mode;
      sourceMode('original', reader?.activeBlock());
      const restore = () => {
        if (previous === 'deep') deep();
        else sourceMode(previous);
      };
      const kind = action.startsWith('hide-') ? 'hide' : 'keep';
      const scope = action.endsWith('-site') ? 'site' : 'page';
      const picking = interaction;
      cancelPicker = pickRegion(kind === 'hide' ? '点击需要隐藏的区块' : '点击需要保留的区块', element => {
        void rules.record(element, kind, scope).then(() => {
          if (picking !== interaction) return;
          latestNotice = '规则已保存。';
          if (previous === 'deep') deep();
          else sourceMode(lastPageMode);
        }, error => {
          if (picking !== interaction) return;
          latestNotice = error instanceof Error ? error.message : '保存规则失败。';
          restore();
        });
      }, restore);
      notice = '请在原网页点击要应用规则的区块。';
    } else if (action === 'deep' && !cover.active) {
      if (mode === 'deep') {
        sourceMode(lastPageMode, reader?.activeBlock());
      } else notice = deep();
    } else if (action === 'toggle' && !cover.active) {
      if (mode === 'original' && lastWorkMode === 'deep') notice = deep();
      else sourceMode(mode === 'original' ? lastPageMode : 'original', reader?.activeBlock());
    } else if (action === 'select' && !cover.active) {
      if (mode === 'deep') sourceMode(lastPageMode, reader?.activeBlock());
      const selection = window.getSelection();
      if (selection?.rangeCount && !selection.isCollapsed) notice = deep(selection.getRangeAt(0).cloneRange());
      else cancelPicker = pickRegion('点击要阅读的正文区域', region => { deep(region); });
    }
    notice ??= latestNotice;
    latestNotice = undefined;
    return { ok: true, mode, covered: cover.active, notice };
  }

  const route = () => location.pathname + location.search + (/^#(?:!|\/)/.test(location.hash) ? location.hash : '');
  let pageAddress = route();
  function onNavigation() {
    const address = route();
    if (address === pageAddress) return;
    interaction++;
    pageAddress = address;
    workspace?.refresh();
    cancelPicker?.();
    if (reader) sourceMode(lastPageMode);
    workNote = createWorkNote();
  }
  (window as Window & { navigation?: EventTarget }).navigation?.addEventListener('currententrychange', onNavigation);
  window.addEventListener('popstate', onNavigation);
  window.addEventListener('hashchange', onNavigation);
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id === chrome.runtime.id && message?.type === authorizeWorkNote) {
      reply({ ok: mode === 'deep' && workNote.authorizes(message.token) });
      return;
    }
    if (sender.id === chrome.runtime.id && message?.type === 'workveil:page' && isAction(message.action)) {
      const visit: QuoteVisit | undefined = message.quoteVisit;
      if (visit && !atQuotePage(location.href, visit)) { reply({ ok:false }); return; }
      void handle(message.action).then(result => {
        if (visit && atQuotePage(location.href, visit)) workspace?.receiveQuote(visit);
        reply(result);
      }, () => reply({ ok: false, error: '当前操作未完成，可重新选择正文或切换回原版。' }));
      return true;
    }
  });
  return { handle };
}

// Content scripts share an isolated world per extension and document. Re-injection
// (including after a worker restart) must never subscribe a second listener.
const world = globalThis as typeof globalThis & { __workveilPage?: ReturnType<typeof createController> };
world.__workveilPage ??= createController();

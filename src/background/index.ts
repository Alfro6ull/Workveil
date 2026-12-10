import { isAction, type Action, type ActionResponse } from '../model/protocol';
import { saveSnapshot } from '../model/storage';
import { siteMode, siteRequest } from './sites';
import { authorizeWorkNote, workNoteFrame } from '../model/work-note';
import { listenForQuoteVisits } from './quote-visits';
import type { QuoteVisit } from '../model/quote-visit';

const unavailable: ActionResponse = {
  ok: false,
  unavailable: true,
  error: '此页无法启用工作模式。请在普通网页中打开 Workveil。',
};

async function messagePage(tabId: number, action: Action, documentId?: string, quoteVisit?: QuoteVisit): Promise<ActionResponse> {
  const message = { type: 'workveil:page', action, ...(quoteVisit && { quoteVisit }) };
  try {
    return await chrome.tabs.sendMessage(tabId, message, documentId ? { documentId } : { frameId: 0 });
  } catch (error) {
    // Only bootstrap on a missing listener. Replaying an action after its reply
    // was interrupted could undo a toggle the document already received.
    if (!(error instanceof Error && error.message.includes('Receiving end does not exist'))) throw error;
  }

  // Pin both injections and the first command to one document across navigations.
  const [frame] = await chrome.scripting.executeScript({
    target: documentId ? { tabId, documentIds: [documentId] } : { tabId }, injectImmediately:!!quoteVisit, func: () => document.readyState,
  });
  if (!frame?.documentId) return unavailable;
  const target = { tabId, documentIds: [frame.documentId] };
  await chrome.scripting.insertCSS({ target, files: ['work-mode.css'], origin: 'USER' });
  await chrome.scripting.executeScript({ target, files: ['content.js'], injectImmediately:!!quoteVisit });
  return await chrome.tabs.sendMessage(tabId, message, { documentId: frame.documentId });
}

listenForQuoteVisits((tab, documentId, visit) => messagePage(tab, 'compact', documentId, visit));

function ownsMute(tab: chrome.tabs.Tab) {
  return tab.mutedInfo?.muted === true && tab.mutedInfo.extensionId === chrome.runtime.id;
}

async function pageAction(tabId: number, action: Action): Promise<ActionResponse> {
  let tab = await chrome.tabs.get(tabId);
  if (!tab.active) return { ok: false, error: '当前标签页已更换，请重新打开 Workveil。' };
  if (tab.url && !/^https?:\/\//i.test(tab.url)) return unavailable;
  const state = await messagePage(tabId, action);
  if (!state.ok) return state;
  if (action === 'capture' && state.snapshot) {
    await saveSnapshot(state.snapshot);
    await chrome.tabs.create({ url: chrome.runtime.getURL('studio.html') + '?source=' + encodeURIComponent(state.snapshot.id) });
    return { ok: true, mode: state.mode, covered: state.covered, notice: '已采集，可在工作台选择要加入的区块。' };
  } else if (action === 'cover' && state.covered && !tab.mutedInfo?.muted) {
    tab = await chrome.tabs.update(tabId, { muted: true }) ?? await chrome.tabs.get(tabId);
  } else if (action === 'unmute' && !state.covered && ownsMute(tab)) {
    tab = await chrome.tabs.update(tabId, { muted: false }) ?? await chrome.tabs.get(tabId);
  }
  return { ...state, mutedByWorkveil: ownsMute(tab) };
}

const pending = new Map<number, Promise<ActionResponse>>();
function dispatch(tabId: number, action: Action): Promise<ActionResponse> {
  const previous = pending.get(tabId);
  const result = Promise.resolve(previous).then(() => pageAction(tabId, action)).catch((error: unknown) => {
    if (error instanceof Error && /cannot access|missing host permission|extensions gallery/i.test(error.message)) {
      return unavailable;
    }
    return { ok: false as const, error: '页面正在更换或已关闭，请重新打开 Workveil。' };
  });
  pending.set(tabId, result);
  void result.then(() => { if (pending.get(tabId) === result) pending.delete(tabId); });
  return result;
}

chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (request?.type === authorizeWorkNote && sender.id === chrome.runtime.id &&
      sender.url === chrome.runtime.getURL(workNoteFrame) && sender.tab?.id !== undefined &&
      (sender.frameId ?? 0) > 0 && typeof request.token === 'string' && request.token.length === 32) {
    void chrome.tabs.sendMessage(sender.tab.id, { type: authorizeWorkNote, token: request.token }, { frameId: 0 })
      .then(reply, () => reply({ ok: false }));
    return true;
  }
  if (sender.id === chrome.runtime.id && sender.url?.split('?')[0].split('#')[0] === chrome.runtime.getURL('studio.html') &&
      request?.type === 'workveil:studio-capture' && Number.isInteger(request.tabId)) {
    void chrome.tabs.get(request.tabId).then(async tab => {
      if (!tab.url || !/^https?:\/\//i.test(tab.url)) return unavailable;
      const state = await messagePage(request.tabId, 'capture');
      if (state.ok && state.snapshot) {
        await saveSnapshot(state.snapshot);
        return { ok: true, snapshot: state.snapshot };
      }
      return state;
    }).then(reply, () => reply({ ok: false, error: '此页已关闭或访问权已失效，可从源页工具栏重新采集。' }));
    return true;
  }
  if (sender.id === chrome.runtime.id && request?.type === 'workveil:auto' && sender.frameId === 0 &&
      sender.tab?.id !== undefined && sender.documentId && sender.url && /^https?:\/\//i.test(sender.url)) {
    const tabId = sender.tab.id;
    const documentId = sender.documentId;
    void siteMode(new URL(sender.url)).then(async mode => {
      if (mode !== 'off') await messagePage(tabId, `auto-${mode}`, documentId);
      reply({ ok: true });
    }).catch(() => reply({ ok: false }));
    return true;
  }
  if (sender.id === chrome.runtime.id && request?.type === 'workveil:save' && sender.tab && sender.frameId === 0) {
    const snapshot = request.snapshot;
    if (!sender.url || !snapshot || snapshot.version !== 1 || typeof snapshot.id !== 'string' ||
        !Array.isArray(snapshot.blocks) || typeof snapshot.url !== 'string') {
      reply({ ok: false, error: '快照格式无效。' });
      return;
    }
    try {
      if (!/^https?:$/i.test(new URL(snapshot.url).protocol) || new URL(snapshot.url).origin !== new URL(sender.url).origin) {
        reply({ ok: false, error: '快照来源与当前页面不符。' });
        return;
      }
    } catch {
      reply({ ok: false, error: '快照来源无效。' });
      return;
    }
    void saveSnapshot(snapshot).then(() => reply({ ok: true }), () => reply({ ok: false, error: '保存失败，请检查本地存储空间后重试。' }));
    return true;
  }
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('popup.html')) return;
  if (request?.type === 'workveil:site' && Number.isInteger(request.tabId)) {
    void siteRequest(request.tabId, request.mode).then(reply, () => reply({ ok: false, error: '无法更新站点设置，请重新打开扩展后重试。' }));
    return true;
  }
  if (request?.type !== 'workveil:action' || !isAction(request.action) || !Number.isInteger(request.tabId)) return;
  void dispatch(request.tabId, request.action).then(reply);
  return true;
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'toggle-work-mode' && command !== 'toggle-cover') return;
  const current = tab ?? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (current?.id === undefined) return;
  const tabId = current.id;
  const result = await dispatch(tabId, command === 'toggle-cover' ? 'cover' : 'toggle');
  // Keyboard users can see why the action failed even while the popup is closed.
  await Promise.allSettled([
    chrome.action.setBadgeText({ tabId, text: result.ok ? '' : '!' }),
    chrome.action.setTitle({ tabId, title: result.ok ? 'Workveil · 网页工作模式' : result.error }),
  ]);
});

import type { Block, Snapshot } from '../model/snapshot';
import { mountReader } from '../ui/reader';
import type { createWorkNote } from './work-note';

const own = '[data-workveil-reader],[data-workveil-cover],[data-workveil-picker]';

export function sourceElement(block: Block) {
  const fragment = block.anchor.fragment ? document.getElementById(block.anchor.fragment) : null;
  const scope = fragment ?? document.body;
  if (block.anchor.quote) {
    const text = block.anchor.quote.slice(0, 60);
    const candidates = scope.querySelectorAll('p,h1,h2,h3,h4,h5,h6,td,blockquote,pre,li,article');
    for (const element of candidates) {
      if (!element.closest(own) && element.textContent?.replace(/\s+/g, ' ').trim().startsWith(text)) return element;
    }
  }
  return fragment;
}

export function showReader(snapshot: Snapshot, close: (block?: Block, locate?: boolean) => void,
  refresh: () => void, workNote: ReturnType<typeof createWorkNote>) {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('data-workveil-reader', '');
  dialog.setAttribute('aria-label', snapshot.title);
  const host = document.createElement('div');
  host.style.height = '100%';
  dialog.append(host);
  document.documentElement.append(dialog);
  dialog.showModal();
  const reader = mountReader(host, snapshot, {
    close: () => close(reader.activeBlock()),
    locate: block => close(block, true),
    refresh,
    mountWorkNote: workNote.mount,
    save: async (data) => {
      const response = await chrome.runtime.sendMessage({ type: 'workveil:save', snapshot: data });
      if (!response?.ok) throw new Error(response?.error || '保存失败，请重试。');
    },
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    close(reader.activeBlock());
  });
  const observer = new MutationObserver(records => {
    const changed = records.some(record => {
      const parent = record.target.nodeType === Node.ELEMENT_NODE ? record.target as Element : record.target.parentElement;
      if (parent?.closest(own)) return false;
      if (record.type === 'characterData') return true;
      return [...record.addedNodes, ...record.removedNodes].some(node =>
        !(node instanceof Element && node.matches(own)));
    });
    if (changed) reader.showUpdate();
  });
  observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true });
  return {
    ...reader,
    dismiss() {
      observer.disconnect();
      reader.detachWorkNote?.();
      dialog.close();
      dialog.remove();
    },
  };
}

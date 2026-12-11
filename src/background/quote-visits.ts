import { atQuotePage, isQuoteWelcomePage, postFragment, quoteMessage, quoteTrailLimit, returningTo, type QuoteVisit } from '../model/quote-visit';

type Deliver = (tabId: number, documentId: string, visit: QuoteVisit) => Promise<{ ok:boolean }>;
interface Handoff { documentId: string; visit: QuoteVisit }

export function listenForQuoteVisits(deliver: Deliver) {
  const pending = new Map<number, Promise<unknown>>();
  const key = (tab: number) => 'workveil:quote-tab:' + tab;
  function inOrder<T>(tab: number, work: () => Promise<T>) {
    const next = Promise.resolve(pending.get(tab)).catch(() => {}).then(work);
    pending.set(tab, next);
    const finished = () => { if (pending.get(tab) === next) pending.delete(tab); };
    void next.then(finished, finished);
    return next;
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== quoteMessage || sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
        sender.tab?.id === undefined || !sender.documentId || !sender.url || !/^https?:\/\//.test(sender.url)) return;
    const tab = sender.tab.id, documentId = sender.documentId, origin = new URL(sender.url).origin;
    const visit: QuoteVisit | null = message.visit;
    void inOrder(tab, async () => {
      if (!visit) {
        await chrome.storage.session.remove(key(tab));
      } else {
        if (new URL(visit.url).origin !== origin || !Array.isArray(visit.trail) || visit.trail.length > quoteTrailLimit ||
            [...visit.trail, ...(visit.restore ? [visit.restore] : [])].some(s => new URL(s.url).origin !== origin ||
              !postFragment.test(s.post) || !postFragment.test(s.citation))) return false;
        await chrome.storage.session.set({ [key(tab)]: { documentId, visit } satisfies Handoff });
      }
      return true;
    }).then(respond, () => respond(false));
    return true;
  });

  chrome.tabs.onUpdated.addListener((tab, change, info) => {
    if (!change.status && !change.url) return;
    void inOrder(tab, async () => {
      const data = (await chrome.storage.session.get<Record<string, Handoff>>(key(tab)))[key(tab)];
      if (!data) return;
      let visit = data.visit;
      if (!info.url || !atQuotePage(info.url, visit)) {
        if (change.status !== 'complete' || (info.url && isQuoteWelcomePage(info.url, visit))) return;
        const index = visit.trail.map(s => s.url).lastIndexOf(info.url ?? '');
        if (index < 0) {
          await chrome.storage.session.remove(key(tab));
          return;
        }
        visit = returningTo(visit.trail, index);
      }
      // Pin activation to the document whose URL we actually checked.
      const [frame] = await chrome.scripting.executeScript({
        target:{ tabId:tab }, injectImmediately:true,
        func:async () => {
          if (document.readyState === 'loading') {
            await new Promise<void>(resolve => document.addEventListener('DOMContentLoaded', () => resolve(), { once:true }));
          }
          return location.href;
        },
      });
      if (!frame?.documentId || frame.documentId === data.documentId || !frame.result || !atQuotePage(frame.result, visit)) return;
      const result = await deliver(tab, frame.documentId, visit);
      if (!result.ok) return;
      await chrome.storage.session.set({ [key(tab)]: { documentId:frame.documentId, visit } satisfies Handoff });
    }).catch(() => {});
  });
  chrome.tabs.onRemoved.addListener(tab => {
    void inOrder(tab, () => chrome.storage.session.remove(key(tab))).catch(() => {});
  });
}

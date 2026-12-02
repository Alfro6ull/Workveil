type SiteMode = 'off' | 'light' | 'deep';
const prefix = 'workveil:site:';
const scriptPrefix = 'workveil-auto-';

function matchOrigin(url: URL) {
  return url.protocol + '//' + url.hostname + '/*';
}

async function scriptId(pattern: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pattern));
  return scriptPrefix + Array.from(new Uint8Array(hash).slice(0, 12), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function siteMode(url: URL): Promise<SiteMode> {
  const key = prefix + url.origin;
  const value = (await chrome.storage.local.get(key))[key];
  return value === 'light' || value === 'deep' ? value : 'off';
}

async function reconcile() {
  const settings = await chrome.storage.local.get(null);
  const desired = new Map<string, string>();
  for (const [key, mode] of Object.entries(settings)) {
    if (!key.startsWith(prefix) || (mode !== 'light' && mode !== 'deep')) continue;
    const pattern = matchOrigin(new URL(key.slice(prefix.length)));
    if (await chrome.permissions.contains({ origins: [pattern] })) desired.set(await scriptId(pattern), pattern);
    else await chrome.storage.local.remove(key);
  }
  const registered = await chrome.scripting.getRegisteredContentScripts();
  const obsolete = registered.filter(item => item.id.startsWith(scriptPrefix) && !desired.has(item.id)).map(item => item.id);
  if (obsolete.length) await chrome.scripting.unregisterContentScripts({ ids: obsolete });
  for (const [id, pattern] of desired) {
    if (registered.some(script => script.id === id)) continue;
    await chrome.scripting.registerContentScripts([{ id, matches: [pattern], js: ['auto.js'], runAt: 'document_idle' }]);
  }
}

let pending: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = pending.then(work);
  pending = next.catch(() => {});
  return next;
}

export async function siteRequest(tabId: number, mode: unknown) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab.active || !tab.url || !/^https?:\/\//i.test(tab.url)) return { ok: false, error: '请在普通网页中设置本站偏好。' };
  const url = new URL(tab.url);
  if (mode === 'get') return { ok: true, mode: await siteMode(url) };
  if (mode !== 'off' && mode !== 'light' && mode !== 'deep') return { ok: false, error: '未知的站点模式。' };
  return serial(async () => {
    const pattern = matchOrigin(url);
    if (mode !== 'off' && !await chrome.permissions.contains({ origins: [pattern] })) {
      return { ok: false, error: '本站尚未授权，仍可从工具栏手动启用。' };
    }
    const key = prefix + url.origin;
    const previous = await siteMode(url);
    async function store(value: SiteMode) {
      if (value === 'off') await chrome.storage.local.remove(key);
      else await chrome.storage.local.set({ [key]: value });
    }
    try {
      await store(mode);
      await reconcile();
      if (mode === 'off') {
        const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [await scriptId(pattern)] });
        if (!registered.length) await chrome.permissions.remove({ origins: [pattern] });
      }
      return { ok: true, mode };
    } catch (error) {
      await store(previous);
      await reconcile();
      throw error;
    }
  });
}

const refresh = () => { void serial(reconcile).catch(() => {}); };
chrome.permissions.onRemoved.addListener(refresh);
chrome.runtime.onInstalled.addListener(refresh);
chrome.runtime.onStartup.addListener(refresh);

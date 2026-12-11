import { isRule, ruleAttribute, ruleKeyPrefix, rulePriority, ruleTarget, type Rule, type RuleKind, type RuleScope } from '../model/rules';

const ownUI = [
  '[data-workveil-cover]', '[data-workveil-reader]', '[data-workveil-picker]',
  '[data-workveil-attachment-trigger]', '[data-workveil-attachment-color]',
  '[data-workveil-workspace]', '[data-workveil-columns]', '[data-workveil-video-tools]', '[data-workveil-rail-toggle]',
  '[data-workveil-image-tools]', '[data-workveil-image-label]', '[data-workveil-quote-row]', '[data-workveil-quote-source]',
  '[data-workveil-decorative-emoji]', '[data-workveil-floor-tools]',
].join(', ');
const invalidTarget = 'html, body, head, head *, script, style, template, noscript';

function selectable(element: Element) {
  return element.getRootNode() === document && !element.matches(invalidTarget) && !element.closest(ownUI);
}

function unique(selector: string, element: Element) {
  const matches = document.querySelectorAll(selector);
  return matches.length === 1 && matches[0] === element;
}

function stableSelector(element: Element) {
  const path: string[] = [];
  for (let current: Element | null = element; current && current !== document.body; current = current.parentElement) {
    const name = CSS.escape(current.localName);
    const identifiers = ['data-testid', 'data-role', 'data-post-id', 'name', 'role'];
    const candidates = identifiers.flatMap(attribute => {
      const value = current!.getAttribute(attribute);
      return value ? [`${name}[${attribute}="${CSS.escape(value)}"]`] : [];
    });
    if (current.id) candidates.unshift('#' + CSS.escape(current.id));
    for (const token of current.classList) {
      if (!token.startsWith('workveil-')) candidates.push(`${name}.${CSS.escape(token)}`);
    }
    for (const candidate of candidates) {
      if (!unique(candidate, current)) continue;
      const selector = [candidate, ...path].join(' > ');
      if (unique(selector, element)) return selector;
    }
    const siblings = Array.from(current.parentElement?.children ?? []).filter(sibling => sibling.localName === current!.localName);
    const siteSiblings = siblings.filter(sibling => !sibling.matches(ownUI));
    if (siteSiblings.length !== siblings.length) {
      const index = siteSiblings.indexOf(current) + 1;
      const selector = `:nth-child(${index} of ${name}:not(${ownUI}))`;
      if (!CSS.supports(`selector(${selector})`)) throw new Error('请选取更明确的区块。');
      path.unshift(selector);
    } else {
      path.unshift(`${name}:nth-of-type(${siblings.indexOf(current) + 1})`);
    }
  }
  const selector = ['body', ...path].join(' > ');
  if (!unique(selector, element)) throw new Error('无法定位所选区块。');
  return selector;
}

export function createRules() {
  const marked = new Map<Element, RuleKind>();
  let entries: [string, Rule][] = [];
  let observer: MutationObserver | undefined;
  let loadedFor = '';
  let entriesFor = '';
  let loading: Promise<void> | undefined;
  let revision = 0;

  function reconcile() {
    if (!observer) return;
    const winners = new Map<Element, Rule>();
    for (const [, rule] of entries) {
      let matches: NodeListOf<Element>;
      try {
        matches = document.querySelectorAll(rule.selector);
      } catch {
        continue;
      }
      // Selectors identify a single block. A redesigned page can make a
      // previously unique selector ambiguous, so wait for a unique match.
      const element = matches.length === 1 ? matches[0] : undefined;
      if (!element || !selectable(element)) continue;
      const winner = winners.get(element);
      if (!winner || rulePriority(rule) > rulePriority(winner)) winners.set(element, rule);
    }
    for (const [element, kind] of marked) {
      if (winners.get(element)?.kind === kind && element.getAttribute(ruleAttribute) === kind) continue;
      if (element.getAttribute(ruleAttribute) === kind) element.removeAttribute(ruleAttribute);
      marked.delete(element);
    }
    for (const [element, rule] of winners) {
      if (element.hasAttribute(ruleAttribute)) continue;
      marked.set(element, rule.kind);
      element.setAttribute(ruleAttribute, rule.kind);
    }
  }

  function ready(): Promise<void> {
    const url = new URL(document.URL);
    const target = ruleTarget(url, 'page');
    if (loading && loadedFor === target) return loading;
    if (loadedFor === target) return Promise.resolve();
    loadedFor = target;
    if (entriesFor !== target) {
      entries = [];
      reconcile();
    }
    const request = ++revision;
    loading = chrome.storage.local.get(null).then(values => {
      if (request !== revision) return ready();
      entries = Object.entries(values).filter((entry): entry is [string, Rule] => {
        const [key, rule] = entry;
        return key.startsWith(ruleKeyPrefix) && isRule(rule) && rule.target === ruleTarget(url, rule.scope);
      });
      entriesFor = target;
      reconcile();
    }).catch(error => {
      if (request === revision) loadedFor = '';
      throw error;
    }).finally(() => {
      if (request === revision) loading = undefined;
    });
    return loading;
  }

  function reload() {
    loadedFor = '';
    return ready();
  }

  function updateLocation() {
    if (observer) void ready().catch(() => {});
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !Object.keys(changes).some(key => key.startsWith(ruleKeyPrefix))) return;
    loadedFor = '';
    updateLocation();
  });
  window.addEventListener('popstate', updateLocation);
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  navigation?.addEventListener('currententrychange', updateLocation);

  function apply() {
    if (!observer) {
      observer = new MutationObserver(changes => {
        updateLocation();
        if (entries.length && changes.some(change => change.attributeName !== ruleAttribute)) reconcile();
      });
      observer.observe(document.documentElement, { attributes: true, childList: true, subtree: true });
    }
    reconcile();
    updateLocation();
  }

  function clear() {
    observer?.disconnect();
    observer = undefined;
    for (const [element, kind] of marked) {
      if (element.getAttribute(ruleAttribute) === kind) element.removeAttribute(ruleAttribute);
    }
    marked.clear();
  }

  async function record(element: Element, kind: RuleKind, scope: RuleScope) {
    if (!selectable(element)) throw new Error('请选择原网页中的区块。');
    const url = new URL(document.URL);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('此页面无法保存规则。');
    const selector = stableSelector(element);
    const values = await chrome.storage.local.get(null);
    const last = Math.max(0, ...Object.entries(values).flatMap(([key, value]) =>
      key.startsWith(ruleKeyPrefix) && isRule(value) ? [value.createdAt] : []));
    if (!selectable(element) || !unique(selector, element) ||
      ruleTarget(new URL(document.URL), 'page') !== ruleTarget(url, 'page')) {
      throw new Error('所选区块已变更，请重新选择。');
    }
    const rule: Rule = {
      scope,
      target: ruleTarget(url, scope),
      selector,
      kind,
      createdAt: Math.max(performance.timeOrigin + performance.now(), last + 0.001),
    };
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    await chrome.storage.local.set({ [ruleKeyPrefix + id]: rule });
    await reload();
  }

  async function undo() {
    await reload();
    const latest = [...entries].sort(([keyA, a], [keyB, b]) =>
      b.createdAt - a.createdAt || keyB.localeCompare(keyA))[0];
    if (!latest) return false;
    await chrome.storage.local.remove(latest[0]);
    await reload();
    return true;
  }

  return { apply, clear, record, undo, ready };
}

// The trail lives in extension session storage, scoped to the browsing tab.
export interface QuoteOrigin {
  url: string;
  entry: string;
  post: string;
  citation: string;
  source?: 'summary' | 'matched';
  occurrence: number;
  linkTop: number;
  postTop: number;
  label: string;
}

export interface QuoteVisit {
  url: string;
  trail: QuoteOrigin[];
  restore?: QuoteOrigin;
}

export const quoteTrailLimit = 16;
export const quoteMessage = 'workveil:quote-visit';
export const postFragment = /^(?:p\d+|pid\d+Anchor)$/;

// NGA's welcome page embeds the literal destination in its query. Retain the
// trail for that exact handoff while the site runs its own intermediate page.
export function isQuoteWelcomePage(actual: string, visit: QuoteVisit) {
  const page = new URL(actual), target = new URL(visit.url);
  return target.pathname.endsWith('/read.php') && page.origin === target.origin &&
    page.pathname === '/misc/adpage_insert_2.html' && page.search.slice(1) === target.href.split('#')[0] &&
    (!page.hash || page.hash === target.hash);
}

export function atQuotePage(actual: string, visit: QuoteVisit) {
  if (actual === visit.url) return true;
  const url = new URL(actual), expected = new URL(visit.url);
  if (url.origin !== expected.origin || url.pathname !== expected.pathname) return false;
  if (url.pathname.endsWith('/read.php')) {
    url.searchParams.delete('rand');
    expected.searchParams.delete('rand');
    // NGA sometimes consumes the fragment after load but keeps the same numeric topid.
    const post = /^#pid(\d+)Anchor$/.exec(expected.hash)?.[1];
    if (!url.hash && post && expected.searchParams.get('topid') === post && url.searchParams.get('topid') === post) {
      url.hash = expected.hash;
    }
    if (url.href === expected.href) return true;
    if (!expected.searchParams.has('tid') || url.searchParams.get('tid') !== expected.searchParams.get('tid') ||
        (url.searchParams.get('page') ?? '1') !== (expected.searchParams.get('page') ?? '1')) return false;
  } else if (!url.pathname.endsWith('/viewtopic.php')) return false;
  // A forum may canonicalize a post permalink to the containing topic page.
  return !visit.restore && url.hash === expected.hash && postFragment.test(url.hash.slice(1));
}

export function returningTo(trail: QuoteOrigin[], index: number): QuoteVisit {
  return { url: trail[index].url, trail: trail.slice(0, index), restore: trail[index] };
}

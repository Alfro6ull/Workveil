// The trail lives in extension session storage, scoped to the browsing tab.
export interface QuoteOrigin {
  url: string;
  entry: string;
  post: string;
  citation: string;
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

export function atQuotePage(actual: string, visit: QuoteVisit) {
  if (actual === visit.url) return true;
  const url = new URL(actual), expected = new URL(visit.url);
  if (url.origin !== expected.origin || url.pathname !== expected.pathname || url.hash !== expected.hash) return false;
  if (url.pathname.endsWith('/read.php')) {
    url.searchParams.delete('rand');
    expected.searchParams.delete('rand');
    if (url.href === expected.href) return true;
    if (!expected.searchParams.has('tid') || url.searchParams.get('tid') !== expected.searchParams.get('tid') ||
        (url.searchParams.get('page') ?? '1') !== (expected.searchParams.get('page') ?? '1')) return false;
  } else if (!url.pathname.endsWith('/viewtopic.php')) return false;
  // A forum may canonicalize a post permalink to the containing topic page.
  return !visit.restore && postFragment.test(url.hash.slice(1));
}

export function returningTo(trail: QuoteOrigin[], index: number): QuoteVisit {
  return { url: trail[index].url, trail: trail.slice(0, index), restore: trail[index] };
}

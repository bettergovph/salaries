export type AppRoute =
  | { view: 'overview' }
  | { view: 'year'; year: number }
  | { view: 'departments' }
  | { view: 'department'; slug: string }
  | { view: 'officials' }
  | { view: 'person'; slug: string }
  | { view: 'sectors' }
  | { view: 'components' }
  | { view: 'regions' }
  | { view: 'sources' }
  | { view: 'methodology' };

const SAFE_SLUG_RE = /^[a-z0-9-]+$/;

export function parseRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const parts = clean.split('/').filter(Boolean);

  if (parts.length === 0) return { view: 'overview' };

  const head = parts[0].toLowerCase();
  if (head === 'year' && parts[1]) {
    const yr = Number(parts[1]);
    if (Number.isInteger(yr) && yr >= 2009 && yr <= 2030) {
      return { view: 'year', year: yr };
    }
    return { view: 'year', year: 2025 };
  }
  if (head === 'agencies' || head === 'departments') {
    if (parts[1] && SAFE_SLUG_RE.test(parts[1].toLowerCase())) {
      return { view: 'department', slug: parts[1].toLowerCase() };
    }
    return { view: 'departments' };
  }
  if (head === 'people' || head === 'officials') {
    if (parts[1] && SAFE_SLUG_RE.test(parts[1].toLowerCase())) {
      return { view: 'person', slug: parts[1].toLowerCase() };
    }
    return { view: 'officials' };
  }
  if (head === 'sectors') return { view: 'sectors' };
  if (head === 'pay-mix' || head === 'components') return { view: 'components' };
  if (head === 'regions') return { view: 'regions' };
  if (head === 'sources') return { view: 'sources' };
  if (head === 'methodology') return { view: 'methodology' };

  return { view: 'overview' };
}

export function routeToPath(route: AppRoute): string {
  switch (route.view) {
    case 'overview':
      return '/';
    case 'year':
      return `/year/${route.year}`;
    case 'departments':
      return '/agencies';
    case 'department':
      return `/agencies/${encodeURIComponent(route.slug)}`;
    case 'officials':
      return '/people';
    case 'person':
      return `/people/${encodeURIComponent(route.slug)}`;
    case 'sectors':
      return '/sectors';
    case 'components':
      return '/pay-mix';
    case 'regions':
      return '/regions';
    case 'sources':
      return '/sources';
    case 'methodology':
      return '/methodology';
  }
}

export function slugifyName(text: string, fallback = 'official'): string {
  const s = (text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96)
    .replace(/-+$/, '');
  return s || fallback;
}

export const SITE_ORIGIN = 'https://salaries.bettergov.ph';

export function updateDocumentMeta(meta: {
  title: string;
  description: string;
  path: string;
}) {
  document.title = meta.title;

  const setMeta = (attr: 'name' | 'property', key: string, value: string) => {
    let el = document.head.querySelector(`meta[${attr}="${key}"]`);
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attr, key);
      document.head.appendChild(el);
    }
    el.setAttribute('content', value);
  };

  const canonicalUrl = `${SITE_ORIGIN}${meta.path === '/' ? '/' : meta.path}`;
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', canonicalUrl);

  setMeta('name', 'description', meta.description);
  setMeta('property', 'og:title', meta.title);
  setMeta('property', 'og:description', meta.description);
  setMeta('property', 'og:url', canonicalUrl);
  setMeta('property', 'og:image', `${SITE_ORIGIN}/og-image.png`);
  setMeta('name', 'twitter:title', meta.title);
  setMeta('name', 'twitter:description', meta.description);
  setMeta('name', 'twitter:image', `${SITE_ORIGIN}/og-image.png`);
}

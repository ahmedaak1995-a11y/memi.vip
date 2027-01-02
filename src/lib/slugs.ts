/**
 * Clean Arabic & Latin slug utilities for MEMI.VIP friendly URLs.
 * Example:
 *   "مسلسل المنظمة مترجم" -> "المنظمة" -> https://domain/المنظمة
 *   "مسلسل فاطمة مدبلج الحلقة 26" -> "فاطمة-الحلقة-26" -> https://domain/فاطمة-الحلقة-26
 */

export const RESERVED_PATHS = new Set<string>([
  'memi',
  'api',
  'assets',
  'public',
  'download',
  'favorites',
  'series',
  'movies',
  'latest',
  'archive',
  'actor',
  'section',
  'watch',
  'search',
  'manifest.webmanifest',
  'robots.txt',
  'sitemap.xml',
  'favicon.ico',
]);

export const STATIC_PAGE_PATHS = {
  home: '/',
  favorites: '/قائمتي',
  download: '/تحميل-التطبيق',
  latest: '/أحدث-الحلقات',
  series: '/المسلسلات',
  movies: '/الأفلام',
  archive: '/المكتملة',
} as const;

/** Strips Arabic diacritics/tatweel and unifies similar letters for tolerant matching */
export function normalizeArabicKey(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // diacritics & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[-_./\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Converts any work/episode/actor title into a clean, readable Arabic URL slug */
export function titleToCleanSlug(rawTitle?: string | null): string {
  if (!rawTitle) return '';
  let s = String(rawTitle)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // strip diacritics/tatweel
    .replace(/<[^>]*>/g, '') // safety: strip HTML tags if any
    .trim();

  // Strip noisy boilerplate words using Unicode-safe boundaries (JS \b fails on Arabic letters)
  s = s
    .replace(/^(?:مشاهدة|تحميل)\s+/i, '')
    .replace(/^(?:مسلسل|فيلم|برنامج|أنمي|انمي|مسرحية)\s+/i, '')
    .replace(/(?:^|\s)(?:مترجمة?|مدبلجة?|أون\s*لاين|اون\s*لاين|كاملة?|بجودة\s*عالية|HD|FHD|4K|WEB-DL|BluRay)(?=\s|$)/gi, ' ')
    .replace(/(?:^|\s)(?:مترجمة?|مدبلجة?|كاملة?)(?=\s|$)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Keep Arabic letters/digits, Latin letters/digits, spaces & dashes
  s = s
    .replace(/[^\u0621-\u064A\u0660-\u0669a-zA-Z0-9\s-]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

  if (!s || RESERVED_PATHS.has(s.toLowerCase())) {
    return s ? `عمل-${s}` : '';
  }
  return s;
}

/** Safely decodes the current window pathname into clean segments */
export function getDecodedPathSegments(pathname: string): string[] {
  const raw = (pathname || '/').split('?')[0].split('#')[0];
  return raw
    .split('/')
    .map((seg) => seg.trim())
    .filter(Boolean)
    .map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    })
    .map((seg) => seg.replace(/[\u0000-\u001F\u007F<>]/g, '').trim())
    .filter((seg) => seg && seg !== '.' && seg !== '..');
}

export type SlugViewInput =
  | {kind: 'home'}
  | {kind: 'favorites'}
  | {kind: 'download'}
  | {kind: 'section'; group: 'series' | 'movies' | 'episodes'; sectionId: string}
  | {kind: 'catalog'; category: 'latest' | 'series' | 'movies' | 'archive'; title: string; page: number}
  | {kind: 'actor'; name: string; actorUrl?: string}
  | {kind: 'series'; url: string; fallbackTitle?: string}
  | {kind: 'watch'; url: string; fallbackTitle?: string};

export function buildPathForView(view: SlugViewInput, resolvedTitle?: string): string {
  switch (view.kind) {
    case 'home':
      return STATIC_PAGE_PATHS.home;
    case 'favorites':
      return STATIC_PAGE_PATHS.favorites;
    case 'download':
      return STATIC_PAGE_PATHS.download;
    case 'catalog':
      return STATIC_PAGE_PATHS[view.category] || '/';
    case 'section': {
      const safeGroup = view.group;
      const safeId = encodeURIComponent(view.sectionId.slice(0, 60));
      return `/قسم/${safeGroup}/${safeId}`;
    }
    case 'actor': {
      const actorSlug = titleToCleanSlug(view.name);
      return actorSlug ? `/ممثل/${encodeURIComponent(actorSlug)}` : '/';
    }
    case 'series':
    case 'watch': {
      const slug = titleToCleanSlug(resolvedTitle || view.fallbackTitle);
      if (!slug) return '';
      return `/${encodeURIComponent(slug)}`;
    }
    default:
      return '/';
  }
}

export function slugMatchesTitle(slug: string, candidateTitle: string): boolean {
  const normSlug = normalizeArabicKey(slug);
  if (!normSlug) return false;
  const cleanCandidateSlug = titleToCleanSlug(candidateTitle);
  const normClean = normalizeArabicKey(cleanCandidateSlug);
  const normFull = normalizeArabicKey(candidateTitle);
  return normClean === normSlug || normFull === normSlug;
}

export function slugPartiallyMatchesTitle(slug: string, candidateTitle: string): boolean {
  const normSlug = normalizeArabicKey(slug);
  if (!normSlug || normSlug.length < 2) return false;
  const normFull = normalizeArabicKey(candidateTitle);
  return normFull.includes(normSlug) || normSlug.includes(normalizeArabicKey(titleToCleanSlug(candidateTitle)));
}

export type ParsedInitialRoute =
  | {type: 'home'}
  | {type: 'admin'}
  | {type: 'favorites'}
  | {type: 'download'}
  | {type: 'catalog'; category: 'latest' | 'series' | 'movies' | 'archive'; title: string}
  | {type: 'section'; group: 'series' | 'movies' | 'episodes'; sectionId: string}
  | {type: 'actor'; name: string}
  | {type: 'work-slug'; slug: string};

export function parseInitialRoute(pathname: string): ParsedInitialRoute {
  const segs = getDecodedPathSegments(pathname);
  if (segs.length === 0) return {type: 'home'};

  const first = segs[0];
  const normFirst = normalizeArabicKey(first);

  if (first.toLowerCase() === 'memi') return {type: 'admin'};
  if (normFirst === normalizeArabicKey('قائمتي') || first.toLowerCase() === 'favorites') {
    return {type: 'favorites'};
  }
  if (
    normFirst === normalizeArabicKey('تحميل التطبيق') ||
    normFirst === normalizeArabicKey('تحميل') ||
    first.toLowerCase() === 'download'
  ) {
    return {type: 'download'};
  }
  if (normFirst === normalizeArabicKey('أحدث الحلقات') || first.toLowerCase() === 'latest') {
    return {type: 'catalog', category: 'latest', title: 'أحدث الحلقات'};
  }
  if (normFirst === normalizeArabicKey('المسلسلات') || first.toLowerCase() === 'series') {
    return {type: 'catalog', category: 'series', title: 'المسلسلات'};
  }
  if (normFirst === normalizeArabicKey('الأفلام') || first.toLowerCase() === 'movies') {
    return {type: 'catalog', category: 'movies', title: 'الأفلام'};
  }
  if (normFirst === normalizeArabicKey('المكتملة') || first.toLowerCase() === 'archive') {
    return {type: 'catalog', category: 'archive', title: 'المسلسلات الكاملة'};
  }
  if (first === 'ممثل' && segs[1]) {
    return {type: 'actor', name: segs[1].replace(/-/g, ' ')};
  }
  if (first === 'قسم' && segs[1] && segs[2]) {
    const grp = segs[1];
    if (grp === 'series' || grp === 'movies' || grp === 'episodes') {
      return {type: 'section', group: grp, sectionId: segs[2]};
    }
  }

  // Skip system paths or asset-like names
  if (RESERVED_PATHS.has(first.toLowerCase())) {
    return {type: 'home'};
  }

  // Treat any other single/joined Arabic/Latin segment as a direct work slug (e.g. /المنظمة)
  return {type: 'work-slug', slug: segs[0]};
}

import type {CustomSectionCatalog, HomeCatalog, MediaItem} from '../types.ts';

export type OriginKey =
  | 'turkish'
  | 'arabic'
  | 'ramadan'
  | 'foreign'
  | 'asian'
  | 'indian'
  | 'dubbed'
  | 'kids'
  | 'short';

export interface OrganizedSection {
  id: string;
  key: OriginKey;
  group: 'series' | 'movies';
  title: string;
  shortLabel: string;
  subtitle: string;
  items: MediaItem[];
}

export interface CatalogIndex {
  urlOrigin: Map<string, OriginKey>;
  seriesTitleOrigin: Map<string, OriginKey>;
  seriesSections: OrganizedSection[];
  movieSections: OrganizedSection[];
  allSections: OrganizedSection[];
  byKey: Record<OriginKey, MediaItem[]>;
}

const ORIGIN_LABELS: Record<OriginKey, string> = {
  turkish: 'تركي',
  arabic: 'عربي',
  ramadan: 'رمضان 2026',
  foreign: 'أجنبي',
  asian: 'آسيوي',
  indian: 'هندي',
  dubbed: 'مدبلج',
  kids: 'أطفال وأنمي',
  short: 'قصير',
};

const SERIES_ORDER: Array<{
  key: OriginKey;
  match: RegExp;
  title: string;
  shortLabel: string;
  subtitle: string;
}> = [
  {
    key: 'turkish',
    match: /ترك|turkish/i,
    title: 'مسلسلات تركية',
    shortLabel: 'تركية',
    subtitle: 'أحدث الدراما التركية المترجمة والمدبلجة بجودة فائقة',
  },
  {
    key: 'arabic',
    match: /عرب|arabic/i,
    title: 'مسلسلات عربية',
    shortLabel: 'عربية',
    subtitle: 'أبرز الإنتاجات العربية والمختارات الدرامية',
  },
  {
    key: 'ramadan',
    match: /رمضان|ramadan/i,
    title: 'مسلسلات رمضان 2026',
    shortLabel: 'رمضان 2026',
    subtitle: 'أقوى أعمال الموسم الرمضاني في مكان واحد',
  },
  {
    key: 'foreign',
    match: /أجنب|اجنب|foreign/i,
    title: 'مسلسلات أجنبية',
    shortLabel: 'أجنبية',
    subtitle: 'روائع الدراما والإثارة والخيال العالمية مترجمة',
  },
  {
    key: 'asian',
    match: /آسيو|اسيو|asian|كور/i,
    title: 'مسلسلات آسيوية',
    shortLabel: 'آسيوية',
    subtitle: 'أحدث الأعمال الكورية والصينية واليابانية المختارة',
  },
  {
    key: 'dubbed',
    match: /مدبلج|dubbed/i,
    title: 'مسلسلات مدبلجة',
    shortLabel: 'مدبلجة',
    subtitle: 'مسلسلات مدبلجة بالعربية وجاهزة للمشاهدة المتواصلة',
  },
  {
    key: 'short',
    match: /قصير|short/i,
    title: 'مسلسلات قصيرة',
    shortLabel: 'قصيرة',
    subtitle: 'حكايات قصيرة ومكثفة سهلة المتابعة',
  },
];

const MOVIE_ORDER: Array<{
  key: OriginKey;
  match: RegExp;
  title: string;
  shortLabel: string;
  subtitle: string;
}> = [
  {
    key: 'arabic',
    match: /عرب|arabic/i,
    title: 'أفلام عربية',
    shortLabel: 'عربية',
    subtitle: 'مختارات السينما العربية الحديثة والكلاسيكية',
  },
  {
    key: 'turkish',
    match: /ترك|turkish/i,
    title: 'أفلام تركية',
    shortLabel: 'تركية',
    subtitle: 'أحدث الأفلام التركية المترجمة بجودة عالية',
  },
  {
    key: 'foreign',
    match: /أجنب|اجنب|foreign/i,
    title: 'أفلام أجنبية',
    shortLabel: 'أجنبية',
    subtitle: 'أحدث إصدارات هوليوود والسينما العالمية المترجمة',
  },
  {
    key: 'asian',
    match: /آسيو|اسيو|asian/i,
    title: 'أفلام آسيوية',
    shortLabel: 'آسيوية',
    subtitle: 'روائع السينما الكورية واليابانية والصينية',
  },
  {
    key: 'indian',
    match: /هند|indian|bollywood/i,
    title: 'أفلام هندية',
    shortLabel: 'هندية',
    subtitle: 'أبرز إنتاجات بوليوود المترجمة بجودة سينمائية',
  },
  {
    key: 'kids',
    match: /أطفال|اطفال|أنمي|انمي|كرتون|animation/i,
    title: 'أطفال وأنمي',
    shortLabel: 'أطفال وأنمي',
    subtitle: 'أفلام عائلية وأنيميشن مختارة لجميع الأعمار',
  },
  {
    key: 'dubbed',
    match: /مدبلج|dubbed/i,
    title: 'أفلام مدبلجة',
    shortLabel: 'مدبلجة',
    subtitle: 'أفلام مختارة مدبلجة إلى العربية',
  },
];

export function normalizeCanonicalUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    return `${u.protocol}//${host}${u.pathname.replace(/\/(?:servers|see)\/?$/i, '').replace(/\/+$/, '')}`.toLowerCase();
  } catch {
    return rawUrl.trim().replace(/\/+$/, '').toLowerCase();
  }
}

export function extractBaseSeriesTitle(rawTitle: string): string {
  return (rawTitle || '')
    .replace(/^\s*(?:مسلسل|فيلم|فلم)\s+/i, '')
    .replace(/\s*(?:الموسم|موسم|season|s)\s*[\d\u0660-\u0669]+.*$/i, '')
    .replace(/\s*(?:الحلقة|الحلقه|حلقة|حلقه|episode|ep\.?)\s*[\d\u0660-\u0669]+.*$/i, '')
    .replace(/\s*(?:مترجم[ةه]?|مدبلج[ةه]?|كامل[ةه]?|اون\s*لاين|بجودة.*|20\d{2}|19\d{2}).*$/i, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function getOriginLabel(key?: OriginKey): string {
  if (!key) return '';
  return ORIGIN_LABELS[key] || '';
}

export function getEditionLabel(item: MediaItem): string {
  const text = `${item.title || ''} ${item.badge || ''}`;
  if (/مدبلج[ةه]?|dubbed/i.test(text)) return 'مدبلج';
  if (/مترجم[ةه]?|sub/i.test(text)) return 'مترجم';
  if (item.type === 'movie') return 'مترجم';
  return '';
}

export function inferOriginFallback(item: MediaItem): OriginKey | undefined {
  const combined = `${item.title || ''} ${item.url || ''} ${item.badge || ''}`;
  if (/رمضان|ramadan/i.test(combined)) return 'ramadan';
  if (/أنمي|انمي|كرتون|animation|batman|ray gunn/i.test(combined)) return 'kids';
  if (/هند|bollywood|ramayana|udta teer|nayyi/i.test(combined)) return 'indian';
  if (/ترك|[ğüşöçıİĞÜŞÖÇ]|إسطنبول|اسطنبول|أشرف تيك|وادي الذئاب|محمد الفاتح|المدينة البعيدة/i.test(combined)) {
    return 'turkish';
  }
  if (/كوري|ياباني|صيني|آسيو|اسيو|samurai/i.test(combined)) return 'asian';
  if (/قصير|short/i.test(combined)) return 'short';
  if (/مدبلج/i.test(combined)) return 'dubbed';
  // If title is predominantly Latin/English letters with no Turkish diacritics, classify as foreign
  const cleanName = (item.title || '')
    .replace(/^\s*(?:مسلسل|فيلم|فلم)\s+/i, '')
    .replace(/\s*(?:مترجم[ةه]?|مدبلج[ةه]?|كامل[ةه]?|الموسم\s*\d+|الحلقة\s*\d+|20\d{2}|19\d{2})/gi, '')
    .trim();
  const latinCount = (cleanName.match(/[a-zA-Z]/g) || []).length;
  const arabicCount = (cleanName.match(/[\u0600-\u06FF]/g) || []).length;
  if (latinCount >= 3 && arabicCount <= 2) return 'foreign';
  if (arabicCount >= 3) return 'arabic';
  return undefined;
}

export function dedupeByUrl(items: MediaItem[]): MediaItem[] {
  const seen = new Set<string>();
  const out: MediaItem[] = [];
  for (const item of items) {
    if (!item?.url) continue;
    const key = normalizeCanonicalUrl(item.url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function classifySection(sec: CustomSectionCatalog): {
  group: 'series' | 'movies';
  def: (typeof SERIES_ORDER)[number];
} | null {
  const titleAndId = `${sec.title || ''} ${sec.id || ''}`;
  const isMovieSection = /أفلام|افلام|فيلم|movies?|animation|أطفال|أنمي|انمي/i.test(titleAndId)
    && !/مسلسل|series/i.test(sec.title || '');

  if (isMovieSection) {
    const def = MOVIE_ORDER.find((d) => d.match.test(titleAndId));
    return def ? {group: 'movies', def} : null;
  }

  const def = SERIES_ORDER.find((d) => d.match.test(titleAndId));
  if (def) return {group: 'series', def};

  const movieFallback = MOVIE_ORDER.find((d) => d.match.test(titleAndId));
  if (movieFallback) return {group: 'movies', def: movieFallback};

  return null;
}

export function buildCatalogIndex(homeData: HomeCatalog | null): CatalogIndex {
  const urlOrigin = new Map<string, OriginKey>();
  const seriesTitleOrigin = new Map<string, OriginKey>();
  const byKey: Record<OriginKey, MediaItem[]> = {
    turkish: [],
    arabic: [],
    ramadan: [],
    foreign: [],
    asian: [],
    indian: [],
    dubbed: [],
    kids: [],
    short: [],
  };

  const seriesBuckets = new Map<OriginKey, OrganizedSection>();
  const movieBuckets = new Map<OriginKey, OrganizedSection>();

  if (homeData?.customSections) {
    // First pass: register strict primary origin sections (avoid overriding Turkish/Arabic with Dubbed/Ramadan)
    const primaryPriority: OriginKey[] = ['turkish', 'arabic', 'foreign', 'asian', 'indian', 'kids', 'short', 'ramadan', 'dubbed'];

    for (const sec of homeData.customSections) {
      if (!Array.isArray(sec.items) || sec.items.length === 0) continue;
      const info = classifySection(sec);
      if (!info) continue;

      const cleanItems = dedupeByUrl(
        sec.items.filter((it) => {
          if (!it?.url || !it?.title) return false;
          // Guard against movies accidentally landing in standard series sections (except short series)
          if (info.group === 'series' && info.def.key !== 'short') {
            if (it.type === 'movie' && /^فيلم\s/i.test(it.title)) return false;
          }
          // Guard against series accidentally landing in movie sections
          if (info.group === 'movies' && it.type === 'series' && /^مسلسل\s/i.test(it.title)) {
            return false;
          }
          return true;
        }),
      );

      if (cleanItems.length === 0) continue;

      const targetMap = info.group === 'series' ? seriesBuckets : movieBuckets;
      const existing = targetMap.get(info.def.key);
      if (existing) {
        existing.items = dedupeByUrl([...existing.items, ...cleanItems]);
      } else {
        targetMap.set(info.def.key, {
          id: `${info.group}_${info.def.key}`,
          key: info.def.key,
          group: info.group,
          title: info.def.title,
          shortLabel: info.def.shortLabel,
          subtitle: info.def.subtitle,
          items: cleanItems,
        });
      }

      byKey[info.def.key] = dedupeByUrl([...byKey[info.def.key], ...cleanItems]);
    }

    // Build URL & normalized title lookup strictly by primary origin priority
    for (const key of primaryPriority) {
      const sSec = seriesBuckets.get(key);
      const mSec = movieBuckets.get(key);
      for (const item of [...(sSec?.items || []), ...(mSec?.items || [])]) {
        const canon = normalizeCanonicalUrl(item.url);
        if (canon && !urlOrigin.has(canon)) {
          urlOrigin.set(canon, key);
        }
        const baseTitle = extractBaseSeriesTitle(item.title);
        if (baseTitle && baseTitle.length >= 2 && !seriesTitleOrigin.has(baseTitle)) {
          seriesTitleOrigin.set(baseTitle, key);
        }
      }
    }
  }

  // Fallback for completedSeries if dubbed series bucket wasn't populated
  if (!seriesBuckets.has('dubbed') && homeData?.completedSeries?.length) {
    const cleanDubbed = dedupeByUrl(homeData.completedSeries);
    seriesBuckets.set('dubbed', {
      id: 'series_dubbed',
      key: 'dubbed',
      group: 'series',
      title: 'مسلسلات مدبلجة',
      shortLabel: 'مدبلجة',
      subtitle: 'مسلسلات مدبلجة بالعربية وجاهزة للمشاهدة المتواصلة',
      items: cleanDubbed,
    });
    byKey.dubbed = dedupeByUrl([...byKey.dubbed, ...cleanDubbed]);
  }

  const seriesSections = SERIES_ORDER.map((d) => seriesBuckets.get(d.key)).filter(
    (s): s is OrganizedSection => Boolean(s && s.items.length > 0),
  );
  const movieSections = MOVIE_ORDER.map((d) => movieBuckets.get(d.key)).filter(
    (s): s is OrganizedSection => Boolean(s && s.items.length > 0),
  );

  return {
    urlOrigin,
    seriesTitleOrigin,
    seriesSections,
    movieSections,
    allSections: [...seriesSections, ...movieSections],
    byKey,
  };
}

export function resolveItemOrigin(item: MediaItem, index: CatalogIndex): OriginKey | undefined {
  const canon = normalizeCanonicalUrl(item.url);
  const byUrl = index.urlOrigin.get(canon);
  if (byUrl) return byUrl;

  const baseTitle = extractBaseSeriesTitle(item.title);
  if (baseTitle) {
    const byTitle = index.seriesTitleOrigin.get(baseTitle);
    if (byTitle) return byTitle;
    // Try partial prefix match for multi-season episode titles
    for (const [indexedTitle, origin] of index.seriesTitleOrigin.entries()) {
      if (indexedTitle.length >= 4 && baseTitle.startsWith(indexedTitle)) {
        return origin;
      }
    }
  }

  return inferOriginFallback(item);
}

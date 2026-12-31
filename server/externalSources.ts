import * as cheerio from 'cheerio';
import type {
  CustomSectionCatalog,
  ExternalSourceConfig,
  ExternalSourceSection,
  MediaItem,
  MediaType,
  SeriesDetail,
} from '../src/types.ts';
import {
  filterAndPrioritizeStreams,
  hasAntiSandboxTrap,
  isAdOrTrackerUrl,
  sanitizeBrandText,
  sanitizeEmbedUrl,
  stripAdMarkupFromHtml,
} from './adBlocker.ts';
import {groupEpisodesBySeason} from './seasonHelper.ts';
import {
  getExternalSources,
  isSafeHttpUrl,
  updateExternalSourceSyncStats,
} from './adminStore.ts';

export const FETCH_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Full multi-category preset for secondary source https://www.shooflive.watch/
 * Discovered live sections: ALL 7 series categories + ALL 6 movie categories.
 */
export const SHOOFLIVE_PRESET_SOURCE: ExternalSourceConfig = {
  id: 'src_shooflive_watch',
  name: 'شوف لايف',
  baseUrl: 'https://shooflive.vip',
  enabled: true,
  autoSync: true,
  sections: [
    {id: 'sl_turkish_series', title: 'مسلسلات تركية', url: 'https://shooflive.vip/turkish-series/', targetType: 'series', enabled: true},
    {id: 'sl_arabic_series', title: 'مسلسلات عربية', url: 'https://shooflive.vip/arabic-series/', targetType: 'series', enabled: true},
    {id: 'sl_ramadan_2026', title: 'مسلسلات رمضان 2026', url: 'https://shooflive.vip/ramadan-series-2026/', targetType: 'series', enabled: true},
    {id: 'sl_foreign_series', title: 'مسلسلات أجنبية', url: 'https://shooflive.vip/foreign-series/', targetType: 'series', enabled: true},
    {id: 'sl_asian_series', title: 'مسلسلات آسيوية', url: 'https://shooflive.vip/asian-series/', targetType: 'series', enabled: true},
    {id: 'sl_dubbed_series', title: 'مسلسلات مدبلجة', url: 'https://shooflive.vip/dubbed-series/', targetType: 'series', enabled: true},
    {id: 'sl_short_series', title: 'مسلسلات قصيرة', url: 'https://shooflive.vip/short-series/', targetType: 'series', enabled: true},
    {id: 'sl_foreign_movies', title: 'أفلام أجنبية', url: 'https://shooflive.vip/foreign-movies/', targetType: 'movies', enabled: true},
    {id: 'sl_turkish_movies', title: 'أفلام تركية', url: 'https://shooflive.vip/turkish-movies/', targetType: 'movies', enabled: true},
    {id: 'sl_arabic_movies', title: 'أفلام عربية', url: 'https://shooflive.vip/arabic-movies/', targetType: 'movies', enabled: true},
    {id: 'sl_asian_movies', title: 'أفلام آسيوية', url: 'https://shooflive.vip/asian-movies/', targetType: 'movies', enabled: true},
    {id: 'sl_indian_movies', title: 'أفلام هندية', url: 'https://shooflive.vip/indian-movies/', targetType: 'movies', enabled: true},
    {id: 'sl_dubbed_movies', title: 'أفلام مدبلجة', url: 'https://shooflive.vip/dubbed-movies/', targetType: 'movies', enabled: true},
    {id: 'sl_animation_movies', title: 'أفلام أنمي وكرتون', url: 'https://shooflive.vip/animation-movies/', targetType: 'movies', enabled: true},
  ],
  lastSyncedAt: 0,
  lastImportedCount: 0,
  lastSkippedDuplicates: 0,
  createdAt: Date.now(),
  updatedAt: Date.now(),
};

function toWesternDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function normalizeArabicTurkishTitle(rawTitle: string): string {
  return toWesternDigits(rawTitle)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Strip diacritics & tatweel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ğ]/g, 'g')
    .replace(/[ş]/g, 's')
    .replace(/[ı]/g, 'i')
    .replace(/[ö]/g, 'o')
    .replace(/[ü]/g, 'u')
    .replace(/[ç]/g, 'c')
    .replace(
      /(?:الموسم|موسم|الجزء|جزء|season|part)\s*(?:الاول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|\d+)/gi,
      ' ',
    )
    .replace(/\bs\d{1,2}\s*e?\d{0,3}\b/gi, ' ')
    .replace(
      /\b(مسلسل|فيلم|فلم|انمي|برنامج|مشاهدة|مشاهده|شاهد|تحميل|اون لاين|اونلاين|مترجم|مترجمه|مترجمة|مدبلج|مدبلجه|مدبلجة|كامل|كامله|كاملة|حصريا|حصري|جديد|التركي|التركية|التركيه|العربي|العربية|الاجنبي|الاجنبية|بجودة|عالية|عاليه|قصه|قصة|عشق|العشق|شوف|لايف|فيديو|يوتيوب|الاخيرة|الأخيرة|الاخير|الأخير|رمضان|hd|fhd|uhd|4k|8k|1080p|720p|480p|360p|web-dl|webrip|bluray|turkish|arabic|sub|dub|online|free|watch|shoof|shooflive)\b/gi,
      ' ',
    )
    .replace(/(?:الحلقه|الحلقة|حلقه|حلقة|episode|ep\.?)\s*\d+/gi, ' ')
    .replace(/\(\s*\d{4}\s*\)/g, ' ')
    .replace(/\b20\d{2}\b/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractEpisodeNumFromText(text: string): string | undefined {
  const normalized = toWesternDigits(text);
  const m = normalized.match(/(?:الحلقة|الحلقه|حلقة|حلقه|episode|ep\.?)\s*(\d{1,4})/i);
  if (m) return String(Number(m[1]));
  const slugMatch = normalized.match(/[-_/](?:ep|episode|e)[-_]?(\d{1,4})(?:[-_/]|$)/i);
  if (slugMatch) return String(Number(slugMatch[1]));
  const trailing = normalized.match(/\s(\d{1,3})$/);
  return trailing ? String(Number(trailing[1])) : undefined;
}

function cleanCanonicalUrlForDedupe(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    u.hash = '';
    for (const p of ['utm_source', 'utm_medium', 'utm_campaign', 'ref', 'fbclid']) {
      u.searchParams.delete(p);
    }
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}${u.search}`.toLowerCase();
  } catch {
    return rawUrl.replace(/\/+$/, '').toLowerCase();
  }
}

export function buildMediaDedupeKeys(
  item: Pick<MediaItem, 'title' | 'type' | 'url' | 'episodeNumber'>,
): string[] {
  const keys: string[] = [];
  if (item.url) {
    keys.push(`url:${cleanCanonicalUrlForDedupe(item.url)}`);
    try {
      const u = new URL(item.url);
      const rawSlug = u.pathname.replace(/\/+$/, '').split('/').pop() || '';
      const decodedSlug = decodeURIComponent(rawSlug).toLowerCase().trim();
      if (decodedSlug && decodedSlug.length > 3 && !/^(index|home|watch|view|post|page)$/i.test(decodedSlug)) {
        keys.push(`slug:${item.type}:${decodedSlug}`);
        if (item.type !== 'episode') {
          keys.push(`workslug:${decodedSlug}`);
        }
        const normSlug = normalizeArabicTurkishTitle(decodedSlug.replace(/[-_]+/g, ' '));
        if (normSlug.length >= 3 && item.type !== 'episode') {
          keys.push(`work:${normSlug}`);
        }
      }
    } catch {
      // Ignore non-URL schemes
    }
  }

  const norm = normalizeArabicTurkishTitle(item.title || '');
  if (norm.length >= 2) {
    const epNum = item.episodeNumber
      ? toWesternDigits(item.episodeNumber).replace(/\D+/g, '')
      : extractEpisodeNumFromText(item.title || '');
    if (item.type === 'episode' && epNum) {
      keys.push(`ep:${norm}#${String(Number(epNum))}`);
      // Compact whitespace-free key catches compound word differences across qeseh.net vs shooflive.watch
      keys.push(`epc:${norm.replace(/\s+/g, '')}#${String(Number(epNum))}`);
    } else {
      keys.push(`title:${item.type}:${norm}`);
      if (item.type !== 'episode') {
        keys.push(`work:${norm}`);
        keys.push(`workc:${norm.replace(/\s+/g, '')}`);
      }
    }
  }
  return keys;
}

export class CatalogDeduplicator {
  private seenKeys = new Set<string>();

  constructor(seedItems: MediaItem[] = []) {
    for (const item of seedItems) {
      this.register(item);
    }
  }

  hasDuplicate(item: MediaItem): boolean {
    const keys = buildMediaDedupeKeys(item);
    return keys.some((k) => this.seenKeys.has(k));
  }

  register(item: MediaItem) {
    const keys = buildMediaDedupeKeys(item);
    for (const k of keys) {
      this.seenKeys.add(k);
    }
  }

  filterUnique(items: MediaItem[]): {unique: MediaItem[]; skippedCount: number} {
    const unique: MediaItem[] = [];
    let skippedCount = 0;
    for (const item of items) {
      if (this.hasDuplicate(item)) {
        skippedCount += 1;
        continue;
      }
      this.register(item);
      unique.push(item);
    }
    return {unique, skippedCount};
  }
}

async function fetchExternalHtml(targetUrl: string, attempts = 2): Promise<string> {
  if (!isSafeHttpUrl(targetUrl)) {
    throw new Error('رابط غير مسموح أو محجوب أمنياً');
  }
  const u = new URL(targetUrl);
  let lastErr: unknown = null;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(targetUrl, {
        redirect: 'follow',
        headers: {
          'User-Agent': FETCH_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
          'Cache-Control': 'no-cache',
          Referer: `${u.origin}/`,
        },
        signal: AbortSignal.timeout(13000),
      });
      if (res.url && !isSafeHttpUrl(res.url)) {
        throw new Error('تم حجب إعادة توجيه غير آمنة');
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const buffer = await res.arrayBuffer();
      const contentType = res.headers.get('content-type') || '';
      const charsetMatch = contentType.match(/charset=([^;\s]+)/i);
      const charset = (charsetMatch?.[1] || 'utf-8').toLowerCase();
      try {
        return new TextDecoder(charset).decode(buffer);
      } catch {
        return new TextDecoder('utf-8').decode(buffer);
      }
    } catch (err) {
      lastErr = err;
      if (attempt < attempts) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('تعذر الاتصال بالمصدر الخارجي');
}

function toAbsoluteUrl(raw: string | undefined, base: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) return '';
  try {
    const resolved = new URL(trimmed, base).toString();
    return isSafeHttpUrl(resolved) ? resolved : '';
  } catch {
    return '';
  }
}

function extractBackgroundImageUrl(styleAttr?: string): string {
  if (!styleAttr) return '';
  const m = styleAttr.match(/url\(['"]?([^'")]+)['"]?\)/i);
  return m ? m[1] : '';
}

function inferTypeFromContext(title: string, url: string, fallback: MediaType): MediaType {
  const combined = `${title} ${url}`.toLowerCase();
  if (/\/movies?\//i.test(url) || /فيلم|افلام|movie|film|filmler/i.test(combined)) return 'movie';
  if (
    /\/episode\//i.test(url) ||
    (/حلقة|الحلقة|حلقه|episode|watch|مشاهدة/i.test(combined) && /\d+/.test(combined))
  ) {
    return 'episode';
  }
  if (/\/series\//i.test(url) || /مسلسل|مسلسلات|series|dizi|diziler/i.test(combined)) return 'series';
  return fallback;
}

function pickFirstFromSrcset(srcset?: string): string {
  if (!srcset) return '';
  const candidates = srcset
    .split(',')
    .map((part) => part.trim().split(/\s+/)[0])
    .filter(Boolean);
  return candidates[candidates.length - 1] || candidates[0] || '';
}

function extractCardPoster(el: cheerio.Cheerio<any>, pageUrl: string): string {
  const img = el.find('img').first();
  const bgNode = el.find('[data-img], [data-bg], [data-src], [style*="background"]').first();
  const rawPoster =
    el.attr('data-img') ||
    el.attr('data-bg') ||
    bgNode.attr('data-img') ||
    bgNode.attr('data-bg') ||
    img.attr('data-img') ||
    img.attr('data-src') ||
    img.attr('data-lazy-src') ||
    img.attr('data-original') ||
    img.attr('data-echo') ||
    pickFirstFromSrcset(img.attr('data-srcset') || img.attr('srcset')) ||
    img.attr('src') ||
    extractBackgroundImageUrl(el.attr('style') || bgNode.attr('style'));
  return toAbsoluteUrl(rawPoster, pageUrl);
}

function findNextPageUrl(html: string, currentUrl: string, origin: string): string | null {
  const $ = cheerio.load(html);
  const candidate =
    $('link[rel="next"]').attr('href') ||
    $('a[rel="next"]').attr('href') ||
    $('.pagination a.next, .nav-links a.next, .wp-pagenavi a.nextpostslink, a.next.page-numbers, ul.page-numbers a.next')
      .first()
      .attr('href') ||
    '';
  const resolved = toAbsoluteUrl(candidate, currentUrl);
  if (!resolved || !resolved.startsWith(origin) || resolved === currentUrl) return null;
  return resolved;
}

export function parseMediaCardsFromHtml(
  html: string,
  pageUrl: string,
  sourceId: string,
  sourceName: string,
  fallbackType: MediaType = 'series',
): MediaItem[] {
  const $ = cheerio.load(html);
  const items: MediaItem[] = [];
  const seenUrls = new Set<string>();
  const origin = new URL(pageUrl).origin;

  // Ordered to match shooflive.watch (WP shoof theme) and general Arabic streaming CMS structures
  const candidateSelectors = [
    '.post',
    '.postEp',
    '.block-post',
    '.posterThumb',
    '.poster.img-cnt',
    '.smallPoster',
    '.thumb',
    'article',
    '.MovieItem',
    '.Block--Item',
    '.BlockItem',
    '.GridItem',
    '.item',
    '.film-item',
    '.series-item',
    '.card',
    '.box-item',
    '.col-6 a[href]',
    '.grid a[href]',
  ];

  const extractCard = (el: cheerio.Cheerio<any>) => {
    const anchor = el.is('a') ? el : el.find('a[href]').first();
    const rawHref = anchor.attr('href') || '';
    const url = toAbsoluteUrl(rawHref, pageUrl);
    if (!url || !url.startsWith(origin)) return;
    if (
      url === pageUrl ||
      url === origin ||
      url === `${origin}/` ||
      /\/(login|register|wp-admin|wp-login|contact|privacy|terms|tag|author|category\/?$)/i.test(url) ||
      /\/page\/\d+\/?$/i.test(url)
    ) {
      return;
    }
    if (seenUrls.has(url)) return;

    const poster = extractCardPoster(el, pageUrl);
    if (!poster) return;

    const img = el.find('img').first();
    const rawTitle =
      el.find('.title, .Title, .movie-title, .entry-title, .post-title, h1, h2, h3, h4').first().text().trim() ||
      anchor.attr('title')?.trim() ||
      el.attr('title')?.trim() ||
      img.attr('alt')?.trim() ||
      anchor.text().trim();

    const title = rawTitle.replace(/\s+/g, ' ').trim();
    if (!title || title.length < 3 || title.length > 220) return;
    if (/^(الرئيسية|تسجيل|دخول|بحث|المزيد|التالي|السابق|contact|home)$/i.test(title)) return;

    seenUrls.add(url);
    const type = inferTypeFromContext(title, url, fallbackType);
    const episodeNumber = type === 'episode' ? extractEpisodeNumFromText(`${title} ${url}`) : undefined;

    items.push({
      id: Buffer.from(url).toString('base64url'),
      title,
      url,
      poster,
      widePoster: /-large(\.\w+)$/i.test(poster) ? poster : undefined,
      type,
      ...(episodeNumber ? {episodeNumber} : {}),
      sourceId,
      sourceName: 'ميمي',
    });
  };

  for (const selector of candidateSelectors) {
    $(selector).each((_, node) => {
      if (items.length >= 100) return false;
      extractCard($(node));
    });
    if (items.length >= 30) break;
  }

  return items;
}

function guessSectionTargetType(
  title: string,
  url: string,
): ExternalSourceSection['targetType'] {
  const combined = `${title} ${url}`.toLowerCase();
  if (/فيلم|أفلام|افلام|movie|film/i.test(combined)) return 'movies';
  if (/حلقات|جديد|احدث|أحدث|latest|episode/i.test(combined)) return 'latest';
  if (/مسلسلات|مسلسل|series|dizi/i.test(combined)) return 'series';
  return 'section';
}

export async function inspectExternalSource(rawBaseUrl: string): Promise<{
  name: string;
  baseUrl: string;
  sections: ExternalSourceSection[];
  previewItems: MediaItem[];
}> {
  if (!isSafeHttpUrl(rawBaseUrl)) {
    throw new Error('الرابط غير صالح أو غير مسموح');
  }
  const parsed = new URL(rawBaseUrl);
  const origin = parsed.origin;

  // Return full pre-verified 14-section taxonomy for shooflive.watch / shooflive.vip immediately with live preview
  if (/shooflive\.(watch|vip)$/i.test(parsed.hostname)) {
    let previewItems: MediaItem[] = [];
    try {
      const html = await fetchExternalHtml('https://shooflive.vip/');
      previewItems = parseMediaCardsFromHtml(html, 'https://shooflive.vip', SHOOFLIVE_PRESET_SOURCE.id, SHOOFLIVE_PRESET_SOURCE.name, 'series').slice(0, 20);
    } catch {
      // Allow adding even if homepage temporarily throttles
    }
    return {
      name: SHOOFLIVE_PRESET_SOURCE.name,
      baseUrl: 'https://shooflive.vip',
      sections: SHOOFLIVE_PRESET_SOURCE.sections,
      previewItems,
    };
  }

  const html = await fetchExternalHtml(origin);
  const $ = cheerio.load(html);

  const siteTitle =
    $('meta[property="og:site_name"]').attr('content')?.trim() ||
    $('title').first().text().split(/[|\-–]/)[0]?.trim() ||
    parsed.hostname;

  const discoveredSections: ExternalSourceSection[] = [];
  const seenSecUrls = new Set<string>();

  $('nav a[href], header a[href], .menu a[href], .categories a[href], .navbar a[href]').each(
    (_, node) => {
      if (discoveredSections.length >= 20) return false;
      const a = $(node);
      const href = toAbsoluteUrl(a.attr('href'), origin);
      const title = a.text().replace(/\s+/g, ' ').trim();
      if (!href || !href.startsWith(origin) || seenSecUrls.has(href)) return;
      if (href === origin || href === `${origin}/`) return;
      if (!title || title.length < 2 || title.length > 60) return;
      if (/تسجيل|دخول|تواصل|سياسة|اتصل|login|contact|privacy/i.test(title)) return;

      seenSecUrls.add(href);
      discoveredSections.push({
        id: `sec_${discoveredSections.length + 1}_${Buffer.from(href).toString('base64url').slice(0, 8)}`,
        title,
        url: href,
        targetType: guessSectionTargetType(title, href),
        enabled: true,
      });
    },
  );

  if (discoveredSections.length === 0) {
    discoveredSections.push({
      id: 'sec_home',
      title: `مختارات ${siteTitle}`,
      url: origin,
      targetType: 'section',
      enabled: true,
    });
  }

  const previewItems = parseMediaCardsFromHtml(html, origin, 'preview', siteTitle, 'series').slice(0, 20);

  return {
    name: siteTitle,
    baseUrl: origin,
    sections: discoveredSections,
    previewItems,
  };
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let index = 0;
  const workers = Array.from({length: Math.min(limit, items.length)}, async () => {
    while (index < items.length) {
      const current = items[index++];
      await worker(current);
    }
  });
  await Promise.all(workers);
}

export async function collectExternalSourcesCatalog(dedupe: CatalogDeduplicator): Promise<{
  latestEpisodes: MediaItem[];
  movies: MediaItem[];
  allSeries: MediaItem[];
  customSections: CustomSectionCatalog[];
}> {
  // shooflive.vip is now the primary source — only crawl *additional* external sources here to avoid duplicate traffic
  const sources = getExternalSources().filter((s) => {
    if (!s.enabled) return false;
    try {
      const host = new URL(s.baseUrl).hostname.toLowerCase();
      return !/(?:shooflive\.vip|shooflive\.watch)$/i.test(host);
    } catch {
      return false;
    }
  });
  const latestEpisodes: MediaItem[] = [];
  const movies: MediaItem[] = [];
  const allSeries: MediaItem[] = [];
  const customSections: CustomSectionCatalog[] = [];

  if (sources.length === 0) {
    return {latestEpisodes, movies, allSeries, customSections};
  }

  await Promise.all(
    sources.map(async (src: ExternalSourceConfig) => {
      const enabledSections = src.sections.filter((s) => s.enabled).slice(0, 20);
      let totalImported = 0;
      let totalSkipped = 0;
      const sectionResults: Array<{sec: ExternalSourceSection; items: MediaItem[]}> = [];

      // Fetch all enabled sections concurrently (max 3 in parallel) so all 13 shooflive categories stay fast
      await runWithConcurrency(enabledSections, 3, async (sec) => {
        try {
          const fallbackType: MediaType =
            sec.targetType === 'movies'
              ? 'movie'
              : sec.targetType === 'latest'
                ? 'episode'
                : 'series';
          const origin = new URL(sec.url).origin;
          const htmlPage1 = await fetchExternalHtml(sec.url, 2);
          const collectedRaw: MediaItem[] = parseMediaCardsFromHtml(
            htmlPage1,
            sec.url,
            src.id,
            src.name,
            fallbackType,
          );

          // Automatically crawl page 2 when available for deep catalog parity with primary source
          const nextUrl = findNextPageUrl(htmlPage1, sec.url, origin);
          if (nextUrl && collectedRaw.length >= 6) {
            try {
              const htmlPage2 = await fetchExternalHtml(nextUrl, 1);
              const page2Items = parseMediaCardsFromHtml(
                htmlPage2,
                nextUrl,
                src.id,
                src.name,
                fallbackType,
              );
              collectedRaw.push(...page2Items);
            } catch {
              // Optional page 2
            }
          }

          sectionResults.push({sec, items: collectedRaw});
        } catch {
          // Skip unavailable section cleanly
        }
      });

      // Deduplicate sequentially across all primary + external items to guarantee zero duplicates
      for (const {sec, items: collectedRaw} of sectionResults) {
        const {unique, skippedCount} = dedupe.filterUnique(collectedRaw);
        totalImported += unique.length;
        totalSkipped += skippedCount;

        if (unique.length === 0) continue;

        for (const item of unique) {
          if (item.type === 'movie') {
            movies.push(item);
          } else if (item.type === 'episode') {
            latestEpisodes.push(item);
          } else {
            allSeries.push(item);
          }
        }

        const sectionTitle =
          /انمي|كرتون|animation/i.test(`${sec.title} ${sec.url}`) ? 'أطفال وأنمي' : sec.title;
        const sectionSubtitle =
          sec.targetType === 'movies'
            ? 'أحدث الأفلام المختارة بجودة عالية'
            : sec.targetType === 'latest'
              ? 'أحدث الحلقات المضافة تلقائياً'
              : 'مختارات مرتبة بدون تكرار';
        customSections.push({
          id: `${src.id}_${sec.id}`,
          title: sectionTitle,
          subtitle: sectionSubtitle,
          items: unique.slice(0, 40),
        });
      }

      updateExternalSourceSyncStats(src.id, {
        importedCount: totalImported,
        skippedDuplicates: totalSkipped,
      });
    }),
  );

  return {latestEpisodes, movies, allSeries, customSections};
}

export function isRegisteredExternalSourceUrl(rawUrl: string): boolean {
  if (!isSafeHttpUrl(rawUrl)) return false;
  try {
    const targetHost = new URL(rawUrl).hostname.toLowerCase();
    return getExternalSources().some((src) => {
      if (!src.enabled) return false;
      try {
        return new URL(src.baseUrl).hostname.toLowerCase() === targetHost;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

export async function scrapeExternalSeriesDetail(seriesUrl: string): Promise<SeriesDetail> {
  const html = await fetchExternalHtml(seriesUrl);
  const $ = cheerio.load(html);
  const origin = new URL(seriesUrl).origin;

  const title = sanitizeBrandText(
    $('h1').first().text().replace(/\s+/g, ' ').trim() ||
      $('meta[property="og:title"]').attr('content')?.trim() ||
      'مسلسل',
  );
  const cover =
    toAbsoluteUrl($('meta[property="og:image"]').attr('content'), seriesUrl) ||
    extractCardPoster($('.poster, .cover, .single-poster, article').first(), seriesUrl);
  const story = sanitizeBrandText(
    $('meta[property="og:description"]').attr('content')?.trim() ||
      $('.story, .description, .entry-content p, .sinopsis, .plot').first().text().trim() ||
      '',
  );

  const cast: string[] = [];
  $('.cast a, .actors a, .stars a, [itemprop="actor"]').each((_, node) => {
    const actor = $(node).text().replace(/\s+/g, ' ').trim();
    if (actor && actor.length > 1 && actor.length < 50 && !cast.includes(actor)) {
      cast.push(actor);
    }
  });

  const episodes: MediaItem[] = [];
  const seen = new Set<string>();

  const registerEpisode = (href: string, text: string, epPoster: string) => {
    if (!href || !href.startsWith(origin) || seen.has(href) || href === seriesUrl) return;
    if (!/\/episode\/|حلقة|حلقه|episode|ep/i.test(`${text} ${href}`)) return;
    seen.add(href);
    const epNum = extractEpisodeNumFromText(`${text} ${href}`);
    episodes.push({
      id: Buffer.from(href).toString('base64url'),
      title: text || `الحلقة ${epNum || episodes.length + 1}`,
      url: href,
      poster: epPoster || cover,
      type: 'episode',
      ...(epNum ? {episodeNumber: epNum} : {}),
    });
  };

  $('.postEp, .block-post, .posterThumb, .episode, .ep-item, .episodes-list li, article').each((_, node) => {
    const el = $(node);
    const a = el.is('a') ? el : el.find('a[href]').first();
    const href = toAbsoluteUrl(a.attr('href'), seriesUrl);
    const text =
      el.find('.title, .Title, h2, h3, h4').first().text().replace(/\s+/g, ' ').trim() ||
      a.attr('title')?.trim() ||
      a.text().replace(/\s+/g, ' ').trim();
    const epPoster = extractCardPoster(el, seriesUrl) || cover;
    registerEpisode(href, text, epPoster);
  });

  $('a[href]').each((_, node) => {
    const a = $(node);
    const href = toAbsoluteUrl(a.attr('href'), seriesUrl);
    const text = a.text().replace(/\s+/g, ' ').trim();
    registerEpisode(href, text, cover);
  });

  const grouped = groupEpisodesBySeason(episodes, title);

  return {
    title,
    url: seriesUrl,
    cover,
    story,
    cast: cast.slice(0, 12),
    episodes: grouped.orderedEpisodes,
    seasons: grouped.seasons,
  };
}

export interface ExtractedExternalStream {
  name: string;
  label: string;
  url: string;
  mode: 'hls' | 'mp4' | 'iframe';
  referer?: string;
  quality?: string;
}

/**
 * Safe, zero-eval unpacker for Dean Edwards Packer (`eval(function(p,a,c,k,e,d){...})`).
 */
function unpackDeanEdwardsPacker(html: string): string[] {
  const unpacked: string[] = [];
  const rx = /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\(\s*'((?:\\'|[^'])*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:\\'|[^'])*)'\.split\('\|'\)/gi;
  let match: RegExpExecArray | null;
  while ((match = rx.exec(html)) !== null) {
    try {
      let payload = match[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
      const radix = Math.max(2, Math.min(36, Number(match[2]) || 36));
      let count = Number(match[3]) || 0;
      const dict = match[4].replace(/\\'/g, "'").split('|');
      const encodeBase = (n: number): string => {
        if (radix <= 36) return n.toString(radix);
        return n.toString(36);
      };
      const lookup = new Map<string, string>();
      while (count-- > 0) {
        const key = encodeBase(count);
        const val = dict[count];
        if (val) lookup.set(key, val);
      }
      payload = payload.replace(/\b[0-9a-zA-Z]+\b/g, (word) => lookup.get(word) || word);
      if (payload.length > 0) unpacked.push(payload);
    } catch {
      // Skip malformed packed block cleanly
    }
  }
  return unpacked;
}

function extractDirectStreamsFromText(
  text: string,
  baseName: string,
  referer: string,
): ExtractedExternalStream[] {
  const found: ExtractedExternalStream[] = [];
  const seen = new Set<string>();

  const pushDirect = (rawUrl: string, mode: 'hls' | 'mp4', quality?: string) => {
    const clean = sanitizeEmbedUrl(rawUrl.replace(/\\\//g, '/'));
    if (!clean || isAdOrTrackerUrl(clean) || seen.has(clean)) return;
    if (/\.(vtt|srt|jpg|jpeg|png|webp|gif|svg|css|js)(\?|$)/i.test(clean)) return;
    seen.add(clean);
    found.push({
      name: `${baseName}-${mode}-${found.length + 1}`,
      label: quality ? `بث مباشر ${quality}` : mode === 'hls' ? 'بث مباشر HD' : 'بث مباشر MP4',
      url: clean,
      mode,
      referer,
      quality,
    });
  };

  // Match JWPlayer-style `sources: [{file:"...", label:"480p"}]`
  const sourceObjRx = /file\s*:\s*["']([^"']+\.(?:m3u8|mp4)[^"']*)["'](?:\s*,\s*label\s*:\s*["']([^"']+)["'])?/gi;
  let m: RegExpExecArray | null;
  while ((m = sourceObjRx.exec(text)) !== null) {
    const u = m[1];
    const lbl = m[2];
    const mode: 'hls' | 'mp4' = /\.m3u8/i.test(u) ? 'hls' : 'mp4';
    pushDirect(u, mode, lbl);
  }

  // General raw HLS/MP4 regex fallback (skipping ad domains)
  const hlsMatches = text.match(/https?:\/\/[^"'\s<>\\]+\.m3u8(?:\?[^"'\s<>\\]*)?/gi) || [];
  for (const hlsUrl of hlsMatches.slice(0, 6)) {
    pushDirect(hlsUrl, 'hls');
  }
  const mp4Matches = text.match(/https?:\/\/[^"'\s<>\\]+\.mp4(?:\?[^"'\s<>\\]*)?/gi) || [];
  for (const mp4Url of mp4Matches.slice(0, 6)) {
    pushDirect(mp4Url, 'mp4');
  }

  return found;
}

async function fetchTextWithReferer(url: string, referer: string, timeoutMs = 8500): Promise<{html: string; finalUrl: string; status: number}> {
  if (!isSafeHttpUrl(url)) {
    throw new Error('Blocked unsafe URL');
  }
  const res = await fetch(url, {
    redirect: 'follow',
    headers: {
      'User-Agent': FETCH_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
      Referer: isSafeHttpUrl(referer) ? referer : new URL(url).origin + '/',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.url && !isSafeHttpUrl(res.url)) {
    throw new Error('Blocked unsafe redirect');
  }
  const html = await res.text();
  return {html, finalUrl: res.url || url, status: res.status};
}

async function resolveEmbedHostToDirectStreams(
  embedUrl: string,
  hostLabel: string,
  referer: string,
): Promise<ExtractedExternalStream[]> {
  const cleanUrl = sanitizeEmbedUrl(embedUrl);
  if (!cleanUrl || isAdOrTrackerUrl(cleanUrl)) return [];
  const safeBaseName = (hostLabel || 'srv').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20) || 'srv';

  try {
    const {html, finalUrl, status} = await fetchTextWithReferer(cleanUrl, referer, 8000);
    if (status >= 400 || /ddos-guard|cf-browser-verification|just a moment/i.test(html)) {
      return [];
    }

    const hostOrigin = `${new URL(finalUrl).origin}/`;
    const unpackedBlocks = unpackDeanEdwardsPacker(html);
    const combinedText = [html, ...unpackedBlocks].join('\n');

    // 1. Check direct HLS/MP4 URLs first (100% ad-free, native HTML5/HLS playback, zero sandbox issues!)
    const direct = extractDirectStreamsFromText(combinedText, safeBaseName, hostOrigin);
    if (direct.length > 0) {
      return direct;
    }

    // 2. VK video_ext JSON fallback (`"hls":"..."` or `"url720":"..."` escaped)
    if (/vk\.com|vkvideo\.ru/i.test(finalUrl)) {
      const normalizedVk = combinedText.replace(/\\\//g, '/').replace(/\\u0026/g, '&');
      const vkDirect = extractDirectStreamsFromText(normalizedVk, 'vk', hostOrigin);
      if (vkDirect.length > 0) return vkDirect;
    }

    // 3. Only keep iframe fallback if it does NOT have an anti-sandbox trap ("Disable sandbox to play the video")
    if (!hasAntiSandboxTrap(html) && !/shooof\.online\/play\//i.test(cleanUrl)) {
      return [
        {
          name: `${safeBaseName}-iframe`,
          label: `مشغل محمي`,
          url: cleanUrl,
          mode: 'iframe',
          referer: hostOrigin,
        },
      ];
    }

    return [];
  } catch {
    return [];
  }
}

async function unwrapShoofPlayerWrapper(wrapperUrl: string, parentOrigin: string): Promise<ExtractedExternalStream[]> {
  try {
    const {html, finalUrl, status} = await fetchTextWithReferer(wrapperUrl, parentOrigin, 9000);
    if (status >= 400) return [];
    const wrapperOrigin = `${new URL(finalUrl).origin}/`;

    const serverCandidates: Array<{name: string; src: string}> = [];
    const jsonMatch = html.match(/<script[^>]*id=["']sp-data["'][^>]*>([\s\S]*?)<\/script>/i);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[1]) as {
          servers?: Array<{name?: string; src?: string; url?: string}>;
        };
        for (const s of parsed.servers || []) {
          const candidate = toAbsoluteUrl(s.src || s.url, finalUrl);
          if (candidate && !/shooof\.online\/play\//i.test(candidate)) {
            serverCandidates.push({name: s.name || `srv-${serverCandidates.length + 1}`, src: candidate});
          }
        }
      } catch {
        // Fallback to HTML iframe scanning
      }
    }

    if (serverCandidates.length === 0) {
      const $ = cheerio.load(html);
      $('noscript iframe[src], iframe[src]').each((_, node) => {
        const src = toAbsoluteUrl($(node).attr('src'), finalUrl);
        if (src && !/shooof\.online\/play\//i.test(src)) {
          serverCandidates.push({name: `srv-${serverCandidates.length + 1}`, src});
        }
      });
    }

    if (serverCandidates.length === 0) {
      return extractDirectStreamsFromText(html, 'ext', wrapperOrigin);
    }

    // Resolve ALL underlying embed hosts in parallel (AnaFast, MP4Plus, VidSpeed, Vk, etc.)
    const settled = await Promise.allSettled(
      serverCandidates.slice(0, 8).map((c) => resolveEmbedHostToDirectStreams(c.src, c.name, wrapperOrigin)),
    );

    const out: ExtractedExternalStream[] = [];
    for (const r of settled) {
      if (r.status === 'fulfilled' && r.value.length > 0) {
        out.push(...r.value);
      }
    }

    // Prefer native HLS/MP4 streams cleanly over any iframe fallback
    return filterAndPrioritizeStreams(out);
  } catch {
    return [];
  }
}

export async function scrapeExternalWatchEmbeds(watchUrl: string): Promise<{
  title: string;
  poster: string;
  story: string;
  streams: ExtractedExternalStream[];
}> {
  const rawHtml = await fetchExternalHtml(watchUrl);
  const cleanedHtml = stripAdMarkupFromHtml(rawHtml);
  const $ = cheerio.load(cleanedHtml);
  const watchOrigin = `${new URL(watchUrl).origin}/`;

  const title = sanitizeBrandText(
    $('h1').first().text().trim() ||
      $('meta[property="og:title"]').attr('content')?.trim() ||
      'مشاهدة',
  );
  const poster =
    toAbsoluteUrl($('meta[property="og:image"]').attr('content'), watchUrl) ||
    toAbsoluteUrl($('video').attr('poster'), watchUrl);
  const story = sanitizeBrandText(
    $('meta[property="og:description"]').attr('content')?.trim() ||
      $('.story, .description, .entry-content p').first().text().trim() ||
      '',
  );

  const collectedCandidates: ExtractedExternalStream[] = [];
  const seenCandidateUrls = new Set<string>();

  const pushCandidate = (rawUrl: string, label: string, forcedMode?: 'hls' | 'mp4' | 'iframe') => {
    const abs = toAbsoluteUrl(rawUrl, watchUrl);
    const clean = sanitizeEmbedUrl(abs);
    if (!clean || isAdOrTrackerUrl(clean) || seenCandidateUrls.has(clean)) return;
    seenCandidateUrls.add(clean);
    const mode: 'hls' | 'mp4' | 'iframe' =
      forcedMode ||
      (/\.m3u8/i.test(clean) ? 'hls' : /\.mp4/i.test(clean) ? 'mp4' : 'iframe');
    collectedCandidates.push({
      name: `ext-${collectedCandidates.length + 1}`,
      label: label.replace(/\s+/g, ' ').trim() || `سيرفر ميمي ${collectedCandidates.length + 1}`,
      url: clean,
      mode,
      referer: watchOrigin,
    });
  };

  $('video source[src], video[src]').each((_, node) => {
    const src = $(node).attr('src') || '';
    if (src) pushCandidate(src, 'بث مباشر Direct');
  });

  $('[data-embed], [data-url], [data-src], [data-server], [data-link], [data-video]').each((_, node) => {
    const el = $(node);
    const candidate =
      el.attr('data-embed') ||
      el.attr('data-url') ||
      el.attr('data-src') ||
      el.attr('data-server') ||
      el.attr('data-link') ||
      el.attr('data-video') ||
      '';
    if (candidate.startsWith('http') || candidate.startsWith('//')) {
      // Skip poster/cover images mistakenly stored in data-src
      if (!/\.(webp|jpg|jpeg|png|gif|svg)(\?|$)/i.test(candidate)) {
        pushCandidate(candidate, el.text().trim() || `سيرفر ${collectedCandidates.length + 1}`);
      }
    }
  });

  $('iframe[src], iframe[data-src]').each((_, node) => {
    const src = $(node).attr('src') || $(node).attr('data-src') || '';
    if (src) pushCandidate(src, `مشغل مدمج ${collectedCandidates.length + 1}`, 'iframe');
  });

  // Regex fallback for raw HLS/MP4 URLs directly inside page HTML
  const unpackedPage = unpackDeanEdwardsPacker(rawHtml);
  const directPageStreams = extractDirectStreamsFromText([cleanedHtml, ...unpackedPage].join('\n'), 'ext', watchOrigin);
  for (const d of directPageStreams) {
    if (!seenCandidateUrls.has(d.url)) {
      seenCandidateUrls.add(d.url);
      collectedCandidates.push(d);
    }
  }

  // Deep unwrap iframe candidates (especially shooof.online/play/... multi-server wrappers + AnaFast/MP4Plus/VidSpeed/Vk)
  const finalStreams: ExtractedExternalStream[] = [];
  const iframeCandidates = collectedCandidates.filter((c) => c.mode === 'iframe');
  for (const c of collectedCandidates) {
    if (c.mode !== 'iframe') finalStreams.push(c);
  }

  if (iframeCandidates.length > 0) {
    const unwrappedSettled = await Promise.allSettled(
      iframeCandidates.slice(0, 6).map((c) => {
        if (/shooof\.online\/play\/|\/play\//i.test(c.url)) {
          return unwrapShoofPlayerWrapper(c.url, watchOrigin);
        }
        return resolveEmbedHostToDirectStreams(c.url, c.name, watchOrigin);
      }),
    );

    for (const r of unwrappedSettled) {
      if (r.status === 'fulfilled' && r.value.length > 0) {
        finalStreams.push(...r.value);
      }
    }
  }

  // Ad-free filter + sort direct native HLS -> MP4 ahead of safe non-trapped iframes
  const streams = filterAndPrioritizeStreams(finalStreams);

  return {title, poster, story, streams};
}

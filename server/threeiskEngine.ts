import * as cheerio from 'cheerio';
import type {
  CastMember,
  CustomSectionCatalog,
  MediaItem,
  MediaType,
  ResolvedStream,
  SeriesDetail,
  WatchDetail,
  WatchServer,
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
import {isServerKnownOffline, registerObservedStream} from './serverMonitor.ts';

/**
 * Primary 3iskk.xyz / 3isko.com source engine & multi-server extraction pipeline.
 * Canonical live domain: https://3isko.com (https://3iskk.xyz/ 301-redirects here).
 */
export const THREEISK_PRIMARY_ORIGIN = 'https://3isko.com';
export const THREEISK_ENTRY_URL = 'https://3iskk.xyz/';
export const THREEISK_HOSTS = new Set([
  '3isko.com',
  'www.3isko.com',
  '3iskk.xyz',
  'www.3iskk.xyz',
  '3ashiq.com',
  'www.3ashiq.com',
]);

export const THREEISK_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface ThreeiskCategoryDef {
  id: string;
  title: string;
  shortLabel: string;
  subtitle: string;
  path: string;
  targetType: 'series' | 'movies' | 'latest';
  pages?: number;
  isAll?: boolean;
}

/**
 * Live-verified HTTP 200 taxonomy on https://3isko.com (redirected from https://3iskk.xyz/)
 */
export const THREEISK_CATEGORIES: ThreeiskCategoryDef[] = [
  {id: 'ti_all_series', title: 'جميع المسلسلات التركية', shortLabel: 'الكل', subtitle: 'أحدث المسلسلات التركية المترجمة بجودة عالية', path: '/genre/all-series-178/', targetType: 'series', pages: 2, isAll: true},
  {id: 'ti_dubbed_series', title: 'مسلسلات مدبلجة', shortLabel: 'مدبلجة', subtitle: 'أبرز المسلسلات التركية المدبلجة للعربية', path: '/genre/series-mudablij-121/', targetType: 'series', pages: 2},
  {id: 'ti_drama_series', title: 'دراما تركية', shortLabel: 'دراما', subtitle: 'أقوى الأعمال الدرامية الاجتماعية والتاريخية', path: '/genre/adrama-5/', targetType: 'series', pages: 1},
  {id: 'ti_comedy_series', title: 'مسلسلات كوميدية', shortLabel: 'كوميديا', subtitle: 'مختارات الكوميديا التركية الخفيفة', path: '/genre/comedy/', targetType: 'series', pages: 1},
  {id: 'ti_action_series', title: 'أكشن وحركة', shortLabel: 'أكشن', subtitle: 'أحدث مسلسلات الأكشن والإثارة والمغامرة', path: '/genre/%d8%ad%d8%b1%d9%83%d8%a9/', targetType: 'series', pages: 1},
  {id: 'ti_family_series', title: 'مسلسلات عائلية', shortLabel: 'عائلية', subtitle: 'حكايات دافئة مناسبة لجميع أفراد العائلة', path: '/genre/%d8%b9%d8%a7%d8%a6%d9%84%d9%8a/', targetType: 'series', pages: 1},
  {id: 'ti_adventure_series', title: 'مغامرة وتشويق', shortLabel: 'مغامرة', subtitle: 'أعمال المغامرة والإثارة المشوقة', path: '/genre/%d9%85%d8%ba%d8%a7%d9%85%d8%b1%d8%a9/', targetType: 'series', pages: 1},
  {id: 'ti_all_movies', title: 'أفلام تركية', shortLabel: 'الكل', subtitle: 'أحدث الأفلام التركية المترجمة والمدبلجة بجودة HD', path: '/w-mvs/', targetType: 'movies', pages: 2, isAll: true},
];

export const THREEISK_ALL_SECTIONS: ThreeiskCategoryDef[] = [
  {id: 'ti_all_episodes', title: 'أحدث الحلقات', shortLabel: 'الحلقات', subtitle: 'أحدث الحلقات التركية المضافة يومياً من المصدر', path: '/w-hlqat/', targetType: 'latest', pages: 2, isAll: true},
  ...THREEISK_CATEGORIES,
];

const LEGACY_SECTION_ALIAS: Record<string, string> = {
  sl_all_episodes: 'ti_all_episodes',
  sl_all_series: 'ti_all_series',
  sl_turkish_series: 'ti_all_series',
  sl_dubbed_series: 'ti_dubbed_series',
  sl_all_movies: 'ti_all_movies',
  sl_turkish_movies: 'ti_all_movies',
  ti_movies: 'ti_all_movies',
};

export function getThreeiskSectionById(id: string): ThreeiskCategoryDef | undefined {
  const mapped = LEGACY_SECTION_ALIAS[id] || id;
  return THREEISK_ALL_SECTIONS.find((s) => s.id === mapped);
}

// Short-lived cache for signed ukrcdn.club playback URLs (g / token expire over time)
const UKRCDN_PLAYBACK_CACHE = new Map<string, {url: string; expiresAt: number}>();
const MAX_UKRCDN_CACHE = 300;
const EMBED_HTML_CACHE = new Map<string, {html: string; finalUrl: string; status: number; expiresAt: number}>();
const MAX_EMBED_HTML_CACHE = 200;
const EMBED_HTML_TTL_MS = 45_000;

export function isThreeiskUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return (
      (u.protocol === 'https:' || u.protocol === 'http:') &&
      THREEISK_HOSTS.has(u.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export function normalizeToThreeiskUrl(href?: string, base = THREEISK_PRIMARY_ORIGIN): string {
  if (!href) return '';
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) return '';
  try {
    const resolved = new URL(trimmed, base);
    if (THREEISK_HOSTS.has(resolved.hostname.toLowerCase())) {
      resolved.protocol = 'https:';
      resolved.hostname = '3isko.com';
    }
    return resolved.toString();
  } catch {
    return '';
  }
}

export function stripSeeSuffix(url: string): string {
  return url.replace(/\/see\/?$/i, '/');
}

export function canonicalThreeiskUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const normHost = THREEISK_HOSTS.has(host) ? '3isko.com' : host;
    const cleanPath = u.pathname
      .replace(/\/see\/?$/i, '')
      .replace(/\/+$/, '');
    return `${u.protocol}//${normHost}${cleanPath}${u.search}`.toLowerCase();
  } catch {
    return rawUrl.replace(/\/+$/, '').toLowerCase();
  }
}

export function isSafePublicMediaUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^fc00:/i.test(host) ||
      /^fe80:/i.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function toWesternDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function extractEpisodeNumberFromAny(text: string): string | undefined {
  const normalized = toWesternDigits(text);
  const slugEp = normalized.match(/episode[-_]?(\d{1,4})(?:[-_/]|$)/i);
  if (slugEp) return String(Number(slugEp[1]));
  const arOrEn = normalized.match(/(?:الحلقة|الحلقه|حلقة|حلقه|ep\.?)\s*(\d{1,4})/i);
  if (arOrEn) return String(Number(arOrEn[1]));
  const sxe = normalized.match(/(?:s\d{1,2}e|[-_/]ep[-_]?|[-_/]e)(\d{1,4})(?:[-_/]|$)/i);
  if (sxe) return String(Number(sxe[1]));
  return undefined;
}

export function extractSeriesSlugFromEpisodeUrl(url: string): string {
  try {
    const pathname = decodeURIComponent(new URL(url).pathname).toLowerCase();
    const m = pathname.match(/\/watch\/episodes\/([^/]+?)(?:-season-\d+)?-episode-\d+/i);
    if (m?.[1]) return m[1].replace(/\/+$/, '');
    const m2 = pathname.match(/\/watch\/tvshows\/([^/]+)/i);
    if (m2?.[1]) return m2[1].replace(/\/+$/, '');
  } catch {
    // Ignore invalid URL
  }
  return '';
}

export function inferThreeiskType(url: string, title = '', fallback: MediaType = 'series'): MediaType {
  const lowerUrl = url.toLowerCase();
  if (/\/watch\/movies?\//i.test(lowerUrl) || /\/movies?\//i.test(lowerUrl)) return 'movie';
  if (/\/watch\/episodes?\//i.test(lowerUrl) || /\/episodes?\//i.test(lowerUrl)) return 'episode';
  if (/\/watch\/tvshows?\//i.test(lowerUrl) || /\/tvshows?\//i.test(lowerUrl) || /\/series\//i.test(lowerUrl)) {
    return 'series';
  }
  const combined = `${title} ${lowerUrl}`;
  if (/فيلم|فلم|movie|film/i.test(combined)) return 'movie';
  if (/الحلقة|حلقة|episode/i.test(combined)) return 'episode';
  return fallback;
}

/**
 * Picks the highest-resolution candidate from a responsive `srcset` attribute
 * (preferring 500w/larger JPEG/WebP over 185w thumbnails).
 */
function pickBestSrcsetCandidate(srcset?: string): string {
  if (!srcset) return '';
  let bestUrl = '';
  let bestWidth = -1;
  for (const rawPart of srcset.split(',')) {
    const tokens = rawPart.trim().split(/\s+/).filter(Boolean);
    if (!tokens[0]) continue;
    const widthMatch = tokens[1]?.match(/^(\d+)w$/i);
    const width = widthMatch ? Number(widthMatch[1]) : 0;
    if (width >= bestWidth) {
      bestWidth = width;
      bestUrl = tokens[0];
    }
  }
  return bestUrl;
}

function extractCardPoster($el: cheerio.Cheerio<any>, baseUrl: string): string {
  const picture = $el.find('picture').first();
  const img = $el.is('img') ? $el : $el.find('img').first();

  // Prefer high-res WebP or JPEG from srcset (widely supported on Web/Android/TV), falling back to <img> src
  const webpSrcset = picture.find('source[type="image/webp"]').first().attr('srcset');
  const imgSrcset = img.attr('data-srcset') || img.attr('srcset');
  const avifSrcset = picture.find('source[type="image/avif"]').first().attr('srcset');

  const raw =
    pickBestSrcsetCandidate(imgSrcset) ||
    pickBestSrcsetCandidate(webpSrcset) ||
    img.attr('data-src') ||
    img.attr('data-lazy-src') ||
    img.attr('data-original') ||
    img.attr('src') ||
    pickBestSrcsetCandidate(avifSrcset) ||
    '';

  if (!raw || raw.startsWith('data:')) return '';
  return normalizeToThreeiskUrl(raw, baseUrl);
}

export async function fetchThreeiskHtml(
  targetUrl: string,
  headers: Record<string, string> = {},
  retries = 2,
  timeoutMs = 12000,
): Promise<{html: string; finalUrl: string; status: number}> {
  const normalizedTarget = normalizeToThreeiskUrl(targetUrl);
  if (!normalizedTarget || !isSafePublicMediaUrl(normalizedTarget)) {
    throw new Error('رابط غير صالح أو غير مسموح');
  }
  const isEmbedProbe = /\/embed\/\d+\/\d+\/\d+/i.test(normalizedTarget);
  if (isEmbedProbe) {
    const cached = EMBED_HTML_CACHE.get(normalizedTarget);
    if (cached && cached.expiresAt > Date.now()) {
      return {html: cached.html, finalUrl: cached.finalUrl, status: cached.status};
    }
  }
  const u = new URL(normalizedTarget);
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(normalizedTarget, {
        redirect: 'follow',
        headers: {
          'User-Agent': THREEISK_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
          'Cache-Control': 'no-cache',
          Referer: `${u.origin}/`,
          ...headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.url && !isSafePublicMediaUrl(res.url)) {
        throw new Error('تم حجب إعادة توجيه غير آمنة');
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${normalizedTarget}`);
      }
      const html = await res.text();
      const result = {html, finalUrl: res.url || normalizedTarget, status: res.status};
      if (isEmbedProbe && html) {
        if (EMBED_HTML_CACHE.size >= MAX_EMBED_HTML_CACHE) {
          const oldest = EMBED_HTML_CACHE.keys().next().value;
          if (oldest) EMBED_HTML_CACHE.delete(oldest);
        }
        EMBED_HTML_CACHE.set(normalizedTarget, {...result, expiresAt: Date.now() + EMBED_HTML_TTL_MS});
      }
      return result;
    } catch (err) {
      lastErr = err;
      if (i < retries) {
        await new Promise((r) => setTimeout(r, 200 * (i + 1)));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('تعذر الاتصال بالمصدر الرئيسي');
}

export function detectThreeiskMaxPage(html: string): number {
  let maxPage = 1;
  for (const m of html.matchAll(/\/page\/(\d+)\//gi)) {
    const num = Number(m[1]);
    if (Number.isFinite(num) && num > maxPage) {
      maxPage = num;
    }
  }
  return maxPage;
}

/**
 * Parses `article.ep-card` media cards from 3ashiq.com / 3iskk.xyz pages
 * (home sections, /w-srs/, /w-hlqat/, /w-mvs/, /genre/, and /?s= search).
 */
export function parseThreeiskCards(
  html: string,
  baseUrl = THREEISK_PRIMARY_ORIGIN,
  fallbackType: MediaType = 'series',
): MediaItem[] {
  const $ = cheerio.load(html);
  const items: MediaItem[] = [];
  const seen = new Set<string>();

  const pushCard = (el: cheerio.Cheerio<any>) => {
    if (el.hasClass('feature-item') || el.closest('header, footer, nav').length > 0) return;

    const anchor = el.is('a') ? el : el.find('a[href]').first();
    const rawHref = anchor.attr('href') || '';
    const url = stripSeeSuffix(normalizeToThreeiskUrl(rawHref, baseUrl));
    if (!url || !isThreeiskUrl(url)) return;

    // Only accept real watch/media pages
    if (!/\/watch\/(?:tvshows|episodes|movies)\//i.test(url)) return;

    const canon = canonicalThreeiskUrl(url);
    if (seen.has(canon)) return;

    const poster = extractCardPoster(el, baseUrl);
    if (!poster) return;

    const rawTitle =
      anchor.attr('title')?.trim() ||
      el.find('h2.ep-title, .ep-title, h2, h3').first().text().replace(/\s+/g, ' ').trim() ||
      el.find('img').first().attr('alt')?.trim() ||
      anchor.text().replace(/\s+/g, ' ').trim();

    const title = sanitizeBrandText(rawTitle.replace(/\s+/g, ' ').trim());
    if (!title || title.length < 2 || title.length > 220) return;

    const type = inferThreeiskType(url, title, fallbackType);
    const numText = el.find('.badge .num').first().text().trim();
    let episodeNumber =
      type === 'episode' && numText
        ? toWesternDigits(numText).replace(/\D+/g, '') || undefined
        : undefined;
    if (!episodeNumber && type === 'episode') {
      episodeNumber = extractEpisodeNumberFromAny(`${title} ${decodeURIComponent(url)}`);
    }

    const cardMsg = el.find('.card-msg').first().text().replace(/\s+/g, ' ').trim();
    const rawBadge = cardMsg && !/قصة\s*عشق|3ashiq|3isk/i.test(cardMsg) ? cardMsg.slice(0, 28) : undefined;

    seen.add(canon);
    items.push({
      id: Buffer.from(url).toString('base64url'),
      title,
      url,
      poster,
      type,
      ...(episodeNumber ? {episodeNumber} : {}),
      ...(rawBadge ? {badge: rawBadge} : {}),
      sourceName: 'ميمي',
    });
  };

  $('article.ep-card').each((_, node) => {
    pushCard($(node));
  });

  if (items.length === 0) {
    $('article').each((_, node) => {
      pushCard($(node));
    });
  }

  return items;
}

/**
 * Parses the 3 homepage `.section-card` shelves on https://3ashiq.com/:
 * [0] Latest Episodes, [1] Latest Series, [2] Recently Added
 */
export function parseThreeiskHomeSections(html: string): {
  latestEpisodes: MediaItem[];
  latestSeries: MediaItem[];
  recentlyAdded: MediaItem[];
} {
  const $ = cheerio.load(html);
  const sections = $('section.section-card, .section-card');

  const latestEpisodes = sections.eq(0).length
    ? parseThreeiskCards(sections.eq(0).html() || '', THREEISK_PRIMARY_ORIGIN, 'episode')
    : [];
  const latestSeries = sections.eq(1).length
    ? parseThreeiskCards(sections.eq(1).html() || '', THREEISK_PRIMARY_ORIGIN, 'series')
    : [];
  const recentlyAdded = sections.eq(2).length
    ? parseThreeiskCards(sections.eq(2).html() || '', THREEISK_PRIMARY_ORIGIN, 'series')
    : [];

  return {
    latestEpisodes: latestEpisodes.filter((i) => i.type === 'episode' || i.type === 'series'),
    latestSeries,
    recentlyAdded,
  };
}

function extractCastFromPage($: cheerio.CheerioAPI, pageUrl: string): {
  cast: string[];
  castLinks: CastMember[];
} {
  const cast: string[] = [];
  const castLinks: CastMember[] = [];
  const seen = new Set<string>();

  $('a[href*="/actor/"], a[href*="/cast/"], a[href*="/star/"], .cast a, .actors a').each((_, node) => {
    const a = $(node);
    const name = a.text().replace(/\s+/g, ' ').replace(/،/g, '').trim();
    if (!name || name.length < 2 || name.length > 60) return;
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    const rawHref = a.attr('href');
    const url = rawHref ? normalizeToThreeiskUrl(rawHref, pageUrl) : undefined;
    cast.push(name);
    castLinks.push({name, url});
  });

  return {cast: cast.slice(0, 20), castLinks: castLinks.slice(0, 20)};
}

function extractThreeiskHeroMetadata(
  $: cheerio.CheerioAPI,
  pageUrl: string,
  title: string,
): {
  story: string;
  rating?: number;
  genres: string[];
  releaseYear?: number;
  releaseDate?: string;
  duration?: string;
  poster?: string;
} {
  const isSpamStory = (t: string): boolean => {
    const c = t.trim();
    if (c.length < 18) return true;
    return /مشاهدة\s*وتحميل|موقع\s*قصة\s*عشق|قصة\s*عشق\s*الأصل|3isk|3ashiq|3isko|بجودات\s*محت?لفة/i.test(c);
  };

  // Prefer the clean `.hero-story` paragraph directly from the work page
  let story = '';
  const heroStory = $('.hero-story, p.hero-story').first().text().replace(/\s+/g, ' ').trim();
  if (heroStory && !isSpamStory(heroStory)) {
    story = sanitizeBrandText(heroStory);
  }
  if (!story) {
    const ogDesc = $('meta[property="og:description"]').attr('content')?.replace(/\s+/g, ' ').trim() || '';
    const altDesc = $('.story, .description, .synopsis, .overview, .hero-desc p').not('.hero-about').first().text().replace(/\s+/g, ' ').trim();
    const chosen = [altDesc, ogDesc].find((d) => d && !isSpamStory(d)) || altDesc || ogDesc;
    story = sanitizeBrandText(
      chosen
        .replace(/مشاهدة\s*(?:فيلم|مسلسل|الحلقة)?[\s\S]*?(?:قصة\s*عشق|3isk\S*|3ashiq\S*|3isko\S*)[^.]*\.?/gi, '')
        .replace(/\s*(موقع\s*)?(قصة\s*عشق|3isk\S*|3ashiq\S*|3isko\S*)/gi, '')
        .trim(),
    );
  }

  // Exact rating from `.rating-badge__num`
  let rating: number | undefined;
  const ratingText = toWesternDigits(
    $('.rating-badge__num').first().text().trim() ||
      $('.rating-badge').first().attr('aria-label')?.match(/(\d+(?:\.\d+)?)\s*من\s*10/)?.[1] ||
      '',
  );
  const parsedRating = Number.parseFloat(ratingText);
  if (Number.isFinite(parsedRating) && parsedRating > 0 && parsedRating <= 10) {
    rating = Number(parsedRating.toFixed(1));
  }

  // Exact genres from `.categories a`
  const genres: string[] = [];
  const seenGenres = new Set<string>();
  $('.categories a, a[rel="tag"]').each((_, node) => {
    const label = $(node).text().replace(/\s+/g, ' ').trim();
    if (!label || label.length < 2 || label.length > 36) return;
    if (/جميع المسلسلات|جميع الأفلام|قصة عشق/i.test(label)) return;
    const key = label.toLowerCase();
    if (!seenGenres.has(key)) {
      seenGenres.add(key);
      genres.push(label);
    }
  });

  // Extract metadata list items (release year, update date, duration)
  let releaseYear: number | undefined;
  let releaseDate: string | undefined;
  let duration: string | undefined;
  $('.hero-meta li').each((_, node) => {
    const text = toWesternDigits($(node).text().replace(/\s+/g, ' ').trim());
    if (/سنة\s*(?:الإنتاج|الانتاج|العرض)/i.test(text)) {
      const ym = text.match(/(19[6-9]\d|20[0-3]\d)/);
      if (ym) releaseYear = Number(ym[1]);
    } else if (/مدة\s*العرض|المدة/i.test(text)) {
      duration = text.replace(/^.*?:/, '').trim() || undefined;
    } else if (/تاريخ\s*(?:النشر|الإصدار|التحديث)/i.test(text)) {
      const dm = text.match(/(\d{4}[\/-]\d{1,2}[\/-]\d{1,2})/);
      if (dm && !releaseDate) releaseDate = dm[1].replace(/\//g, '-');
    }
  });

  // Check title & URL slug for explicit production year (e.g., `movie-2023-2-...`, `film-...-2021`)
  if (!releaseYear) {
    const slugDecoded = decodeURIComponent(pageUrl);
    const titleYear = toWesternDigits(`${title} ${slugDecoded}`).match(/\b(19[7-9]\d|20[0-2]\d|2030)\b/);
    if (titleYear) releaseYear = Number(titleYear[1]);
  }

  // Fallback to JSON-LD datePublished if no explicit year found
  if (!releaseYear) {
    $('script[type="application/ld+json"]').each((_, node) => {
      const raw = $(node).html() || '';
      const ym = raw.match(/"datePublished"\s*:\s*"(19[7-9]\d|20[0-3]\d)-(\d{2})-(\d{2})/);
      if (ym) {
        if (!releaseDate) releaseDate = `${ym[1]}-${ym[2]}-${ym[3]}`;
        if (!releaseYear) releaseYear = Number(ym[1]);
      }
      if (!rating) {
        const rm = raw.match(/"ratingValue"\s*:\s*"?(\d+(?:\.\d+)?)"?/);
        if (rm) {
          const val = Number.parseFloat(rm[1]);
          if (Number.isFinite(val) && val > 0 && val <= 10) rating = Number(val.toFixed(1));
        }
      }
    });
  }

  // Best high-resolution poster from `.poster-card` / `og:image`
  const posterCard = $('.poster-card').first();
  const poster =
    (posterCard.length ? extractCardPoster(posterCard, pageUrl) : '') ||
    normalizeToThreeiskUrl(
      $('meta[property="og:image"]').attr('content') ||
        $('picture img.card-img, .poster img, article img').first().attr('src') ||
        '',
      pageUrl,
    );

  return {
    story,
    ...(rating ? {rating} : {}),
    genres: genres.slice(0, 8),
    ...(releaseYear ? {releaseYear} : {}),
    ...(releaseDate ? {releaseDate} : {}),
    ...(duration ? {duration} : {}),
    ...(poster ? {poster} : {}),
  };
}

/**
 * Parses a full 3isko.com / 3iskk.xyz Series detail page (`/watch/tvshows/<slug>/`).
 * Strictly scopes extracted episodes to the current series slug so sidebar cards never leak in.
 */
export function parseThreeiskSeriesDetail(html: string, seriesUrl: string): SeriesDetail {
  const $ = cheerio.load(html);
  const cleanSeriesUrl = stripSeeSuffix(normalizeToThreeiskUrl(seriesUrl));

  const title = sanitizeBrandText(
    $('.hero-title, h1').first().text().replace(/\s+/g, ' ').trim() ||
      $('meta[property="og:title"]').attr('content')?.trim() ||
      'مسلسل',
  );

  const meta = extractThreeiskHeroMetadata($, cleanSeriesUrl, title);
  const cover = meta.poster || '';
  const story = meta.story;

  const {cast, castLinks} = extractCastFromPage($, cleanSeriesUrl);

  const seriesSlug = extractSeriesSlugFromEpisodeUrl(cleanSeriesUrl);
  const episodes: MediaItem[] = [];
  const seenEps = new Set<string>();

  const gridLinks = $('.episodes-grid a[href*="/watch/episodes/"]');
  const hasStructuredGrid = gridLinks.length > 0;
  const targetLinks = hasStructuredGrid ? gridLinks : $('a[href*="/watch/episodes/"]');

  const matchesSeries = (epHref: string): boolean => {
    if (hasStructuredGrid) return true;
    if (!seriesSlug || seriesSlug.length < 2) return true;
    try {
      const epPath = decodeURIComponent(new URL(epHref).pathname).toLowerCase();
      return epPath.includes(`/watch/episodes/${seriesSlug}`);
    } catch {
      return false;
    }
  };

  targetLinks.each((_, node) => {
    const a = $(node);
    if (a.closest('header, footer, aside').length > 0) return;
    if (!hasStructuredGrid) {
      const secHeading = a.closest('section.section-card').find('h2, h3, .section-title').first().text();
      if (/مشابهة|مقترحة|أخرى|related/i.test(secHeading)) return;
    }
    const rawHref = a.attr('href') || '';
    const href = stripSeeSuffix(normalizeToThreeiskUrl(rawHref, cleanSeriesUrl));
    if (!href || !isThreeiskUrl(href)) return;
    if (!matchesSeries(href)) return;
    const canon = canonicalThreeiskUrl(href);
    if (seenEps.has(canon)) return;

    const rawText = (
      a.attr('title')?.trim() ||
      a.find('h2, h3, .ep-title, .title').first().text().trim() ||
      a.text().trim()
    )
      .replace(/\s+/g, ' ')
      .trim();

    if (/^(السابقة|التالية|الحلقة السابقة|الحلقة التالية)$/i.test(rawText) && episodes.length > 0) {
      return;
    }

    const decoded = decodeURIComponent(href);
    const numBadge = a.find('.badge .num, .ep-num, .num').first().text().trim();
    const epNum =
      (numBadge ? toWesternDigits(numBadge).replace(/\D+/g, '') || undefined : undefined) ||
      extractEpisodeNumberFromAny(`${rawText} ${decoded}`);
    const epPoster = extractCardPoster(a, cleanSeriesUrl) || cover;
    const epTitle = sanitizeBrandText(
      rawText && rawText.length >= 2 && !/^شاهد/i.test(rawText)
        ? rawText
        : `${title} الحلقة ${epNum || episodes.length + 1}`,
    );

    const rawSeasonAttr =
      a.attr('data-season') || a.closest('[data-season]').attr('data-season') || '';
    const parsedSeason = rawSeasonAttr
      ? parseInt(toWesternDigits(rawSeasonAttr).replace(/\D+/g, ''), 10)
      : NaN;
    const explicitSeason =
      Number.isFinite(parsedSeason) && parsedSeason >= 1 && parsedSeason <= 99
        ? parsedSeason
        : undefined;

    seenEps.add(canon);
    episodes.push({
      id: Buffer.from(href).toString('base64url'),
      title: epTitle,
      url: href,
      poster: epPoster,
      type: 'episode',
      ...(epNum ? {episodeNumber: epNum} : {}),
      ...(explicitSeason ? {season: explicitSeason, seasonLabel: `الموسم ${explicitSeason}`} : {}),
      sourceName: 'ميمي',
    });
  });

  const grouped = groupEpisodesBySeason(episodes, title);

  return {
    title,
    url: cleanSeriesUrl,
    cover,
    story,
    cast,
    castLinks,
    episodes: grouped.orderedEpisodes,
    seasons: grouped.seasons,
    ...(meta.releaseYear ? {releaseYear: meta.releaseYear} : {}),
    ...(meta.releaseDate ? {releaseDate: meta.releaseDate} : {}),
    ...(meta.rating ? {rating: meta.rating, sourceRating: meta.rating} : {}),
    ...(meta.genres.length > 0 ? {genres: meta.genres} : {}),
    ...(meta.duration ? {duration: meta.duration} : {}),
  };
}

// ---------- Safe Zero-Eval Multi-Host Stream & Server Extraction Engine ----------

function toRadix(num: number, radix: number): string {
  const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (num === 0) return '0';
  let result = '';
  let n = num;
  while (n > 0) {
    result = chars[n % radix] + result;
    n = Math.floor(n / radix);
  }
  return result;
}

/**
 * Safe zero-eval unpacker for Dean Edwards Packer (`eval(function(p,a,c,k,e,[dr]){...})`)
 * supporting radix up to 62 (used by miravd.com, mwdy.cc, vidspeed, etc.).
 */
export function unpackAllDeanEdwardsPackers(html: string): string {
  const regex =
    /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\(\s*'((?:\\'|[^'])*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:\\'|[^'])*)'\.split\('\|'\)/gi;
  const parts: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    try {
      let p = match[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
      const a = Math.max(2, Math.min(62, parseInt(match[2], 10) || 36));
      let c = parseInt(match[3], 10) || 0;
      const k = match[4].replace(/\\'/g, "'").split('|');
      while (c--) {
        if (k[c]) {
          const token = a <= 36 ? c.toString(a) : toRadix(c, a);
          p = p.replace(new RegExp(`\\b${token}\\b`, 'g'), k[c]);
        }
      }
      if (p) parts.push(p);
    } catch {
      // Skip malformed packed script cleanly
    }
  }
  return parts.join('\n');
}

export interface RawDiscoveredThreeiskServer {
  name: string;
  label: string;
  src: string;
  nume: number;
  priority: number;
}

function inferServerKeyFromUrl(url: string, fallbackIdx: number): string {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    if (host.includes('ukrcdn')) return 'ukrcdn';
    if (host.includes('miravd') || host.includes('grzcdn')) return 'miravd';
    if (host.includes('mwdy')) return 'mwdy';
    if (host.includes('ok.ru')) return 'ok';
    if (host.includes('vk.com') || host.includes('vkvideo')) return 'vk';
    if (host.includes('dailymotion')) return 'dailymotion';
    if (host.includes('mail.ru')) return 'mailru';
    if (host.includes('vidmoly')) return 'vidmoly';
    if (host.includes('vidspeed')) return 'vidspeed';
    if (host.includes('streamwish')) return 'streamwish';
    if (host.includes('filemoon')) return 'filemoon';
    if (host.includes('voe')) return 'voe';
    return host.split('.')[0] || `srv-${fallbackIdx}`;
  } catch {
    return `srv-${fallbackIdx}`;
  }
}

function getHostPriority(nameOrUrl: string): number {
  const low = nameOrUrl.toLowerCase();
  if (/ukrcdn/.test(low)) return 1;
  if (/miravd|grzcdn/.test(low)) return 2;
  if (/mwdy/.test(low)) return 3;
  if (/ok\.ru|\bok\b/.test(low)) return 4;
  if (/vk\.com|vkvideo|\bvk\b/.test(low)) return 5;
  if (/dailymotion/.test(low)) return 6;
  if (/vidspeed|streamwish|filemoon|vidmoly|voe/.test(low)) return 8;
  return 12;
}

function extractDirectStreamsFromText(
  rawText: string,
  embedUrl: string,
): {hls: Array<{url: string; quality?: string}>; mp4: Array<{url: string; quality?: string}>} {
  const unpacked = unpackAllDeanEdwardsPackers(rawText);
  const combined = (unpacked ? `${unpacked}\n${rawText}` : rawText)
    .replace(/\\\//g, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/&amp;/gi, '&');

  const hlsMap = new Map<string, string | undefined>();
  const mp4Map = new Map<string, string | undefined>();

  const addCandidate = (rawUrl: string | undefined, kind: 'hls' | 'mp4', quality?: string) => {
    if (!rawUrl) return;
    let cleaned = rawUrl.replace(/\\/g, '').trim();
    if (!cleaned) return;
    if (cleaned.startsWith('//')) cleaned = `https:${cleaned}`;
    try {
      const abs = new URL(cleaned, embedUrl).toString();
      const sanitized = sanitizeEmbedUrl(abs);
      if (!sanitized || !isSafePublicMediaUrl(sanitized) || isAdOrTrackerUrl(sanitized)) return;
      if (/\.(vtt|srt|jpg|jpeg|png|webp|gif|svg|css|js)(\?|$)/i.test(sanitized)) return;
      if (kind === 'hls') {
        if (!hlsMap.has(sanitized)) hlsMap.set(sanitized, quality);
      } else {
        if (!mp4Map.has(sanitized)) mp4Map.set(sanitized, quality);
      }
    } catch {
      // Ignore malformed URL
    }
  };

  for (const m of combined.matchAll(
    /["']?(?:file|src|source|hlsManifestUrl)["']?\s*[:=]\s*["']([^"'\s]+\.(?:m3u8|mp4)(?:\?[^"'\s]*)?)["'](?:\s*,\s*["']?label["']?\s*:\s*["']([^"']+)["'])?/gi,
  )) {
    addCandidate(m[1], /\.m3u8/i.test(m[1]) ? 'hls' : 'mp4', m[2]);
  }

  for (const m of combined.matchAll(/atob\(\s*['"]([A-Za-z0-9+/=]{16,})['"]\s*\)/g)) {
    try {
      const dec = Buffer.from(m[1], 'base64').toString('utf8');
      if (/\.m3u8/i.test(dec)) addCandidate(dec, 'hls');
      else if (/\.mp4/i.test(dec)) addCandidate(dec, 'mp4');
    } catch {
      // Ignore invalid base64
    }
  }

  for (const m of combined.matchAll(/(?:https?:)?\/\/[^"'\s<>\\]+\.m3u8(?:\?[^"'\s<>\\]*)?/gi)) {
    addCandidate(m[0], 'hls');
  }

  for (const m of combined.matchAll(/(?:https?:)?\/\/[^"'\s<>\\]+\.mp4(?:\?[^"'\s<>\\]*)?/gi)) {
    addCandidate(m[0], 'mp4');
  }

  return {
    hls: [...hlsMap.entries()].map(([url, quality]) => ({url, quality})),
    mp4: [...mp4Map.entries()].map(([url, quality]) => ({url, quality})),
  };
}

async function probeHlsPlaylist(
  hlsUrl: string,
  embedOrigin: string,
  embedUrl: string,
): Promise<{ok: boolean; hasCorsStar: boolean; bestReferer: string}> {
  const referers = embedUrl !== embedOrigin ? [embedOrigin, embedUrl] : [embedOrigin];
  for (const ref of referers) {
    try {
      const res = await fetch(hlsUrl, {
        headers: {'User-Agent': THREEISK_UA, Referer: ref},
        signal: AbortSignal.timeout(5500),
      });
      if (!res.ok) continue;
      const text = await res.text();
      if (!text.includes('#EXTM3U')) continue;
      return {
        ok: true,
        hasCorsStar: res.headers.get('access-control-allow-origin') === '*',
        bestReferer: ref,
      };
    } catch {
      // Try next referer
    }
  }
  return {ok: false, hasCorsStar: false, bestReferer: embedOrigin};
}

/**
 * Extracts `cl_ajax.pid` (post ID) and content type (`"1"` for movies, `"2"` for TV episodes)
 * from a 3ashiq.com watch page HTML.
 */
export function extractThreeiskPostMeta(
  html: string,
  watchUrl: string,
): {pid: string | null; typeNum: '1' | '2'; seeUrl: string | null; directEmbeds: string[]} {
  const isMovie = /\/watch\/movies?\//i.test(watchUrl);
  const typeNum: '1' | '2' = isMovie ? '1' : '2';

  const pidMatch =
    html.match(/var\s+cl_ajax\s*=\s*\{[^}]*["']pid["']\s*:\s*["']?(\d+)["']?/i) ||
    html.match(/\/embed\/\d+\/(\d+)\/\d+\/?/i) ||
    html.match(/data-post=["'](\d+)["']/i);

  const pid = pidMatch?.[1] || null;

  let seeUrl: string | null = null;
  if (isMovie) {
    const seeMatch = html.match(/href=["'](https?:\/\/[^"']+\/watch\/movies\/[^"']+\/see\/?)["']/i);
    if (seeMatch?.[1]) {
      seeUrl = normalizeToThreeiskUrl(seeMatch[1], watchUrl);
    }
  }

  const directEmbeds = new Set<string>();
  const cleaned = stripAdMarkupFromHtml(html);
  const $ = cheerio.load(cleaned);
  $('iframe[src], iframe[data-src]').each((_, node) => {
    const src = $(node).attr('src') || $(node).attr('data-src') || '';
    const abs = normalizeToThreeiskUrl(src, watchUrl);
    if (abs && isSafePublicMediaUrl(abs) && !isAdOrTrackerUrl(abs) && !/(?:3isko|3ashiq|3iskk)\.(?:com|xyz)\/embed\//i.test(abs)) {
      directEmbeds.add(abs);
    }
  });

  return {pid, typeNum, seeUrl, directEmbeds: [...directEmbeds]};
}

/**
 * Probes `https://3ashiq.com/embed/{1..6}/{pid}/{typeNum}/` in parallel to discover
 * every active video server iframe (`ukrcdn.club`, `miravd.com`, `mwdy.cc`, etc.).
 */
export async function discoverThreeiskServers(
  pid: string,
  typeNum: '1' | '2',
  watchUrl: string,
  maxSlots = 6,
): Promise<RawDiscoveredThreeiskServer[]> {
  const slots = Array.from({length: Math.max(1, Math.min(8, maxSlots))}, (_, i) => i + 1);
  const settled = await Promise.allSettled(
    slots.map(async (nume) => {
      const embedEndpoint = `${THREEISK_PRIMARY_ORIGIN}/embed/${nume}/${pid}/${typeNum}/`;
      const {html} = await fetchThreeiskHtml(embedEndpoint, {Referer: watchUrl}, 0, 5500);
      if (!html || !/<iframe/i.test(html)) return null;
      const $ = cheerio.load(html);
      const srcRaw =
        $('iframe[src]').first().attr('src') ||
        $('iframe[data-src]').first().attr('data-src') ||
        '';
      const cleanSrc = sanitizeEmbedUrl(srcRaw.startsWith('//') ? `https:${srcRaw}` : srcRaw);
      if (!cleanSrc || isAdOrTrackerUrl(cleanSrc) || !isSafePublicMediaUrl(cleanSrc)) return null;
      // Ignore self-referential empty embeds
      if (isThreeiskUrl(cleanSrc)) return null;
      return {nume, src: cleanSrc};
    }),
  );

  const discovered: RawDiscoveredThreeiskServer[] = [];
  const seen = new Set<string>();
  for (const r of settled) {
    if (r.status !== 'fulfilled' || !r.value) continue;
    const {nume, src} = r.value;
    const key = src.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const name = inferServerKeyFromUrl(src, nume);
    discovered.push({
      name,
      label: name,
      src,
      nume,
      priority: getHostPriority(`${name} ${src}`),
    });
  }

  return discovered.sort((a, b) => a.priority - b.priority || a.nume - b.nume);
}

/**
 * Resolves `ukrcdn.club/e/<uuid>` by extracting its JSON-escaped playback API endpoint,
 * unescaping `\/`, fetching `{ url: "...master.m3u8?token=..." }`, and caching briefly.
 */
async function resolveUkrcdnStream(
  name: string,
  embedUrl: string,
  parentReferer: string,
): Promise<ResolvedStream> {
  const cached = UKRCDN_PLAYBACK_CACHE.get(embedUrl);
  if (cached && cached.expiresAt > Date.now() + 60_000) {
    return {
      name,
      label: name,
      mode: 'hls',
      url: cached.url,
      proxyUrl: `/api/hls-proxy?url=${encodeURIComponent(cached.url)}&ref=${encodeURIComponent('https://ukrcdn.club/')}`,
      embedUrl,
      preferProxy: false,
      quality: 'Multi-HD HLS',
      isAdFree: true,
    };
  }

  const {html, finalUrl} = await fetchThreeiskHtml(
    embedUrl,
    {Referer: isSafePublicMediaUrl(parentReferer) ? parentReferer : `${THREEISK_PRIMARY_ORIGIN}/`},
    1,
    8000,
  );

  const apiMatch = html.match(
    /fetch\(\s*["']((?:https?:\\\/\\\/|https?:\/\/)ukrcdn\.club(?:\\\/|\/)api(?:\\\/|\/)videos(?:\\\/|\/)[^"']+)["']/i,
  );
  if (!apiMatch?.[1]) {
    // Try direct m3u8 regex fallback if page structure changes
    const direct = extractDirectStreamsFromText(html, finalUrl);
    if (direct.hls.length > 0) {
      return {
        name,
        label: name,
        mode: 'hls',
        url: direct.hls[0].url,
        proxyUrl: `/api/hls-proxy?url=${encodeURIComponent(direct.hls[0].url)}&ref=${encodeURIComponent('https://ukrcdn.club/')}`,
        embedUrl: finalUrl,
        preferProxy: false,
        quality: direct.hls[0].quality || 'HD HLS',
        isAdFree: true,
      };
    }
    return {
      name,
      label: name,
      mode: 'unavailable',
      url: '',
      embedUrl: finalUrl,
      error: 'تعذر استخراج رابط البث من السيرفر',
    };
  }

  const playbackApiUrl = apiMatch[1]
    .replace(/\\\//g, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/&amp;/gi, '&');

  if (!isSafePublicMediaUrl(playbackApiUrl)) {
    return {
      name,
      label: name,
      mode: 'unavailable',
      url: '',
      embedUrl: finalUrl,
      error: 'رابط البث غير آمن',
    };
  }

  const apiRes = await fetch(playbackApiUrl, {
    headers: {
      'User-Agent': THREEISK_UA,
      Accept: 'application/json',
      Referer: finalUrl,
      Origin: 'https://ukrcdn.club',
    },
    signal: AbortSignal.timeout(7000),
  });

  if (!apiRes.ok) {
    return {
      name,
      label: name,
      mode: 'unavailable',
      url: '',
      embedUrl: finalUrl,
      error: `انتهت صلاحية الجلسة (${apiRes.status})`,
    };
  }

  const data = (await apiRes.json()) as {url?: string; expires?: number};
  const hlsUrl = (data.url || '').replace(/\\\//g, '/').trim();
  if (!hlsUrl || !isSafePublicMediaUrl(hlsUrl) || isAdOrTrackerUrl(hlsUrl)) {
    return {
      name,
      label: name,
      mode: 'unavailable',
      url: '',
      embedUrl: finalUrl,
      error: 'لم يُرجع السيرفر رابط بث صالح',
    };
  }

  const expiresMs =
    typeof data.expires === 'number' && data.expires > 1_000_000_000
      ? Math.min(data.expires * 1000, Date.now() + 25 * 60 * 1000)
      : Date.now() + 10 * 60 * 1000;

  if (UKRCDN_PLAYBACK_CACHE.size >= MAX_UKRCDN_CACHE) {
    const oldestKey = UKRCDN_PLAYBACK_CACHE.keys().next().value;
    if (oldestKey) UKRCDN_PLAYBACK_CACHE.delete(oldestKey);
  }
  UKRCDN_PLAYBACK_CACHE.set(embedUrl, {url: hlsUrl, expiresAt: expiresMs});

  const probe = await probeHlsPlaylist(hlsUrl, 'https://ukrcdn.club/', finalUrl);
  return {
    name,
    label: name,
    mode: 'hls',
    url: hlsUrl,
    proxyUrl: `/api/hls-proxy?url=${encodeURIComponent(hlsUrl)}&ref=${encodeURIComponent('https://ukrcdn.club/')}`,
    embedUrl: finalUrl,
    preferProxy: probe.ok ? !probe.hasCorsStar : true,
    quality: 'Multi-HD HLS',
    isAdFree: true,
  };
}

/**
 * Resolves a single embed server URL (`ukrcdn.club`, `miravd.com`, `mwdy.cc`, `ok.ru`, `mail.ru`, etc.)
 * into clean, ad-free playable HLS / MP4 / safe-iframe streams.
 */
export async function resolveThreeiskServer(
  name: string,
  embedUrl: string,
  parentReferer = `${THREEISK_PRIMARY_ORIGIN}/`,
): Promise<ResolvedStream> {
  const cleanUrl = sanitizeEmbedUrl(embedUrl);
  const safeName = (name || inferServerKeyFromUrl(embedUrl, 1)).trim();
  if (!cleanUrl || isAdOrTrackerUrl(cleanUrl)) {
    return {
      name: safeName,
      label: safeName,
      mode: 'unavailable',
      url: '',
      embedUrl,
      error: 'الرابط محجوب أو غير مدعوم',
    };
  }

  // 1. ukrcdn.club JSON playback API extraction
  if (/ukrcdn\.club/i.test(cleanUrl)) {
    try {
      return await resolveUkrcdnStream(safeName, cleanUrl, parentReferer);
    } catch {
      return {
        name: safeName,
        label: safeName,
        mode: 'unavailable',
        url: '',
        embedUrl: cleanUrl,
        error: 'تعذر الاتصال بسيرفر البث',
      };
    }
  }

  // 2. OK.ru direct ad-free HLS / MP4 extraction
  if (/ok\.ru\/videoembed/i.test(cleanUrl)) {
    try {
      const {html} = await fetchThreeiskHtml(cleanUrl, {Referer: 'https://ok.ru/'}, 1, 7000);
      const $ok = cheerio.load(html);
      const rawOptions = $ok('[data-options]').attr('data-options');
      if (rawOptions) {
        const parsed = JSON.parse(rawOptions) as {flashvars?: {metadata?: string}};
        if (parsed.flashvars?.metadata) {
          const metaJson = JSON.parse(parsed.flashvars.metadata) as {
            hlsManifestUrl?: string;
            videos?: Array<{name?: string; url?: string}>;
          };
          if (metaJson.hlsManifestUrl && isSafePublicMediaUrl(metaJson.hlsManifestUrl)) {
            return {
              name: safeName,
              label: safeName,
              mode: 'hls',
              url: metaJson.hlsManifestUrl,
              proxyUrl: `/api/hls-proxy?url=${encodeURIComponent(metaJson.hlsManifestUrl)}&ref=${encodeURIComponent('https://ok.ru/')}`,
              embedUrl: cleanUrl,
              preferProxy: true,
              quality: 'HD HLS',
              isAdFree: true,
            };
          }
          const rank = ['full', 'hd', 'sd', 'low', 'lowest', 'mobile'];
          const best = (metaJson.videos || [])
            .filter((v) => v.url && isSafePublicMediaUrl(v.url))
            .sort((a, b) => rank.indexOf(a.name || 'sd') - rank.indexOf(b.name || 'sd'))[0];
          if (best?.url) {
            return {
              name: safeName,
              label: safeName,
              mode: 'mp4',
              url: `/api/proxy-mp4?url=${encodeURIComponent(best.url)}&ref=${encodeURIComponent('https://ok.ru/')}`,
              embedUrl: cleanUrl,
              quality: (best.name || 'HD').toUpperCase(),
              isAdFree: true,
            };
          }
        }
      }
    } catch {
      // Fallback below
    }
  }

  // 3. Cloud Mail.ru direct MP4 extraction
  if (/cloud\.mail\.ru\/public\//i.test(cleanUrl)) {
    try {
      const {html} = await fetchThreeiskHtml(cleanUrl, {Referer: 'https://cloud.mail.ru/'}, 1, 7500);
      const weblinkMatch = html.match(/"weblink_get":\{"count":"1","url":"([^"]+)"\}/);
      const publicPath = cleanUrl.split('/public/')[1]?.replace(/\/+$/, '');
      if (weblinkMatch && publicPath) {
        const directMp4 = `${weblinkMatch[1]}/${publicPath}`;
        return {
          name: safeName,
          label: safeName,
          mode: 'mp4',
          url: `/api/proxy-mp4?url=${encodeURIComponent(directMp4)}`,
          embedUrl: cleanUrl,
          quality: 'HD MP4',
          isAdFree: true,
        };
      }
    } catch {
      return {
        name: safeName,
        label: safeName,
        mode: 'unavailable',
        url: '',
        embedUrl: cleanUrl,
        error: 'تعذر الوصول إلى السيرفر',
      };
    }
  }

  // 4. miravd.com, mwdy.cc, and generic Dean Edwards / JWPlayer / Video.js hosts
  try {
    const {html, finalUrl} = await fetchThreeiskHtml(
      cleanUrl,
      {Referer: isSafePublicMediaUrl(parentReferer) ? parentReferer : `${new URL(cleanUrl).origin}/`},
      1,
      8500,
    );

    const lower = html.toLowerCase();
    if (
      /ddos-guard|cf-browser-verification|just a moment|attention required/i.test(html) ||
      lower.includes('no longer available') ||
      lower.includes('has been deleted') ||
      lower.includes('file was deleted') ||
      lower.includes('file not found') ||
      lower.includes('video not found')
    ) {
      return {
        name: safeName,
        label: safeName,
        mode: 'unavailable',
        url: '',
        embedUrl: cleanUrl,
        error: 'السيرفر محمي بتحدي أو الملف غير متاح',
      };
    }

    const hostOrigin = `${new URL(finalUrl).origin}/`;
    const {hls, mp4} = extractDirectStreamsFromText(html, finalUrl);

    for (const candidate of hls.slice(0, 3)) {
      const probe = await probeHlsPlaylist(candidate.url, hostOrigin, finalUrl);
      if (probe.ok) {
        const isIpBound =
          candidate.url.includes('&i=') ||
          candidate.url.includes('&asn=') ||
          candidate.url.includes('/stream/');
        return {
          name: safeName,
          label: safeName,
          mode: 'hls',
          url: candidate.url,
          proxyUrl: `/api/hls-proxy?url=${encodeURIComponent(candidate.url)}&ref=${encodeURIComponent(probe.bestReferer)}`,
          embedUrl: finalUrl,
          preferProxy: !probe.hasCorsStar || isIpBound,
          quality: candidate.quality || 'Multi-HD HLS',
          isAdFree: true,
        };
      }
    }

    if (hls.length > 0) {
      return {
        name: safeName,
        label: safeName,
        mode: 'hls',
        url: hls[0].url,
        proxyUrl: `/api/hls-proxy?url=${encodeURIComponent(hls[0].url)}&ref=${encodeURIComponent(hostOrigin)}`,
        embedUrl: finalUrl,
        preferProxy: true,
        quality: hls[0].quality || 'HD HLS',
        isAdFree: true,
      };
    }

    if (mp4.length > 0) {
      return {
        name: safeName,
        label: safeName,
        mode: 'mp4',
        url: `/api/proxy-mp4?url=${encodeURIComponent(mp4[0].url)}&ref=${encodeURIComponent(hostOrigin)}`,
        embedUrl: finalUrl,
        quality: mp4[0].quality || 'HD MP4',
        isAdFree: true,
      };
    }

    if (!hasAntiSandboxTrap(html) && !isThreeiskUrl(cleanUrl)) {
      return {
        name: safeName,
        label: safeName,
        mode: 'iframe',
        url: cleanUrl,
        embedUrl: cleanUrl,
        quality: 'مشغل محمي بدون نوافذ منبثقة',
        isAdFree: true,
      };
    }

    return {
      name: safeName,
      label: safeName,
      mode: 'unavailable',
      url: '',
      embedUrl: cleanUrl,
      error: 'لم يتم العثور على رابط بث مباشر آمن',
    };
  } catch {
    return {
      name: safeName,
      label: safeName,
      mode: 'unavailable',
      url: '',
      embedUrl: cleanUrl,
      error: 'تعذر الاتصال بالسيرفر',
    };
  }
}

/**
 * Full 3iskk.xyz / 3ashiq.com Server Fetcher Script:
 * Given ANY episode or movie watch URL, extracts `pid` & `typeNum` (including following `/see/` for movies),
 * probes all `/embed/{1..6}/{pid}/{typeNum}/` slots in parallel, resolves `ukrcdn.club`, `miravd.com`, `mwdy.cc`,
 * and any other hosts into direct ad-free HLS/MP4 streams, and registers observed servers with Server Monitor.
 */
export async function fetchAndResolveAllThreeiskServers(
  watchUrl: string,
  options: {
    disabledServers?: string[];
    serverOrder?: string[];
    watchHtml?: string;
  } = {},
): Promise<{
  servers: WatchServer[];
  resolvedStreams: ResolvedStream[];
  pid: string | null;
  typeNum: '1' | '2';
}> {
  const cleanUrl = stripSeeSuffix(normalizeToThreeiskUrl(watchUrl));
  let html = options.watchHtml ?? (await fetchThreeiskHtml(cleanUrl)).html;
  let meta = extractThreeiskPostMeta(html, cleanUrl);
  let refererForEmbeds = cleanUrl;

  // For movies, follow `/see/` if pid wasn't present on the landing page
  if (!meta.pid && meta.seeUrl) {
    try {
      const seePage = await fetchThreeiskHtml(meta.seeUrl, {Referer: cleanUrl}, 1, 8000);
      html = seePage.html;
      meta = extractThreeiskPostMeta(html, meta.seeUrl);
      refererForEmbeds = seePage.finalUrl;
    } catch {
      // Keep original metadata
    }
  }

  const rawServers: RawDiscoveredThreeiskServer[] = [];
  if (meta.pid) {
    const probed = await discoverThreeiskServers(meta.pid, meta.typeNum, refererForEmbeds, 6);
    rawServers.push(...probed);
  }

  // Merge any direct non-3ashiq iframe embeds found inline
  for (let i = 0; i < meta.directEmbeds.length; i++) {
    const src = meta.directEmbeds[i];
    if (!rawServers.some((s) => s.src.toLowerCase() === src.toLowerCase())) {
      const name = inferServerKeyFromUrl(src, rawServers.length + 1);
      rawServers.push({
        name,
        label: name,
        src,
        nume: rawServers.length + 1,
        priority: getHostPriority(`${name} ${src}`),
      });
    }
  }

  // Deduplicate
  const deduped: RawDiscoveredThreeiskServer[] = [];
  const seenSrc = new Set<string>();
  for (const s of rawServers) {
    const key = s.src.toLowerCase();
    if (seenSrc.has(key)) continue;
    seenSrc.add(key);
    deduped.push(s);
  }

  const disabledSet = new Set((options.disabledServers || []).map((s) => s.toLowerCase()));
  const orderMap = new Map((options.serverOrder || []).map((s, idx) => [s.toLowerCase(), idx]));

  const filteredOrdered = deduped
    .filter((s) => !disabledSet.has(s.name.toLowerCase()))
    .sort((a, b) => {
      const oa = orderMap.get(a.name.toLowerCase()) ?? 50 + a.priority;
      const ob = orderMap.get(b.name.toLowerCase()) ?? 50 + b.priority;
      return oa - ob;
    });

  const settledStreams = await Promise.allSettled(
    filteredOrdered.slice(0, 8).map((srv) =>
      resolveThreeiskServer(srv.name, srv.src, `${THREEISK_PRIMARY_ORIGIN}/`),
    ),
  );

  const candidates: ResolvedStream[] = [];
  for (const r of settledStreams) {
    if (r.status === 'fulfilled' && r.value.mode !== 'unavailable') {
      const target = r.value.embedUrl || r.value.url;
      if (target && /^https?:\/\//i.test(target)) {
        registerObservedStream({
          name: r.value.name,
          url: target,
          mode: r.value.mode,
          sourceKind: 'discovered',
        });
      }
      candidates.push(r.value);
    }
  }

  const prioritized = filterAndPrioritizeStreams(candidates);
  const healthyOnly = prioritized.filter((s) => !isServerKnownOffline(s.name));
  const finalResolved = (healthyOnly.length > 0 ? healthyOnly : prioritized).map((s, idx) => ({
    ...s,
    label: `سيرفر ميمي ${idx + 1} · ${s.mode === 'hls' ? 'بث مباشر HD' : s.mode === 'mp4' ? 'سريع MP4' : 'مشغل محمي'}`,
  }));

  const watchServers: WatchServer[] = filteredOrdered.map((s, idx) => {
    const matched = finalResolved.find((r) => r.name.toLowerCase() === s.name.toLowerCase());
    return {
      name: s.name,
      label: matched?.label || `سيرفر ميمي ${idx + 1} · بث مباشر HD`,
      id: s.src,
      priority: idx + 1,
      kind:
        matched?.mode === 'hls'
          ? 'hls-capable'
          : matched?.mode === 'mp4'
            ? 'mp4-capable'
            : /ukrcdn|miravd|mwdy|vidspeed/i.test(s.name)
              ? 'hls-capable'
              : 'embed',
    };
  });

  return {servers: watchServers, resolvedStreams: finalResolved, pid: meta.pid, typeNum: meta.typeNum};
}

/**
 * Fetches full 3ashiq.com Watch detail (episode or movie), strictly scoping episodes to the
 * current series (and returning zero episodes for movies), plus prev/next navigation.
 */
export async function scrapeThreeiskWatchDetail(
  watchUrl: string,
  options: {disabledServers?: string[]; serverOrder?: string[]} = {},
): Promise<WatchDetail> {
  const cleanUrl = stripSeeSuffix(normalizeToThreeiskUrl(watchUrl));
  const {html} = await fetchThreeiskHtml(cleanUrl);
  const $ = cheerio.load(html);

  const isMovie = inferThreeiskType(cleanUrl, '', 'episode') === 'movie';

  const title = sanitizeBrandText(
    $('.hero-title, h1').first().text().replace(/\s+/g, ' ').trim() ||
      $('meta[property="og:title"]').attr('content')?.trim() ||
      'مشاهدة',
  );

  const meta = extractThreeiskHeroMetadata($, cleanUrl, title);
  const poster = meta.poster || '';
  const story = meta.story;

  const {cast, castLinks} = extractCastFromPage($, cleanUrl);
  const episodeNumber = isMovie
    ? undefined
    : extractEpisodeNumberFromAny(`${title} ${decodeURIComponent(cleanUrl)}`);

  // Detect parent series link (episodes only)
  let seriesUrl: string | undefined;
  let seriesTitle: string | undefined;
  if (!isMovie) {
    const slug = extractSeriesSlugFromEpisodeUrl(cleanUrl);
    if (slug) {
      seriesUrl = `${THREEISK_PRIMARY_ORIGIN}/watch/tvshows/${slug}/`;
    }
    // Prefer breadcrumb / hero parent series link even when episode slug differs from series slug
    // (e.g. serie-a-love-story-aa-season-1-episode-36 -> serie-bir-ask-hikayesi-1oct5)
    const nonNavSeriesLinks = $('a[href*="/watch/tvshows/"]').filter((_, node) => {
      const el = $(node);
      return el.closest('header, footer, aside').length === 0;
    });
    const breadcrumbSeriesLink = $(
      '.breadcrumb a[href*="/watch/tvshows/"], .breadcrumbs a[href*="/watch/tvshows/"], nav[aria-label*="breadcrumb" i] a[href*="/watch/tvshows/"], .hero-meta a[href*="/watch/tvshows/"]',
    ).first();
    const slugMatchedLink = nonNavSeriesLinks
      .filter((_, node) => {
        const h = $(node).attr('href') || '';
        return Boolean(slug && h.toLowerCase().includes(slug));
      })
      .first();
    const candidateSeriesLink =
      breadcrumbSeriesLink.length > 0
        ? breadcrumbSeriesLink
        : slugMatchedLink.length > 0
          ? slugMatchedLink
          : nonNavSeriesLinks.first();
    const rawHref = candidateSeriesLink.attr('href');
    if (rawHref) {
      const cleanSeriesHref = normalizeToThreeiskUrl(rawHref, cleanUrl).split('#')[0];
      if (cleanSeriesHref && isThreeiskUrl(cleanSeriesHref)) {
        seriesUrl = cleanSeriesHref;
        const t = candidateSeriesLink.attr('title')?.trim() || candidateSeriesLink.text().trim();
        if (t && t.length >= 2 && !/^(عرض|مشاهدة|الكل|المسلسل|المزيد)$/i.test(t)) {
          seriesTitle = sanitizeBrandText(t.replace(/\s+/g, ' '));
        }
      }
    }
    if (!seriesTitle) {
      const baseTitle = title.replace(/\s*(?:الحلقة|حلقة|موسم|الموسم)\s*\d.*$/i, '').trim();
      if (baseTitle && baseTitle.length >= 2) seriesTitle = baseTitle;
    }
  }

  // Extract prev/next directly from `nav.ep-nav`
  let prevEpisodeUrl: string | undefined;
  let nextEpisodeUrl: string | undefined;
  if (!isMovie) {
    const prevHref = $('nav.ep-nav a.ep-nav__link--prev').first().attr('href');
    const nextHref = $('nav.ep-nav a.ep-nav__link--next').first().attr('href');
    if (prevHref) prevEpisodeUrl = stripSeeSuffix(normalizeToThreeiskUrl(prevHref, cleanUrl));
    if (nextHref) nextEpisodeUrl = stripSeeSuffix(normalizeToThreeiskUrl(nextHref, cleanUrl));
  }

  // Fetch complete strictly scoped episode list from parent series page + resolve servers in parallel
  const [seriesResult, serverResult] = await Promise.all([
    !isMovie && seriesUrl
      ? fetchThreeiskHtml(seriesUrl, {Referer: cleanUrl}, 1, 9000)
          .then((r) => parseThreeiskSeriesDetail(r.html, seriesUrl!))
          .catch(() => null)
      : Promise.resolve(null),
    fetchAndResolveAllThreeiskServers(cleanUrl, {
      disabledServers: options.disabledServers,
      serverOrder: options.serverOrder,
      watchHtml: html,
    }),
  ]);

  let episodes: MediaItem[] = [];
  let seasons: WatchDetail['seasons'];
  if (seriesResult && seriesResult.episodes.length > 0) {
    episodes = seriesResult.episodes;
    seasons = seriesResult.seasons;
    if (seriesResult.title) seriesTitle = seriesResult.title;
  } else if (!isMovie) {
    const slug = extractSeriesSlugFromEpisodeUrl(cleanUrl);
    const seenEps = new Set<string>();
    $('a[href*="/watch/episodes/"]').each((_, node) => {
      const a = $(node);
      if (a.closest('header, footer').length > 0) return;
      const href = stripSeeSuffix(normalizeToThreeiskUrl(a.attr('href') || '', cleanUrl));
      if (!href || !isThreeiskUrl(href)) return;
      if (slug && !decodeURIComponent(href).toLowerCase().includes(`/watch/episodes/${slug}`)) return;
      const canon = canonicalThreeiskUrl(href);
      if (seenEps.has(canon)) return;
      seenEps.add(canon);
      const rawText = a.attr('title')?.trim() || a.text().replace(/\s+/g, ' ').trim();
      const num = extractEpisodeNumberFromAny(`${rawText} ${decodeURIComponent(href)}`);
      episodes.push({
        id: Buffer.from(href).toString('base64url'),
        title: sanitizeBrandText(rawText || `الحلقة ${num || episodes.length + 1}`),
        url: href,
        poster: extractCardPoster(a, cleanUrl) || poster,
        type: 'episode',
        ...(num ? {episodeNumber: num} : {}),
        sourceName: 'ميمي',
      });
    });
    if (episodes.length > 0) {
      const grouped = groupEpisodesBySeason(episodes, seriesTitle || title);
      episodes = grouped.orderedEpisodes;
      seasons = grouped.seasons;
    }
  }

  // Cross-fill prev/next from full ordered episode list if nav.ep-nav omitted one
  const canonCurrent = canonicalThreeiskUrl(cleanUrl);
  const currentIdx = episodes.findIndex((e) => canonicalThreeiskUrl(e.url) === canonCurrent);
  const prevEpisode =
    (prevEpisodeUrl && episodes.find((e) => canonicalThreeiskUrl(e.url) === canonicalThreeiskUrl(prevEpisodeUrl))) ||
    (currentIdx > 0 ? episodes[currentIdx - 1] : undefined) ||
    (prevEpisodeUrl
      ? {
          id: Buffer.from(prevEpisodeUrl).toString('base64url'),
          title: 'الحلقة السابقة',
          url: prevEpisodeUrl,
          poster,
          type: 'episode' as const,
          sourceName: 'ميمي',
        }
      : undefined);
  const nextEpisode =
    (nextEpisodeUrl && episodes.find((e) => canonicalThreeiskUrl(e.url) === canonicalThreeiskUrl(nextEpisodeUrl))) ||
    (currentIdx >= 0 && currentIdx < episodes.length - 1 ? episodes[currentIdx + 1] : undefined) ||
    (nextEpisodeUrl
      ? {
          id: Buffer.from(nextEpisodeUrl).toString('base64url'),
          title: 'الحلقة التالية',
          url: nextEpisodeUrl,
          poster,
          type: 'episode' as const,
          sourceName: 'ميمي',
        }
      : undefined);

  const bestRating = meta.rating ?? seriesResult?.sourceRating ?? seriesResult?.rating;
  const bestYear = meta.releaseYear ?? seriesResult?.releaseYear;
  const bestDate = meta.releaseDate ?? seriesResult?.releaseDate;
  const bestGenres = meta.genres.length > 0 ? meta.genres : seriesResult?.genres || [];
  const bestDuration = meta.duration ?? seriesResult?.duration;

  return {
    title,
    url: cleanUrl,
    type: isMovie ? 'movie' : 'episode',
    poster: poster || seriesResult?.cover || '',
    story: story || seriesResult?.story || '',
    cast: cast.length > 0 ? cast : seriesResult?.cast || [],
    castLinks: castLinks.length > 0 ? castLinks : seriesResult?.castLinks || [],
    seriesUrl,
    seriesTitle,
    episodeNumber,
    prevEpisode: prevEpisode || null,
    nextEpisode: nextEpisode || null,
    episodes,
    seasons,
    servers: serverResult.servers,
    ...(bestRating ? {rating: bestRating, sourceRating: bestRating} : {}),
    ...(bestYear ? {releaseYear: bestYear} : {}),
    ...(bestDate ? {releaseDate: bestDate} : {}),
    ...(bestGenres.length > 0 ? {genres: bestGenres} : {}),
    ...(bestDuration ? {duration: bestDuration} : {}),
  };
}

/**
 * Fetches all verified 3ashiq.com genre & movie sections in parallel batches
 * for the home catalog's `customSections`, `allSeries`, and `movies`.
 */
export async function fetchThreeiskCategorySections(
  dedupeFilter?: (items: MediaItem[]) => MediaItem[],
): Promise<{
  sections: CustomSectionCatalog[];
  seriesPool: MediaItem[];
  moviesPool: MediaItem[];
}> {
  const sections: CustomSectionCatalog[] = [];
  const seriesPool: MediaItem[] = [];
  const moviesPool: MediaItem[] = [];

  for (let i = 0; i < THREEISK_CATEGORIES.length; i += 3) {
    const batch = THREEISK_CATEGORIES.slice(i, i + 3);
    const results = await Promise.allSettled(
      batch.map(async (cat) => {
        const baseUrl = `${THREEISK_PRIMARY_ORIGIN}${cat.path}`;
        const p1 = await fetchThreeiskHtml(baseUrl, {}, 1, 10000);
        const fallbackType: MediaType =
          cat.targetType === 'movies' ? 'movie' : cat.targetType === 'latest' ? 'episode' : 'series';
        const items = parseThreeiskCards(p1.html, baseUrl, fallbackType);

        if ((cat.pages || 1) >= 2 && detectThreeiskMaxPage(p1.html) >= 2) {
          try {
            const p2 = await fetchThreeiskHtml(`${baseUrl}page/2/`, {Referer: baseUrl}, 0, 9000);
            items.push(...parseThreeiskCards(p2.html, `${baseUrl}page/2/`, fallbackType));
          } catch {
            // Page 2 optional
          }
        }
        return {cat, items};
      }),
    );

    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      const {cat, items} = r.value;
      const seen = new Set<string>();
      const uniqueLocal = items.filter((item) => {
        const key = canonicalThreeiskUrl(item.url);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const filtered = dedupeFilter ? dedupeFilter(uniqueLocal) : uniqueLocal;
      if (filtered.length === 0) continue;

      if (cat.targetType === 'movies') {
        moviesPool.push(...filtered);
      } else {
        seriesPool.push(...filtered);
      }

      sections.push({
        id: cat.id,
        title: cat.title,
        subtitle: cat.subtitle,
        items: filtered.slice(0, 36),
      });
    }
  }

  return {sections, seriesPool, moviesPool};
}

/**
 * Fetches a single paginated page from any 3isko.com / 3iskk.xyz section definition.
 */
export async function fetchThreeiskSectionPage(
  def: ThreeiskCategoryDef,
  page = 1,
): Promise<{items: MediaItem[]; totalPages: number; complete: boolean}> {
  const safePage = Math.max(1, Math.min(200, page));
  const baseUrl = `${THREEISK_PRIMARY_ORIGIN}${def.path}`;
  const targetUrl = safePage > 1 ? `${baseUrl}page/${safePage}/` : baseUrl;
  const fallbackType: MediaType =
    def.targetType === 'movies' ? 'movie' : def.targetType === 'latest' ? 'episode' : 'series';
  const {html} = await fetchThreeiskHtml(targetUrl, {Referer: baseUrl}, 1, 12000);
  const items = parseThreeiskCards(html, targetUrl, fallbackType);
  const detectedMax = detectThreeiskMaxPage(html);
  const totalPages = Math.max(safePage, detectedMax || 1);
  return {
    items,
    totalPages,
    complete: safePage >= totalPages,
  };
}

/**
 * Fetches ALL pages (up to maxPages) from a 3isko.com / 3iskk.xyz section definition
 * and deduplicates canonically.
 */
export async function fetchThreeiskSectionFull(
  def: ThreeiskCategoryDef,
  maxPages = 10,
): Promise<{items: MediaItem[]; totalPages: number; pagesFetched: number; complete: boolean}> {
  const p1 = await fetchThreeiskSectionPage(def, 1);
  const totalPages = p1.totalPages;
  const cap = Math.max(1, Math.min(maxPages, totalPages));
  const merged = new Map<string, MediaItem>();
  for (const it of p1.items) merged.set(canonicalThreeiskUrl(it.url), it);

  let pagesFetched = 1;
  for (let p = 2; p <= cap; p += 3) {
    const batch = Array.from({length: Math.min(3, cap - p + 1)}, (_, i) => p + i);
    const settled = await Promise.allSettled(batch.map((num) => fetchThreeiskSectionPage(def, num)));
    for (const r of settled) {
      if (r.status === 'fulfilled') {
        pagesFetched += 1;
        for (const it of r.value.items) {
          const k = canonicalThreeiskUrl(it.url);
          if (!merged.has(k)) merged.set(k, it);
        }
      }
    }
  }

  return {
    items: [...merged.values()],
    totalPages,
    pagesFetched,
    complete: pagesFetched >= totalPages,
  };
}

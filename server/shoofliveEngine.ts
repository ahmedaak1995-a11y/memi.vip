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
 * Primary Shooflive source engine & multi-server extraction pipeline.
 * Canonical live domain: https://shooflive.vip (https://www.shooflive.watch/ redirects here).
 */
export const SHOOFLIVE_PRIMARY_ORIGIN = 'https://shooflive.vip';
export const SHOOFLIVE_ENTRY_URL = 'https://www.shooflive.watch/';
export const SHOOFLIVE_HOSTS = new Set([
  'shooflive.vip',
  'www.shooflive.vip',
  'shooflive.watch',
  'www.shooflive.watch',
]);

export const SHOOFLIVE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface ShoofliveCategoryDef {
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
 * Live-verified HTTP 200 taxonomy on https://shooflive.vip (exact match to source header menu)
 */
export const SHOOFLIVE_CATEGORIES: ShoofliveCategoryDef[] = [
  {id: 'sl_turkish_series', title: 'مسلسلات تركية', shortLabel: 'تركية', subtitle: 'أحدث المسلسلات التركية المترجمة والمدبلجة', path: '/turkish-series/', targetType: 'series', pages: 2},
  {id: 'sl_arabic_series', title: 'مسلسلات عربية', shortLabel: 'عربية', subtitle: 'أبرز الإنتاجات العربية المختارة', path: '/arabic-series/', targetType: 'series', pages: 1},
  {id: 'sl_foreign_series', title: 'مسلسلات أجنبية', shortLabel: 'أجنبية', subtitle: 'دراما وأكشن وخيال عالمي مترجم', path: '/foreign-series/', targetType: 'series', pages: 2},
  {id: 'sl_asian_series', title: 'مسلسلات آسيوية', shortLabel: 'آسيوية', subtitle: 'أحدث المسلسلات الكورية والصينية واليابانية', path: '/asian-series/', targetType: 'series', pages: 2},
  {id: 'sl_dubbed_series', title: 'مسلسلات مدبلجة', shortLabel: 'مدبلجة', subtitle: 'مسلسلات مدبلجة للعربية بجودة عالية', path: '/dubbed-series/', targetType: 'series', pages: 1},
  {id: 'sl_ramadan_2026', title: 'مسلسلات رمضان 2026', shortLabel: 'رمضان 2026', subtitle: 'أحدث أعمال الموسم الرمضاني', path: '/ramadan-series-2026/', targetType: 'series', pages: 2},
  {id: 'sl_short_series', title: 'مسلسلات قصيرة', shortLabel: 'قصيرة', subtitle: 'أعمال قصيرة ومكثفة سهلة المشاهدة', path: '/short-series/', targetType: 'series', pages: 1},
  {id: 'sl_foreign_movies', title: 'أفلام أجنبية', shortLabel: 'أجنبية', subtitle: 'أحدث أفلام هوليوود والعالم مترجمة', path: '/foreign-movies/', targetType: 'movies', pages: 2},
  {id: 'sl_turkish_movies', title: 'أفلام تركية', shortLabel: 'تركية', subtitle: 'أحدث الأفلام التركية المترجمة', path: '/turkish-movies/', targetType: 'movies', pages: 2},
  {id: 'sl_arabic_movies', title: 'أفلام عربية', shortLabel: 'عربية', subtitle: 'مختارات السينما العربية بجودة عالية', path: '/arabic-movies/', targetType: 'movies', pages: 2},
  {id: 'sl_indian_movies', title: 'أفلام هندية', shortLabel: 'هندية', subtitle: 'أبرز أفلام بوليوود المترجمة', path: '/indian-movies/', targetType: 'movies', pages: 2},
  {id: 'sl_asian_movies', title: 'أفلام آسيوية', shortLabel: 'آسيوية', subtitle: 'سينما كوريا واليابان والصين المختارة', path: '/asian-movies/', targetType: 'movies', pages: 2},
  {id: 'sl_animation_movies', title: 'أفلام أنيميشن', shortLabel: 'أنيميشن', subtitle: 'أفلام كرتون وأنمي عائلية مختارة', path: '/animation-movies/', targetType: 'movies', pages: 1},
  {id: 'sl_dubbed_movies', title: 'أفلام مدبلجة', shortLabel: 'مدبلجة', subtitle: 'أفلام مدبلجة للعربية بجودة عالية', path: '/dubbed-movies/', targetType: 'movies', pages: 1},
];

/**
 * Full allowlisted source directory including "All Series", "All Movies", and "All Episodes"
 */
export const SHOOFLIVE_ALL_SECTIONS: ShoofliveCategoryDef[] = [
  {id: 'sl_all_series', title: 'كل المسلسلات', shortLabel: 'الكل', subtitle: 'جميع المسلسلات المتوفرة من المصدر بالكامل', path: '/tvshows/', targetType: 'series', isAll: true},
  ...SHOOFLIVE_CATEGORIES.filter((c) => c.targetType === 'series'),
  {id: 'sl_all_movies', title: 'كل الأفلام', shortLabel: 'الكل', subtitle: 'جميع الأفلام المتوفرة من المصدر بالكامل', path: '/films/', targetType: 'movies', isAll: true},
  ...SHOOFLIVE_CATEGORIES.filter((c) => c.targetType === 'movies'),
  {id: 'sl_all_episodes', title: 'كل الحلقات', shortLabel: 'الحلقات', subtitle: 'أرشيف الحلقات المحدث لحظة بلحظة', path: '/episodes/', targetType: 'latest', isAll: true},
];

export function getShoofliveSectionById(id: string): ShoofliveCategoryDef | undefined {
  return SHOOFLIVE_ALL_SECTIONS.find((s) => s.id === id);
}

export function isShoofliveUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return (
      (u.protocol === 'https:' || u.protocol === 'http:') &&
      SHOOFLIVE_HOSTS.has(u.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export function normalizeToShoofliveUrl(href?: string, base = SHOOFLIVE_PRIMARY_ORIGIN): string {
  if (!href) return '';
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) return '';
  try {
    const resolved = new URL(trimmed, base);
    if (SHOOFLIVE_HOSTS.has(resolved.hostname.toLowerCase())) {
      resolved.protocol = 'https:';
      resolved.hostname = 'shooflive.vip';
    }
    return resolved.toString();
  } catch {
    return '';
  }
}

export function canonicalShoofliveUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const normHost = SHOOFLIVE_HOSTS.has(host) ? 'shooflive.vip' : host;
    return `${u.protocol}//${normHost}${u.pathname.replace(/\/servers\/?$/i, '').replace(/\/+$/, '')}${u.search}`.toLowerCase();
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
  const arOrEn = normalized.match(/(?:الحلقة|الحلقه|حلقة|حلقه|episode|ep\.?)\s*(\d{1,4})/i);
  if (arOrEn) return String(Number(arOrEn[1]));
  const slug = normalized.match(/(?:s\d{1,2}e|[-_/]ep[-_]?|[-_/]e)(\d{1,4})(?:[-_/]|$)/i);
  if (slug) return String(Number(slug[1]));
  return undefined;
}

export function inferShoofliveType(url: string, title = '', fallback: MediaType = 'series'): MediaType {
  const lowerUrl = url.toLowerCase();
  if (/\/movies?\//i.test(lowerUrl) || /\/film\//i.test(lowerUrl)) return 'movie';
  if (/\/episode\//i.test(lowerUrl)) return 'episode';
  if (/\/series\//i.test(lowerUrl) || /\/tvshow/i.test(lowerUrl)) return 'series';
  const combined = `${title} ${lowerUrl}`;
  if (/فيلم|فلم|movie|film/i.test(combined)) return 'movie';
  if (/الحلقة|حلقة|episode/i.test(combined)) return 'episode';
  return fallback;
}

export function stripServersSuffix(url: string): string {
  return url.replace(/\/servers\/?$/i, '/');
}

function pickBestSrcset(srcset?: string): string {
  if (!srcset) return '';
  const items = srcset
    .split(',')
    .map((part) => part.trim().split(/\s+/)[0])
    .filter(Boolean);
  return items[items.length - 1] || items[0] || '';
}

function extractImageUrl($el: cheerio.Cheerio<any>, baseUrl: string): string {
  const img = $el.is('img') ? $el : $el.find('img').first();
  const raw =
    img.attr('data-src') ||
    img.attr('data-img') ||
    img.attr('data-lazy-src') ||
    img.attr('data-original') ||
    pickBestSrcset(img.attr('data-srcset') || img.attr('srcset')) ||
    img.attr('src') ||
    $el.find('[data-src], [data-img], [data-bg]').first().attr('data-src') ||
    $el.find('[data-img]').first().attr('data-img') ||
    '';
  if (!raw || raw.startsWith('data:')) return '';
  return normalizeToShoofliveUrl(raw, baseUrl);
}

export async function fetchShoofliveHtml(
  targetUrl: string,
  headers: Record<string, string> = {},
  retries = 2,
  timeoutMs = 12000,
): Promise<{html: string; finalUrl: string; status: number}> {
  const normalizedTarget = normalizeToShoofliveUrl(targetUrl);
  if (!normalizedTarget || !isSafePublicMediaUrl(normalizedTarget)) {
    throw new Error('رابط غير صالح أو غير مسموح');
  }
  const u = new URL(normalizedTarget);
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(normalizedTarget, {
        redirect: 'follow',
        headers: {
          'User-Agent': SHOOFLIVE_UA,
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
      return {html, finalUrl: res.url || normalizedTarget, status: res.status};
    } catch (err) {
      lastErr = err;
      if (i < retries) {
        await new Promise((r) => setTimeout(r, 300 * (i + 1)));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('تعذر الاتصال بالمصدر الرئيسي');
}

export function detectShoofliveMaxPage(html: string): number {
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
 * Parses Hero slides from `.sl-show` pairing widescreen desktop `<picture class="sl-pic">`
 * with matching `<article class="sl-txt">`.
 */
export function parseShoofliveHero(html: string, baseUrl = SHOOFLIVE_PRIMARY_ORIGIN): MediaItem[] {
  const $ = cheerio.load(html);
  const pics = $('.sl-show picture.sl-pic');
  const texts = $('.sl-show article.sl-txt');
  const items: MediaItem[] = [];
  const seen = new Set<string>();

  texts.each((idx, node) => {
    const art = $(node);
    const link = art.find('a[href]').first();
    const rawHref = link.attr('href') || '';
    const url = stripServersSuffix(normalizeToShoofliveUrl(rawHref, baseUrl));
    if (!url || !isShoofliveUrl(url)) return;
    const canon = canonicalShoofliveUrl(url);
    if (seen.has(canon)) return;

    const pic = pics.eq(idx);
    const desktopImg = pic.find('img').first();
    const wideRaw =
      desktopImg.attr('src') ||
      desktopImg.attr('data-src') ||
      pickBestSrcset(desktopImg.attr('data-srcset') || desktopImg.attr('srcset')) ||
      '';
    const mobileSource = pic.find('source').first();
    const mobileRaw = mobileSource.attr('srcset') || mobileSource.attr('data-srcset') || '';

    const widePoster = wideRaw ? normalizeToShoofliveUrl(wideRaw, baseUrl) : '';
    const poster = mobileRaw
      ? normalizeToShoofliveUrl(mobileRaw.split(/\s+/)[0], baseUrl)
      : widePoster;

    if (!poster && !widePoster) return;

    const rawTitle =
      art.find('h2 img').attr('alt')?.trim() ||
      art.find('h2, h1, h3').first().text().trim() ||
      link.attr('title')?.trim() ||
      '';
    const title = sanitizeBrandText(rawTitle.replace(/\s+/g, ' ').trim());
    if (!title || title.length < 2) return;

    const rawDesc =
      art.find('p, .sl-desc, .sl-p').first().text().replace(/\s+/g, ' ').trim() || undefined;

    seen.add(canon);
    items.push({
      id: Buffer.from(url).toString('base64url'),
      title,
      url,
      poster: poster || widePoster,
      widePoster: widePoster || poster,
      type: inferShoofliveType(url, title, 'series'),
      description: rawDesc ? sanitizeBrandText(rawDesc) : undefined,
      pickReason: 'latest',
      sourceName: 'ميمي',
    });
  });

  return items;
}

/**
 * Parses media cards from Shooflive home sections (`article.hc`),
 * category/search grids (`article.sl-sc`), and generic fallback card layouts.
 */
export function parseShoofliveCards(
  html: string,
  baseUrl = SHOOFLIVE_PRIMARY_ORIGIN,
  fallbackType: MediaType = 'series',
): MediaItem[] {
  const $ = cheerio.load(html);
  const items: MediaItem[] = [];
  const seen = new Set<string>();

  const pushCard = (el: cheerio.Cheerio<any>) => {
    // Skip hero slides and news articles
    if (el.hasClass('sl-txt') || el.closest('.sl-show, .hs-news, header, footer').length > 0) {
      return;
    }

    const anchor = el.is('a') ? el : el.find('a[href]').first();
    const rawHref = anchor.attr('href') || '';
    const url = stripServersSuffix(normalizeToShoofliveUrl(rawHref, baseUrl));
    if (!url || !isShoofliveUrl(url)) return;

    // Ignore non-media pages
    if (
      /\/(about|privacy-policy|contact|terms|advertise|news|series-schedule|search|login|register|actor|page\/\d+|episodes\/?|tvshows\/?|films\/?)$/i.test(
        new URL(url).pathname,
      )
    ) {
      return;
    }
    if (!/\/(series|movies|episode|film|tvshow)\//i.test(url)) return;

    const canon = canonicalShoofliveUrl(url);
    if (seen.has(canon)) return;

    const poster = extractImageUrl(el, baseUrl);
    if (!poster) return;

    const titleFromCard =
      anchor.attr('title')?.trim() ||
      el.find('.hc-w, .hc-l, .title, .sl-t, h2, h3, h4').first().text().replace(/\s+/g, ' ').trim() ||
      el.find('img').first().attr('alt')?.trim() ||
      anchor.text().replace(/\s+/g, ' ').trim();

    const cleanTitle = sanitizeBrandText(titleFromCard.replace(/\s+/g, ' ').trim());
    if (!cleanTitle || cleanTitle.length < 2 || cleanTitle.length > 220) return;

    const type = inferShoofliveType(url, cleanTitle, fallbackType);
    const badgeEp = el.find('.hc-n b, .sl-ep b, .ep-num').first().text().trim();
    let episodeNumber = badgeEp ? toWesternDigits(badgeEp).replace(/\D+/g, '') || undefined : undefined;
    if (!episodeNumber && type === 'episode') {
      episodeNumber = extractEpisodeNumberFromAny(`${cleanTitle} ${decodeURIComponent(url)}`);
    }

    const rawBadge = el.find('.sl-badge, .ribbon, .badge, .sr-au, em.new').first().text().trim();
    const badge =
      rawBadge && !/شوف\s*لايف|shooflive/i.test(rawBadge) ? rawBadge.slice(0, 24) : undefined;

    seen.add(canon);
    items.push({
      id: Buffer.from(url).toString('base64url'),
      title: cleanTitle,
      url,
      poster,
      type,
      ...(episodeNumber ? {episodeNumber} : {}),
      ...(badge ? {badge} : {}),
      sourceName: 'ميمي',
    });
  };

  $('article.hc, article.sl-sc, .hs-eps article, .hs-films article, .hs-series article, article').each(
    (_, node) => {
      pushCard($(node));
    },
  );

  // Fallback for pages that render direct media card anchors without <article>
  if (items.length === 0) {
    $('main a[href*="/series/"], main a[href*="/movies/"], main a[href*="/episode/"], a[href*="/series/"]:has(img), a[href*="/movies/"]:has(img)').each(
      (_, node) => {
        pushCard($(node));
      },
    );
  }

  return items;
}

/**
 * Parses a specific section from Shooflive's homepage (`.hs-eps`, `.hs-films`, `.hs-series`).
 */
export function parseShoofliveHomeSection(
  html: string,
  sectionSelector: string,
  fallbackType: MediaType,
): MediaItem[] {
  const $ = cheerio.load(html);
  const sectionHtml = $(sectionSelector).html();
  if (!sectionHtml) return [];
  return parseShoofliveCards(sectionHtml, SHOOFLIVE_PRIMARY_ORIGIN, fallbackType);
}

/**
 * Extracts clean cast members (actor name from `<b>`, avoiding glued character role in `<small>`).
 */
export function parseShoofliveCast($: cheerio.CheerioAPI, pageUrl: string): {
  cast: string[];
  castLinks: CastMember[];
} {
  const cast: string[] = [];
  const castLinks: CastMember[] = [];
  const seen = new Set<string>();

  $('a[href*="/actor/"]').each((_, node) => {
    const a = $(node);
    const name = (
      a.find('b').first().text().trim() ||
      a.attr('title')?.trim() ||
      a.find('img').first().attr('alt')?.trim() ||
      a.clone().children('small').remove().end().text().trim()
    )
      .replace(/\s+/g, ' ')
      .replace(/،/g, '')
      .trim();

    if (!name || name.length < 2 || name.length > 60) return;
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);

    const rawHref = a.attr('href');
    const actorUrl = rawHref ? normalizeToShoofliveUrl(rawHref, pageUrl) : undefined;
    cast.push(name);
    castLinks.push({name, url: actorUrl});
  });

  return {cast: cast.slice(0, 20), castLinks: castLinks.slice(0, 20)};
}

/**
 * Parses full Shooflive Series detail page including clean cast + episodes sorted cleanly by season.
 */
function extractFullShoofliveStory($: cheerio.CheerioAPI): string {
  const isSeoBoilerplate = (text: string): boolean => {
    const t = text.trim();
    if (t.length < 25) return true;
    return /^(شاهد|مشاهدة)\s+(مسلسل|فيلم).*?(كاملة|مترجم|مدبلج|أون\s*لاين|اون\s*لاين)/i.test(t) &&
      t.length < 180;
  };
  const candidates: string[] = [];

  // 1. Primary full-length story containers on shooflive.vip (#kz-story / .wp-st / .st-bx)
  $('#kz-story, .wp-st, .st-bx, .sv-story, .story, .description, .synopsis, p.sv-d, [itemprop="description"]').each(
    (_, el) => {
      const node = $(el);
      const paragraphs = node
        .find('p')
        .map((__, p) => $(p).text().replace(/\s+/g, ' ').trim())
        .get()
        .filter((p) => p.length > 0 && !/^(تابعوا|اشترك|لمزيد)/i.test(p));
      const text = (paragraphs.length > 0 ? paragraphs.join(' ') : node.text().replace(/\s+/g, ' ').trim())
        .replace(/اقرأ المزيد.*$/i, '')
        .trim();
      if (text && !isSeoBoilerplate(text)) {
        candidates.push(sanitizeBrandText(text));
      }
    },
  );

  // 2. JSON-LD structured description (often fuller than og:description)
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).text() || '');
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        const desc = typeof item?.description === 'string' ? item.description.replace(/\s+/g, ' ').trim() : '';
        if (desc && !isSeoBoilerplate(desc)) {
          candidates.push(sanitizeBrandText(desc));
        }
      }
    } catch {
      // Ignore invalid JSON-LD
    }
  });

  // 3. Fallback meta descriptions only if no full body story was found
  for (const raw of [
    $('meta[property="og:description"]').attr('content'),
    $('meta[name="description"]').attr('content'),
  ]) {
    const t = String(raw || '').replace(/\s+/g, ' ').trim();
    if (t && !isSeoBoilerplate(t)) {
      candidates.push(sanitizeBrandText(t));
    }
  }

  if (candidates.length === 0) return '';
  // Prefer non-truncated, longest clean story
  candidates.sort((a, b) => {
    const aTrunc = /[…\.]{1,3}$/.test(a.trim()) ? 1 : 0;
    const bTrunc = /[…\.]{1,3}$/.test(b.trim()) ? 1 : 0;
    if (aTrunc !== bTrunc) return aTrunc - bTrunc;
    return b.length - a.length;
  });
  return candidates[0];
}

export function parseShoofliveSeriesDetail(html: string, seriesUrl: string): SeriesDetail {
  const $ = cheerio.load(html);
  const cleanSeriesUrl = stripServersSuffix(normalizeToShoofliveUrl(seriesUrl));

  const title = sanitizeBrandText(
    $('h1').first().text().replace(/\s+/g, ' ').trim() ||
      $('meta[property="og:title"]').attr('content')?.trim() ||
      'مسلسل',
  );

  const cover = normalizeToShoofliveUrl(
    $('meta[property="og:image"]').attr('content') ||
      $('img[src*="/uploads/thumbs/"]').first().attr('src') ||
      $('img[src*="/uploads/"]').not('[src*="/menu/"]').not('[src*="/actors/"]').first().attr('src') ||
      '',
    cleanSeriesUrl,
  );

  const story = extractFullShoofliveStory($);

  const {cast, castLinks} = parseShoofliveCast($, cleanSeriesUrl);

  const episodes: MediaItem[] = [];
  const seenEps = new Set<string>();
  const seriesSlugRaw = (() => {
    try {
      const seg = decodeURIComponent(new URL(cleanSeriesUrl).pathname).replace(/^\/+|\/+$/g, '').split('/').pop() || '';
      return seg.toLowerCase().replace(/^مسلسل-/, '').trim();
    } catch {
      return '';
    }
  })();

  const matchesCurrentSeries = (epHref: string): boolean => {
    if (!seriesSlugRaw || seriesSlugRaw.length < 2) return true;
    try {
      const epPath = decodeURIComponent(new URL(epHref).pathname).toLowerCase();
      return epPath.includes(seriesSlugRaw);
    } catch {
      return true;
    }
  };

  $('a[href*="/episode/"]').each((_, node) => {
    const a = $(node);
    if (a.closest('header, nav, footer, .sl-menu').length > 0) return;
    const rawHref = a.attr('href') || '';
    const href = stripServersSuffix(normalizeToShoofliveUrl(rawHref, cleanSeriesUrl));
    if (!href || !isShoofliveUrl(href)) return;
    if (!matchesCurrentSeries(href)) return;
    const canon = canonicalShoofliveUrl(href);
    if (seenEps.has(canon)) return;

    const rawText = (
      a.attr('title')?.trim() ||
      a.find('.title, h3, h4, b').first().text().trim() ||
      a.text().trim()
    )
      .replace(/\s+/g, ' ')
      .trim();

    if (/^شاهد الحلقة|^السابقة|^التالية|^كل الحلقات/i.test(rawText) && episodes.length > 0) {
      return;
    }

    const decoded = decodeURIComponent(href);
    const epNum = extractEpisodeNumberFromAny(`${rawText} ${decoded}`);
    const epPoster = extractImageUrl(a, cleanSeriesUrl) || cover;
    const epTitle = sanitizeBrandText(
      rawText && !/^شاهد الحلقة/i.test(rawText)
        ? rawText
        : `${title} الحلقة ${epNum || episodes.length + 1}`,
    );

    seenEps.add(canon);
    episodes.push({
      id: Buffer.from(href).toString('base64url'),
      title: epTitle,
      url: href,
      poster: epPoster,
      type: 'episode',
      ...(epNum ? {episodeNumber: epNum} : {}),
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
 * supporting radix up to 62 (used by VidSpeed, ArabHD, RedHD, Vidmoly, etc.).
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

export interface RawDiscoveredServer {
  name: string;
  label: string;
  src: string;
  fallbackPageUrl?: string;
  priority: number;
}

function getHostPriority(nameOrUrl: string): number {
  const low = nameOrUrl.toLowerCase();
  if (/anafast/.test(low)) return 1;
  if (/mp4plus/.test(low)) return 2;
  if (/vidspeed/.test(low)) return 3;
  if (/arab\s*hd|arabhd/.test(low)) return 4;
  if (/estream|arabveturk/.test(low)) return 5;
  if (/ok\.ru|\bok\b/.test(low)) return 6;
  if (/vk\.com|vkvideo|\bvk\b/.test(low)) return 7;
  if (/dailymotion/.test(low)) return 8;
  if (/streamwish|filemoon|vidmoly|uqload|mixdrop|dood/.test(low)) return 9;
  if (/voe/.test(low)) return 10;
  return 15;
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

  // 1. JWPlayer / VideoJS object sources: `{file: "...", label: "720p"}`
  for (const m of combined.matchAll(
    /["']?(?:file|src|source|hlsManifestUrl)["']?\s*[:=]\s*["']([^"'\s]+\.(?:m3u8|mp4)(?:\?[^"'\s]*)?)["'](?:\s*,\s*["']?label["']?\s*:\s*["']([^"']+)["'])?/gi,
  )) {
    addCandidate(m[1], /\.m3u8/i.test(m[1]) ? 'hls' : 'mp4', m[2]);
  }

  // 2. `var links = {"hls4": ..., "hls3": ..., "hls2": ...}`
  const linksMatch = combined.match(/var\s+links\s*=\s*(\{[^}]+\})/);
  if (linksMatch) {
    try {
      const parsed = JSON.parse(linksMatch[1]) as Record<string, string>;
      for (const k of ['hls4', 'hls2', 'hls3', 'hls']) {
        if (parsed[k]) addCandidate(parsed[k], 'hls', 'Multi-HD');
      }
    } catch {
      // Fallback below
    }
  }

  // 3. Inline `atob("...")` base64-encoded stream URLs
  for (const m of combined.matchAll(/atob\(\s*['"]([A-Za-z0-9+/=]{16,})['"]\s*\)/g)) {
    try {
      const dec = Buffer.from(m[1], 'base64').toString('utf8');
      if (/\.m3u8/i.test(dec)) addCandidate(dec, 'hls');
      else if (/\.mp4/i.test(dec)) addCandidate(dec, 'mp4');
    } catch {
      // Ignore malformed base64
    }
  }

  // 4. Relative `/.../*.m3u8` paths
  for (const m of combined.matchAll(/["'](\/[^"'\s]+\.m3u8(?:\?[^"'\s]*)?)["']/gi)) {
    addCandidate(m[1], 'hls');
  }

  // 5. Raw absolute/protocol-relative .m3u8 URLs
  for (const m of combined.matchAll(/(?:https?:)?\/\/[^"'\s<>\\]+\.m3u8(?:\?[^"'\s<>\\]*)?/gi)) {
    addCandidate(m[0], 'hls');
  }

  // 6. Raw absolute/protocol-relative .mp4 URLs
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
        headers: {'User-Agent': SHOOFLIVE_UA, Referer: ref},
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
 * Extracts wrapper URLs (`shooof.online/albaplayer/...`, `shooof.online/play/...`, direct iframes)
 * from a Shooflive episode or movie watch page HTML.
 */
export function extractPlayerWrappersFromWatchHtml(html: string, watchUrl: string): string[] {
  const wrappers = new Set<string>();

  const pushIframeSrcFromSnippet = (snippet: string) => {
    const m = snippet.match(/<iframe[^>]*src=["']([^"']+)["']/i);
    const candidate = m ? m[1] : snippet;
    const abs = normalizeToShoofliveUrl(candidate.replace(/\\\//g, '/'), watchUrl);
    if (abs && isSafePublicMediaUrl(abs) && !isAdOrTrackerUrl(abs)) {
      wrappers.add(abs);
    }
  };

  // 1. Primary mechanism: `window.pmEpisodeSources = ["<iframe src=\"https://shooof.online/albaplayer/...\">"]`
  const pmMatch = html.match(/window\.pmEpisodeSources\s*=\s*(\[[\s\S]*?\]);/);
  if (pmMatch) {
    try {
      const list = JSON.parse(pmMatch[1]) as unknown[];
      for (const entry of list) {
        if (typeof entry === 'string') {
          pushIframeSrcFromSnippet(entry);
        } else if (entry && typeof entry === 'object') {
          const obj = entry as {src?: string; url?: string; embed?: string; html?: string};
          const val = obj.src || obj.url || obj.embed || obj.html || '';
          if (val) pushIframeSrcFromSnippet(val);
        }
      }
    } catch {
      // Fallback regex scan below
    }
  }

  // 2. Regex scan for `shooof.online/albaplayer/...` or `/play/...`
  const unescaped = html.replace(/\\\//g, '/').replace(/\\u0022/gi, '"').replace(/\\u003C/gi, '<').replace(/\\u003E/gi, '>');
  for (const m of unescaped.matchAll(/https?:\/\/shooof\.online\/(?:albaplayer|play)\/[^"'\s<>\\]+/gi)) {
    const clean = m[0].replace(/&quot;.*$/i, '').trim();
    if (isSafePublicMediaUrl(clean)) wrappers.add(clean);
  }

  // 3. Direct iframes / data-* embed attributes on watch page
  const cleanedHtml = stripAdMarkupFromHtml(html);
  const $ = cheerio.load(cleanedHtml);
  $('iframe[src], iframe[data-src]').each((_, node) => {
    const src = $(node).attr('src') || $(node).attr('data-src') || '';
    if (src) pushIframeSrcFromSnippet(src);
  });
  $('[data-embed], [data-server-url], [data-video-url]').each((_, node) => {
    const el = $(node);
    const val = el.attr('data-embed') || el.attr('data-server-url') || el.attr('data-video-url') || '';
    if (/^https?:\/\//i.test(val) && !/\.(webp|jpg|jpeg|png|gif|svg)(\?|$)/i.test(val)) {
      pushIframeSrcFromSnippet(val);
    }
  });

  return [...wrappers];
}

/**
 * Fetches a Shooflive player wrapper (`shooof.online/albaplayer/...` or `/play/...`)
 * and returns every discovered embed server from `<script id="sp-data">` or HTML fallback.
 */
export async function fetchServersFromShoofWrapper(
  wrapperUrl: string,
  parentOrigin = `${SHOOFLIVE_PRIMARY_ORIGIN}/`,
): Promise<RawDiscoveredServer[]> {
  if (!isSafePublicMediaUrl(wrapperUrl)) return [];
  try {
    const {html, finalUrl} = await fetchShoofliveHtml(
      wrapperUrl,
      {Referer: parentOrigin},
      1,
      9500,
    );
    const discovered: RawDiscoveredServer[] = [];
    const seen = new Set<string>();

    const pushServer = (name: string, src: string, fallbackPageUrl?: string) => {
      const cleanSrc = sanitizeEmbedUrl(src);
      if (!cleanSrc || isAdOrTrackerUrl(cleanSrc)) return;
      if (/shooof\.online\/(?:albaplayer|play)\//i.test(cleanSrc)) return;
      const key = `${name.toLowerCase()}::${cleanSrc.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      const cleanName = name.trim() || `srv-${discovered.length + 1}`;
      discovered.push({
        name: cleanName,
        label: cleanName,
        src: cleanSrc,
        fallbackPageUrl,
        priority: getHostPriority(`${cleanName} ${cleanSrc}`),
      });
    };

    // 1. Primary structured server list: `<script id="sp-data">{"servers":[...]}</script>`
    const spMatch = html.match(/<script[^>]*id=["']sp-data["'][^>]*>([\s\S]*?)<\/script>/i);
    const pendingFallbackPages: Array<{name: string; url: string}> = [];

    if (spMatch) {
      try {
        const parsed = JSON.parse(spMatch[1]) as {
          servers?: Array<{name?: string; type?: string; src?: string; url?: string}>;
        };
        for (const srv of parsed.servers || []) {
          const sName = (srv.name || '').trim() || `srv-${discovered.length + 1}`;
          if (srv.src && /^https?:\/\//i.test(srv.src)) {
            pushServer(sName, srv.src, srv.url);
          } else if (srv.url && /^https?:\/\//i.test(srv.url)) {
            pendingFallbackPages.push({name: sName, url: srv.url});
          }
        }
      } catch {
        // Fallback to HTML parsing below
      }
    }

    // 2. If any `sp-data` server only had a `?serv=N` URL, resolve its iframe cleanly in parallel
    if (pendingFallbackPages.length > 0) {
      const wrapperOrigin = `${new URL(finalUrl).origin}/`;
      const resolved = await Promise.allSettled(
        pendingFallbackPages.slice(0, 6).map(async (p) => {
          const sub = await fetchShoofliveHtml(p.url, {Referer: wrapperOrigin}, 0, 7000);
          const $sub = cheerio.load(sub.html);
          const iframeSrc =
            $sub('iframe[src]').first().attr('src') ||
            $sub('noscript iframe[src]').first().attr('src') ||
            '';
          if (iframeSrc) return {name: p.name, src: iframeSrc, url: p.url};
          return null;
        }),
      );
      for (const r of resolved) {
        if (r.status === 'fulfilled' && r.value) {
          pushServer(r.value.name, r.value.src, r.value.url);
        }
      }
    }

    // 3. HTML fallback if wrapper had no `sp-data` script
    if (discovered.length === 0) {
      const $ = cheerio.load(html);
      $('noscript iframe[src], iframe[src], a.sp-key[href]').each((_, node) => {
        const el = $(node);
        const src = el.attr('src') || el.attr('href') || '';
        const name = el.text().trim() || `srv-${discovered.length + 1}`;
        if (src && !/shooof\.online\/(?:albaplayer|play)\//i.test(src)) {
          pushServer(name, src);
        }
      });
    }

    return discovered.sort((a, b) => a.priority - b.priority);
  } catch {
    return [];
  }
}

/**
 * Resolves a single embed server URL (AnaFast, MP4Plus, VidSpeed, OK.ru, VK, Mail.ru, etc.)
 * into clean, ad-free playable HLS / MP4 / safe-iframe streams.
 */
export async function resolveShoofliveServer(
  name: string,
  embedUrl: string,
  parentReferer = 'https://shooof.online/',
): Promise<ResolvedStream> {
  const cleanUrl = sanitizeEmbedUrl(embedUrl);
  const safeName = (name || 'srv').trim();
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

  // OK.ru direct ad-free HLS / MP4 extraction
  if (/ok\.ru\/videoembed/i.test(cleanUrl)) {
    try {
      const {html} = await fetchShoofliveHtml(cleanUrl, {Referer: 'https://ok.ru/'}, 1, 7000);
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
      // Fallback to iframe check below
    }
  }

  // Cloud Mail.ru direct MP4 extraction
  if (/cloud\.mail\.ru\/public\//i.test(cleanUrl)) {
    try {
      const {html} = await fetchShoofliveHtml(cleanUrl, {Referer: 'https://cloud.mail.ru/'}, 1, 7500);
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

  try {
    const {html, finalUrl} = await fetchShoofliveHtml(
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

    // 1. Prioritize direct HLS playlist (with CORS & IP-binding awareness)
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

    // If HLS exists cleanly in page/packer but probe hit CDN header check, return via HLS proxy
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

    // 2. Direct MP4 stream via byte-range proxy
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

    // 3. Safe sandboxed iframe fallback ONLY if no anti-sandbox trap
    if (!hasAntiSandboxTrap(html) && !/shooof\.online\/(?:albaplayer|play)\//i.test(cleanUrl)) {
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
 * Full Shooflive Server Fetcher Script:
 * Given ANY Shooflive watch URL (episode or movie), discovers all player wrappers,
 * extracts every server from `sp-data` / HTML, resolves direct HLS/MP4 streams in parallel,
 * filters ads & offline hosts, and registers discovered servers with Server Monitor.
 */
export async function fetchAndResolveAllShoofliveServers(
  watchUrl: string,
  options: {
    disabledServers?: string[];
    serverOrder?: string[];
    watchHtml?: string;
  } = {},
): Promise<{
  servers: WatchServer[];
  resolvedStreams: ResolvedStream[];
  wrappers: string[];
}> {
  const html = options.watchHtml ?? (await fetchShoofliveHtml(watchUrl)).html;
  const watchOrigin = `${new URL(normalizeToShoofliveUrl(watchUrl)).origin}/`;
  const wrappers = extractPlayerWrappersFromWatchHtml(html, watchUrl);

  const rawServers: RawDiscoveredServer[] = [];
  const directUrlsFromWrappers: string[] = [];

  const wrapperTargets = wrappers.filter((u) => /shooof\.online\/(?:albaplayer|play)\//i.test(u));
  const otherTargets = wrappers.filter((u) => !/shooof\.online\/(?:albaplayer|play)\//i.test(u));

  // Unwrap all `shooof.online/albaplayer` / `/play/` multi-server hubs in parallel
  if (wrapperTargets.length > 0) {
    const settledWrappers = await Promise.allSettled(
      wrapperTargets.slice(0, 4).map((w) => fetchServersFromShoofWrapper(w, watchOrigin)),
    );
    for (const r of settledWrappers) {
      if (r.status === 'fulfilled') rawServers.push(...r.value);
    }
  }

  for (let i = 0; i < otherTargets.length; i++) {
    const src = otherTargets[i];
    if (/\.m3u8|\.mp4/i.test(src)) {
      directUrlsFromWrappers.push(src);
    } else {
      rawServers.push({
        name: `srv-${rawServers.length + 1}`,
        label: `سيرفر ميمي ${rawServers.length + 1}`,
        src,
        priority: getHostPriority(src),
      });
    }
  }

  // Deduplicate discovered raw servers
  const dedupedRaw: RawDiscoveredServer[] = [];
  const seenSrc = new Set<string>();
  for (const s of rawServers) {
    const key = s.src.toLowerCase();
    if (seenSrc.has(key)) continue;
    seenSrc.add(key);
    dedupedRaw.push(s);
  }

  const disabledSet = new Set((options.disabledServers || []).map((s) => s.toLowerCase()));
  const orderMap = new Map((options.serverOrder || []).map((s, idx) => [s.toLowerCase(), idx]));

  const filteredOrdered = dedupedRaw
    .filter((s) => !disabledSet.has(s.name.toLowerCase()))
    .sort((a, b) => {
      const oa = orderMap.get(a.name.toLowerCase()) ?? 50 + a.priority;
      const ob = orderMap.get(b.name.toLowerCase()) ?? 50 + b.priority;
      return oa - ob;
    });

  // Resolve all candidate servers in parallel
  const settledStreams = await Promise.allSettled(
    filteredOrdered.slice(0, 10).map((srv) =>
      resolveShoofliveServer(srv.name, srv.src, wrapperTargets[0] || watchOrigin),
    ),
  );

  const candidates: ResolvedStream[] = [];
  for (const directUrl of directUrlsFromWrappers) {
    const isHls = /\.m3u8/i.test(directUrl);
    candidates.push({
      name: isHls ? 'direct-hls' : 'direct-mp4',
      label: isHls ? 'بث مباشر HD' : 'بث مباشر MP4',
      mode: isHls ? 'hls' : 'mp4',
      url: isHls ? directUrl : `/api/proxy-mp4?url=${encodeURIComponent(directUrl)}`,
      proxyUrl: isHls ? `/api/hls-proxy?url=${encodeURIComponent(directUrl)}` : undefined,
      quality: isHls ? 'Multi-HD HLS' : 'HD MP4',
      isAdFree: true,
    });
  }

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
    const matched = finalResolved.find(
      (r) => r.name.toLowerCase() === s.name.toLowerCase(),
    );
    return {
      name: s.name,
      label: matched?.label || `سيرفر ميمي ${idx + 1} · ${/mp4plus/i.test(s.name) ? 'سريع MP4' : 'بث مباشر HD'}`,
      id: s.src,
      priority: idx + 1,
      kind:
        matched?.mode === 'hls'
          ? 'hls-capable'
          : matched?.mode === 'mp4'
            ? 'mp4-capable'
            : /anafast|vidspeed/i.test(s.name)
              ? 'hls-capable'
              : /mp4plus/i.test(s.name)
                ? 'mp4-capable'
                : 'embed',
    };
  });

  return {servers: watchServers, resolvedStreams: finalResolved, wrappers};
}

/**
 * Fetches full Shooflive Watch detail (episode or movie), including series link,
 * cast, sibling episodes, and discovered watch servers.
 */
export async function scrapeShoofliveWatchDetail(
  watchUrl: string,
  options: {disabledServers?: string[]; serverOrder?: string[]} = {},
): Promise<WatchDetail> {
  const cleanUrl = stripServersSuffix(normalizeToShoofliveUrl(watchUrl));
  const {html} = await fetchShoofliveHtml(cleanUrl);
  const $ = cheerio.load(html);

  const title = sanitizeBrandText(
    $('h1').first().text().replace(/\s+/g, ' ').trim() ||
      $('meta[property="og:title"]').attr('content')?.trim() ||
      'مشاهدة',
  );

  const poster = normalizeToShoofliveUrl(
    $('meta[property="og:image"]').attr('content') ||
      $('img[src*="/uploads/thumbs/"]').first().attr('src') ||
      '',
    cleanUrl,
  );

  const story = extractFullShoofliveStory($);

  const {cast, castLinks} = parseShoofliveCast($, cleanUrl);

  const itemType: WatchDetail['type'] = /\/movies?\//i.test(cleanUrl) ? 'movie' : 'episode';

  // Detect parent series link cleanly (avoiding nav/trending promos)
  let seriesUrl: string | undefined;
  let seriesTitle: string | undefined;
  if (itemType === 'episode') {
    $('a[href*="/series/"]').each((_, node) => {
      if (seriesUrl) return;
      const a = $(node);
      if (a.closest('header, nav, footer, .sl-menu').length > 0) return;
      const rawHref = a.attr('href') || '';
      const text = a.text().replace(/\s+/g, ' ').trim();
      if (/^كل الحلقات/i.test(text) || /#episodes$/i.test(rawHref)) {
        seriesUrl = normalizeToShoofliveUrl(rawHref.replace(/#.*$/, ''), cleanUrl);
        return;
      }
      if (/^مسلسل\s+/i.test(text)) {
        seriesUrl = normalizeToShoofliveUrl(rawHref.replace(/#.*$/, ''), cleanUrl);
        seriesTitle = sanitizeBrandText(text);
      }
    });
  }

  // Extract the canonical series slug so sidebar/footer links from other series are strictly excluded
  const targetSeriesSlug = (() => {
    if (!seriesUrl) return '';
    try {
      const seg = decodeURIComponent(new URL(seriesUrl).pathname).replace(/^\/+|\/+$/g, '').split('/').pop() || '';
      return seg.toLowerCase().replace(/^مسلسل-/, '').trim();
    } catch {
      return '';
    }
  })();

  const episodes: MediaItem[] = [];
  const seenEps = new Set<string>();
  if (itemType === 'episode') {
    $('a[href*="/episode/"]').each((_, node) => {
      const a = $(node);
      if (a.closest('header, nav, footer, .sl-menu').length > 0) return;
      const rawHref = a.attr('href') || '';
      if (/\/servers\/?$/i.test(rawHref)) return;
      const href = stripServersSuffix(normalizeToShoofliveUrl(rawHref, cleanUrl));
      if (!href || !isShoofliveUrl(href)) return;
      if (targetSeriesSlug && targetSeriesSlug.length >= 2) {
        try {
          const epPath = decodeURIComponent(new URL(href).pathname).toLowerCase();
          if (!epPath.includes(targetSeriesSlug)) return;
        } catch {
          return;
        }
      }
      const canon = canonicalShoofliveUrl(href);
      if (seenEps.has(canon)) return;

      const rawText = (a.attr('title') || a.text()).replace(/\s+/g, ' ').trim();
      if (/^(السابقة|التالية|الحلقات)$/i.test(rawText)) return;
      const epNum = extractEpisodeNumberFromAny(`${rawText} ${decodeURIComponent(href)}`);
      if (!epNum) return;
      const epPoster = extractImageUrl(a, cleanUrl) || poster;
      seenEps.add(canon);
      episodes.push({
        id: Buffer.from(href).toString('base64url'),
        title: sanitizeBrandText(rawText || `${seriesTitle || title} الحلقة ${epNum}`),
        url: href,
        poster: epPoster,
        type: 'episode',
        episodeNumber: epNum,
        sourceName: 'ميمي',
      });
    });
  }

  // Extract discovered servers from `shooof.online/albaplayer` wrapper directly using page HTML
  const {servers} = await fetchAndResolveAllShoofliveServers(cleanUrl, {
    watchHtml: html,
    disabledServers: options.disabledServers,
    serverOrder: options.serverOrder,
  });

  let finalEpisodes = episodes;
  let seasons = undefined;
  if (itemType === 'episode') {
    if (seriesUrl) {
      try {
        const srHtml = (await fetchShoofliveHtml(seriesUrl, {}, 1, 9000)).html;
        const srDetail = parseShoofliveSeriesDetail(srHtml, seriesUrl);
        if (!seriesTitle && srDetail.title) seriesTitle = srDetail.title;
        if (srDetail.episodes.length >= finalEpisodes.length) {
          finalEpisodes = srDetail.episodes;
          seasons = srDetail.seasons;
        }
      } catch {
        // Optional series fallback
      }
    }
    if (!seasons && finalEpisodes.length > 0) {
      const grouped = groupEpisodesBySeason(finalEpisodes, seriesTitle || title);
      finalEpisodes = grouped.orderedEpisodes;
      seasons = grouped.seasons;
    }
  } else {
    finalEpisodes = [];
  }

  const targetCanon = canonicalShoofliveUrl(cleanUrl);
  const idx =
    itemType === 'episode'
      ? finalEpisodes.findIndex((e) => canonicalShoofliveUrl(e.url) === targetCanon)
      : -1;
  const prevEpisode = idx > 0 ? finalEpisodes[idx - 1] : null;
  const nextEpisode = idx >= 0 && idx < finalEpisodes.length - 1 ? finalEpisodes[idx + 1] : null;
  const episodeNumber =
    itemType === 'episode' ? extractEpisodeNumberFromAny(`${title} ${decodeURIComponent(cleanUrl)}`) : undefined;

  return {
    title,
    url: cleanUrl,
    type: itemType,
    poster,
    story,
    cast,
    castLinks,
    seriesTitle,
    seriesUrl,
    episodeNumber,
    servers,
    episodes: finalEpisodes,
    seasons,
    prevEpisode,
    nextEpisode,
  };
}

/**
 * Fetches a single real page from an allowlisted Shooflive section and detects totalPages.
 */
export async function fetchShoofliveSectionPage(
  def: ShoofliveCategoryDef,
  page = 1,
): Promise<{items: MediaItem[]; page: number; totalPages: number}> {
  const safePage = Math.max(1, Math.min(250, Math.floor(page) || 1));
  const targetUrl =
    safePage === 1
      ? `${SHOOFLIVE_PRIMARY_ORIGIN}${def.path}`
      : `${SHOOFLIVE_PRIMARY_ORIGIN}${def.path}page/${safePage}/`;
  const {html} = await fetchShoofliveHtml(targetUrl, {}, 2, 12000);
  const totalPages = Math.max(safePage === 1 ? 1 : safePage, detectShoofliveMaxPage(html));
  const fallbackType: MediaType =
    def.targetType === 'movies' ? 'movie' : def.targetType === 'latest' ? 'episode' : 'series';
  const rawItems = parseShoofliveCards(html, targetUrl, fallbackType);
  const items =
    def.id === 'sl_short_series'
      ? rawItems.map((it) => ({...it, type: 'series' as const}))
      : rawItems;
  return {items, page: safePage, totalPages};
}

/**
 * Fetches ALL real pages of an allowlisted Shooflive section in polite parallel batches.
 */
export async function fetchShoofliveSectionFull(
  def: ShoofliveCategoryDef,
  maxPagesCap = 25,
): Promise<{items: MediaItem[]; totalPages: number; pagesFetched: number; complete: boolean}> {
  const first = await fetchShoofliveSectionPage(def, 1);
  const actualTotalPages = Math.max(1, first.totalPages);
  const targetPages = Math.min(actualTotalPages, Math.max(1, maxPagesCap));
  const seen = new Set<string>();
  const collected: MediaItem[] = [];
  const pushUnique = (list: MediaItem[]) => {
    for (const item of list) {
      const c = canonicalShoofliveUrl(item.url);
      if (!seen.has(c)) {
        seen.add(c);
        collected.push(item);
      }
    }
  };
  pushUnique(first.items);

  let pagesFetched = 1;
  if (targetPages > 1) {
    const batchSize = 3;
    const prevSigs = new Set<string>([
      first.items.map((i) => canonicalShoofliveUrl(i.url)).sort().join('|'),
    ]);
    let stopEarly = false;

    for (let start = 2; start <= targetPages && !stopEarly; start += batchSize) {
      const pageNums: number[] = [];
      for (let p = start; p < start + batchSize && p <= targetPages; p++) {
        pageNums.push(p);
      }
      const batchRes = await Promise.allSettled(
        pageNums.map((p) => fetchShoofliveSectionPage(def, p)),
      );
      for (const r of batchRes) {
        if (r.status !== 'fulfilled') continue;
        const pageItems = r.value.items;
        if (pageItems.length === 0) {
          stopEarly = true;
          continue;
        }
        const sig = pageItems.map((i) => canonicalShoofliveUrl(i.url)).sort().join('|');
        if (sig && prevSigs.has(sig)) {
          stopEarly = true;
          continue;
        }
        prevSigs.add(sig);
        pagesFetched += 1;
        pushUnique(pageItems);
      }
    }
  }

  return {
    items: collected,
    totalPages: actualTotalPages,
    pagesFetched,
    complete: pagesFetched >= actualTotalPages,
  };
}

/**
 * Fetches paginated category hubs from Shooflive concurrently (polite concurrency limit)
 * with real totalPages metadata so the UI shows authentic section sizes.
 */
export async function fetchShoofliveCategorySections(
  dedupeFilter?: (items: MediaItem[]) => MediaItem[],
): Promise<CustomSectionCatalog[]> {
  const results: CustomSectionCatalog[] = [];
  const limit = 3;
  let idx = 0;

  const workers = Array.from({length: Math.min(limit, SHOOFLIVE_CATEGORIES.length)}, async () => {
    while (idx < SHOOFLIVE_CATEGORIES.length) {
      const def = SHOOFLIVE_CATEGORIES[idx++];
      try {
        const collected: MediaItem[] = [];
        const seen = new Set<string>();
        let detectedTotalPages = 1;
        const pageCount = Math.max(1, def.pages || 1);
        for (let p = 1; p <= pageCount; p++) {
          const url =
            p === 1
              ? `${SHOOFLIVE_PRIMARY_ORIGIN}${def.path}`
              : `${SHOOFLIVE_PRIMARY_ORIGIN}${def.path}page/${p}/`;
          try {
            const {html} = await fetchShoofliveHtml(url, {}, 1, 10000);
            if (p === 1) {
              detectedTotalPages = Math.max(1, detectShoofliveMaxPage(html));
            }
            const fallbackType: MediaType =
              def.targetType === 'movies' ? 'movie' : def.targetType === 'latest' ? 'episode' : 'series';
            for (const item of parseShoofliveCards(html, url, fallbackType)) {
              const normalized =
                def.id === 'sl_short_series' ? {...item, type: 'series' as const} : item;
              const c = canonicalShoofliveUrl(normalized.url);
              if (!seen.has(c)) {
                seen.add(c);
                collected.push(normalized);
              }
            }
            if (p >= detectedTotalPages) break;
          } catch {
            break;
          }
        }
        const finalItems = dedupeFilter ? dedupeFilter(collected) : collected;
        if (finalItems.length > 0) {
          results.push({
            id: def.id,
            title: def.title,
            subtitle: def.subtitle,
            totalPages: detectedTotalPages,
            totalCount: finalItems.length,
            items: finalItems.slice(0, 60),
          });
        }
      } catch {
        // Continue remaining sections cleanly
      }
    }
  });

  await Promise.all(workers);

  const orderMap = new Map(SHOOFLIVE_CATEGORIES.map((c, i) => [c.id, i]));
  return results.sort((a, b) => (orderMap.get(a.id) ?? 99) - (orderMap.get(b.id) ?? 99));
}

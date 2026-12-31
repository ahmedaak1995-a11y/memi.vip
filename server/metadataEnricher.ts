import type {CastMember} from '../src/types.ts';
import {recordWorkCast} from './actorIndex.ts';
import {
  fetchCastWithPhotosForWork,
  lookupKnownTrTitle,
  cleanArabicSeriesQuery,
  extractLatinTitleFromUrlOrStory,
} from './actorEnricher.ts';
import {
  getIndexedMoviesListForEnrichment,
  getIndexedSeriesListForEnrichment,
  getMetadataEnrichmentStats,
  saveFullCatalogToDisk,
  updateMovieMetadataInIndex,
  updateSeriesMetadataInIndex,
} from './fullCatalogCrawler.ts';
import {fetchShoofliveHtml, isSafePublicMediaUrl, isShoofliveUrl, parseShoofliveSeriesDetail} from './shoofliveEngine.ts';

const ALLOWED_WIKI_HOSTS = new Set([
  'ar.wikipedia.org',
  'tr.wikipedia.org',
  'en.wikipedia.org',
]);

const USER_AGENT = 'MimiTVPlatform/1.0 (https://mimi.tv; contact@mimi.tv)';

export interface MetadataEnricherProgress {
  running: boolean;
  totalItems: number;
  processedItems: number;
  storiesUpdated: number;
  castsUpdated: number;
  yearsUpdated: number;
  currentTitle: string;
  lastMessage: string;
  startedAt: number | null;
  completedAt: number | null;
}

const progress: MetadataEnricherProgress = {
  running: false,
  totalItems: 0,
  processedItems: 0,
  storiesUpdated: 0,
  castsUpdated: 0,
  yearsUpdated: 0,
  currentTitle: '',
  lastMessage: 'جاهز لجلب الوصف والممثلين وسنوات الإنتاج الفعلية لكل عمل',
  startedAt: null,
  completedAt: null,
};

let activePromise: Promise<MetadataEnricherProgress> | null = null;

export function getMetadataEnricherStatus(): MetadataEnricherProgress {
  return {...progress};
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWikiJson(url: string, timeoutMs = 10000): Promise<Record<string, unknown> | null> {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !ALLOWED_WIKI_HOSTS.has(u.hostname.toLowerCase())) {
      return null;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(u.toString(), {
        headers: {'User-Agent': USER_AGENT, Accept: 'application/json'},
        signal: ctrl.signal,
      });
      if (!res.ok) return null;
      return (await res.json()) as Record<string, unknown>;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

function normalizeForMatch(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\b(مسلسل|فيلم|dizi|film|tv|series)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleScore(qTitle: string, candTitle: string): number {
  const q = normalizeForMatch(qTitle);
  const c = normalizeForMatch(candTitle);
  if (!q || !c) return 0;
  if (q === c) return 100;
  if (c.startsWith(q) && c.length <= q.length + 14) return 88;
  if (q.startsWith(c) && q.length <= c.length + 14) return 80;
  const qTokens = q.split(' ').filter((t) => t.length >= 2);
  const cTokens = new Set(c.split(' ').filter((t) => t.length >= 2));
  if (qTokens.length === 0 || cTokens.size === 0) return 0;
  let overlap = 0;
  for (const t of qTokens) if (cTokens.has(t)) overlap += 1;
  const ratio = overlap / Math.max(qTokens.length, cTokens.size);
  if (overlap === qTokens.length && ratio >= 0.6) return 82;
  if (ratio >= 0.7) return Math.round(ratio * 85);
  return 0;
}

const MONTH_MAP: Record<string, number> = {
  // Turkish
  ocak: 1, şubat: 2, subat: 2, mart: 3, nisan: 4, mayıs: 5, mayis: 5,
  haziran: 6, temmuz: 7, ağustos: 8, agustos: 8, eylül: 9, eylul: 9,
  ekim: 10, kasım: 11, kasim: 11, aralık: 12, aralik: 12,
  // Arabic
  يناير: 1, 'كانون الثاني': 1, فبراير: 2, شباط: 2, مارس: 3, آذار: 3,
  أبريل: 4, ابريل: 4, نيسان: 4, مايو: 5, أيار: 5, يونيو: 6, حزيران: 6,
  يوليو: 7, تموز: 7, أغسطس: 8, اغسطس: 8, آب: 8, سبتمبر: 9, أيلول: 9,
  أكتوبر: 10, اكتوبر: 10, تشرين: 10, نوفمبر: 11, ديسمبر: 12,
  // English
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

function parseReleaseDateFromWikitext(wikitext: string, extractText?: string): {
  year?: number;
  date?: string;
  timestamp?: number;
} {
  const currentYear = new Date().getFullYear() + 1;
  const isValidYear = (y: number) => y >= 1975 && y <= currentYear;

  const extractFromSnippet = (text: string) => {
    // Pattern 1: {{Start date|YYYY|MM|DD}} or {{Başlangıç tarihi|YYYY|MM|DD}}
    const tpl = text.match(/\{\{(?:start date|başlangıç tarihi|yayın tarihi|تاريخ البداية|تاريخ الإصدار)[^|}]*\|(\d{4})(?:\|(\d{1,2}))?(?:\|(\d{1,2}))?/i);
    if (tpl) {
      const y = parseInt(tpl[1], 10);
      const m = tpl[2] ? Math.min(12, Math.max(1, parseInt(tpl[2], 10))) : 1;
      const d = tpl[3] ? Math.min(28, Math.max(1, parseInt(tpl[3], 10))) : 1;
      if (isValidYear(y)) {
        return {
          year: y,
          date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
          timestamp: y * 10000 + m * 100 + d,
        };
      }
    }

    // Pattern 2: DD Month YYYY (TR/AR/EN)
    const dmy = text.match(/\b(\d{1,2})\s+([\p{L}]+)\s+(19\d{2}|20\d{2})\b/iu);
    if (dmy) {
      const d = Math.min(28, Math.max(1, parseInt(dmy[1], 10)));
      const mName = dmy[2].toLowerCase();
      const y = parseInt(dmy[3], 10);
      const m = MONTH_MAP[mName] || 1;
      if (isValidYear(y)) {
        return {
          year: y,
          date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
          timestamp: y * 10000 + m * 100 + d,
        };
      }
    }

    // Pattern 3: bare year YYYY
    const ym = text.match(/\b(20[0-2]\d|19[7-9]\d)\b/);
    if (ym) {
      const y = parseInt(ym[1], 10);
      if (isValidYear(y)) {
        return {year: y, date: `${y}-01-01`, timestamp: y * 10000 + 101};
      }
    }
    return null;
  };

  if (wikitext) {
    const paramPatterns = [
      /^\s*\|\s*(?:yayın[_ ]tarihi|ilk[_ ]gösterim|yayın[_ ]yılı|tarih|yıl|vizyon[_ ]tarihi|çıkış[_ ]tarihi)\s*=\s*(.+)$/gim,
      /^\s*\|\s*(?:أول عرض|تاريخ البث|تاريخ الصدور|بث|سنة الإنتاج|العرض الأول|تاريخ العرض)\s*=\s*(.+)$/gim,
      /^\s*\|\s*(?:first_aired|released|release_date|airdate|start_date)\s*=\s*(.+)$/gim,
    ];
    for (const pat of paramPatterns) {
      let match: RegExpExecArray | null;
      while ((match = pat.exec(wikitext)) !== null) {
        const res = extractFromSnippet(match[1]);
        if (res) return res;
      }
    }
  }

  // Fallback to article extract intro text (e.g. "2023–2024", "عام 2022")
  if (extractText) {
    const intro = extractText.slice(0, 500);
    const res = extractFromSnippet(intro);
    if (res) return res;
  }

  return {};
}

function cleanArabicStory(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/\s+/g, ' ')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/مشاهدة\s+وتحميل[^.!\n]*[.!\n]?/gi, '')
    .replace(/قصة\s+عشق|3iskk?|3ashiq|شوف\s*لايف|shooflive/gi, '')
    .replace(/اون\s*لاين|أون\s*لاين|بجودة\s+عالية|كاملة\s+مترجمة/gi, '')
    .trim();
  if (cleaned.length < 30) return undefined;
  if (cleaned.length > 520) {
    const cut = cleaned.slice(0, 490);
    const lastDot = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('،'));
    return (lastDot > 240 ? cut.slice(0, lastDot + 1) : `${cut}...`).trim();
  }
  return cleaned;
}

async function fetchWikiMetadata(params: {
  title: string;
  url: string;
  story?: string;
  type: 'series' | 'movie';
}): Promise<{
  story?: string;
  releaseYear?: number;
  releaseDate?: string;
  releaseTimestamp?: number;
}> {
  const cleanAr = cleanArabicSeriesQuery(params.title);
  const latinCandidates = extractLatinTitleFromUrlOrStory(params.url, params.story);
  const knownTr = lookupKnownTrTitle(cleanAr);
  if (knownTr && !latinCandidates.includes(knownTr)) {
    latinCandidates.unshift(knownTr);
  }

  let matchedLang: 'tr' | 'ar' | 'en' | null = null;
  let matchedTitle: string | null = null;
  let arLangTitle: string | null = null;
  let wikitext = '';
  let arExtract: string | undefined;
  let otherExtract: string | undefined;

  const trySearch = async (lang: 'tr' | 'ar' | 'en', query: string, expected: string) => {
    const sUrl =
      `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=` +
      `${encodeURIComponent(query)}&srlimit=5&format=json`;
    const data = await fetchWikiJson(sUrl);
    const results = ((data?.query as {search?: Array<{title: string; snippet?: string}>})?.search || [])
      .filter((r) => Boolean(r?.title));
    const ranked = results
      .map((r) => {
        let sc = titleScore(expected, r.title);
        if (/\((?:dizi|مسلسل|film|فيلم|TV series)\)/i.test(r.title)) sc += 16;
        if (/(dizi|مسلسل|فيلم|oyuncu|series|film)/i.test(r.snippet || '')) sc += 6;
        if (/(bölümleri|list of|episodes|soundtrack|شخصيات|قائمة حلقات)/i.test(r.title)) sc -= 40;
        return {title: r.title, score: sc};
      })
      .filter((r) => r.score >= 70)
      .sort((a, b) => b.score - a.score);

    if (ranked.length === 0) return false;
    const cand = ranked[0];
    const langLinks = lang !== 'ar' ? '|langlinks&lllang=ar&lllimit=1' : '';
    const detailUrl =
      `https://${lang}.wikipedia.org/w/api.php?action=query&prop=revisions|extracts${langLinks}` +
      `&rvprop=content&rvslots=main&rvsection=0&exintro=1&explaintext=1&exsentences=5&redirects=1&titles=` +
      `${encodeURIComponent(cand.title)}&format=json`;
    const detail = await fetchWikiJson(detailUrl, 12000);
    const pages = (detail?.query as {
      pages?: Record<
        string,
        {
          title?: string;
          extract?: string;
          langlinks?: Array<{lang: string; '*': string}>;
          revisions?: Array<{slots?: {main?: {'*'?: string}}}>;
        }
      >;
    })?.pages;
    if (!pages) return false;
    const page = Object.values(pages)[0];
    const wt = page?.revisions?.[0]?.slots?.main?.['*'] || '';
    if (!/(مسلسل|فيلم|درام|حلقات|بطولة|dizi|film|oyuncular|başroller|infobox\s+television|infobox\s+film|tv\s+series)/i.test(wt.slice(0, 2600))) {
      return false;
    }

    matchedLang = lang;
    matchedTitle = page.title || cand.title;
    wikitext = wt;
    if (lang === 'ar') {
      arExtract = page.extract;
    } else {
      otherExtract = page.extract;
      const ll = (page.langlinks || []).find((l) => l.lang === 'ar');
      if (ll?.['*']) arLangTitle = ll['*'];
    }
    return true;
  };

  // 1. Try Turkish Wikipedia first (most reliable for Turkish release dates + langlink to Arabic!)
  for (const latin of latinCandidates) {
    if (await trySearch('tr', `${latin} ${params.type === 'movie' ? 'film' : 'dizi'}`, latin)) break;
    if (await trySearch('tr', latin, latin)) break;
  }

  // 2. Try Arabic Wikipedia directly for rich Arabic story & date
  if (!matchedTitle && cleanAr.length >= 2) {
    if (!(await trySearch('ar', `${cleanAr} ${params.type === 'movie' ? 'فيلم' : 'مسلسل'}`, cleanAr))) {
      await trySearch('ar', cleanAr, cleanAr);
    }
  }

  // 3. Fallback to English Wikipedia
  if (!matchedTitle) {
    for (const latin of latinCandidates) {
      if (await trySearch('en', `${latin} ${params.type === 'movie' ? 'film' : 'TV series'}`, latin)) break;
    }
  }

  // If matched on TR/EN and Arabic langlink exists, grab clean Arabic synopsis!
  if (matchedLang !== 'ar' && arLangTitle) {
    const arUrl =
      `https://ar.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&exsentences=4&redirects=1&titles=` +
      `${encodeURIComponent(arLangTitle)}&format=json`;
    const arData = await fetchWikiJson(arUrl, 9000);
    const arPages = (arData?.query as {pages?: Record<string, {extract?: string}>})?.pages;
    if (arPages) {
      const p = Object.values(arPages)[0];
      if (p?.extract) arExtract = p.extract;
    }
  }

  const parsedDate = parseReleaseDateFromWikitext(wikitext, arExtract || otherExtract);
  const story = cleanArabicStory(arExtract);

  return {
    ...(story ? {story} : {}),
    ...(parsedDate.year ? {releaseYear: parsedDate.year} : {}),
    ...(parsedDate.date ? {releaseDate: parsedDate.date} : {}),
    ...(parsedDate.timestamp ? {releaseTimestamp: parsedDate.timestamp} : {}),
  };
}

export async function runFullMetadataEnrichment(opts?: {
  maxSeries?: number;
  maxMovies?: number;
  force?: boolean;
  onLog?: (msg: string) => void;
}): Promise<MetadataEnricherProgress> {
  if (activePromise && progress.running) return activePromise;

  activePromise = (async () => {
    progress.running = true;
    progress.startedAt = Date.now();
    progress.completedAt = null;
    progress.processedItems = 0;
    progress.storiesUpdated = 0;
    progress.castsUpdated = 0;
    progress.yearsUpdated = 0;
    progress.currentTitle = '';
    progress.lastMessage = 'جارٍ جلب الوصف والممثلين وسنوات الإنتاج الفعلية...';

    try {
      const allSeries = getIndexedSeriesListForEnrichment();
      const seriesQueue = allSeries
        .filter((s) => {
          if (opts?.force) return true;
          const missingStory = !s.story || s.story.trim().length < 30;
          const missingCast = !s.castLinks || s.castLinks.length === 0;
          const missingYear = !s.releaseYear || s.releaseYear < 1950;
          return missingStory || missingCast || missingYear;
        })
        .slice(0, Math.max(1, Math.min(allSeries.length || 1, opts?.maxSeries ?? 40)));

      const allMovies = getIndexedMoviesListForEnrichment();
      const movieQueue = allMovies
        .filter((m) => opts?.force || !m.description || m.description.trim().length < 30)
        .slice(0, Math.max(0, Math.min(allMovies.length, opts?.maxMovies ?? 12)));

      progress.totalItems = seriesQueue.length + movieQueue.length;

      let dirty = false;
      for (const s of seriesQueue) {
        progress.currentTitle = s.title;
        try {
          // 1) Fetch Wikipedia Arabic story + actual production release date
          const meta = await fetchWikiMetadata({
            title: s.title,
            url: s.url,
            story: s.story,
            type: 'series',
          });

          let story = meta.story;
          let castLinks: CastMember[] | undefined =
            Array.isArray(s.castLinks) && s.castLinks.length > 0 ? s.castLinks : undefined;

          // 2) If missing story, also try clean shooflive.vip series page description
          if ((!story || story.length < 30) && isShoofliveUrl(s.url) && isSafePublicMediaUrl(s.url)) {
            try {
              const {html} = await fetchShoofliveHtml(s.url, {}, 1, 9000);
              const detail = parseShoofliveSeriesDetail(html, s.url);
              const cleanedSiteStory = cleanArabicStory(detail.story);
              if (cleanedSiteStory) story = cleanedSiteStory;
              if (!castLinks && detail.castLinks && detail.castLinks.length > 0) {
                castLinks = detail.castLinks;
              }
            } catch {
              // Ignore transient site error
            }
          }

          // 3) If missing cast (or force), enrich cast + Wikimedia actor portraits
          if (!castLinks || castLinks.length === 0 || opts?.force) {
            const fetchedCast = await fetchCastWithPhotosForWork({
              title: s.title,
              url: s.url,
              story: story || s.story,
              type: 'series',
            });
            if (fetchedCast.length > 0) {
              castLinks = fetchedCast;
              recordWorkCast(
                {
                  id: Buffer.from(s.url).toString('base64url'),
                  title: s.title,
                  url: s.url,
                  poster: s.poster,
                  type: 'series',
                  ...(s.episodeCount > 0 ? {episodeCount: s.episodeCount} : {}),
                  ...(s.seasons?.length ? {seasonCount: s.seasons.length} : {}),
                },
                fetchedCast,
              );
            }
          }

          const updated = updateSeriesMetadataInIndex(s.url, {
            ...(story ? {story} : {}),
            ...(castLinks ? {castLinks} : {}),
            ...(meta.releaseYear ? {releaseYear: meta.releaseYear} : {}),
            ...(meta.releaseDate ? {releaseDate: meta.releaseDate} : {}),
            ...(meta.releaseTimestamp ? {releaseTimestamp: meta.releaseTimestamp} : {}),
          });
          if (updated) {
            dirty = true;
            if (story) progress.storiesUpdated += 1;
            if (castLinks && castLinks.length > 0) progress.castsUpdated += 1;
            if (meta.releaseYear) progress.yearsUpdated += 1;
            opts?.onLog?.(
              `✓ ${s.title} | سنة=${meta.releaseYear ?? '-'} | قصة=${story ? story.length + 'ح' : '-'} | ممثلون=${castLinks?.length ?? 0}`,
            );
          } else {
            opts?.onLog?.(`· ${s.title} (no new metadata)`);
          }
        } catch {
          // Continue cleanly
        }
        progress.processedItems += 1;
        if (dirty && progress.processedItems % 6 === 0) {
          saveFullCatalogToDisk();
        }
        await sleep(180);
      }

      // Enrich movies metadata
      for (const m of movieQueue) {
        progress.currentTitle = m.title;
        try {
          const meta = await fetchWikiMetadata({
            title: m.title,
            url: m.url,
            story: m.description,
            type: 'movie',
          });
          if (meta.story || meta.releaseYear) {
            updateMovieMetadataInIndex(m.url, {
              ...(meta.story ? {story: meta.story} : {}),
              ...(meta.releaseYear ? {releaseYear: meta.releaseYear} : {}),
            });
            dirty = true;
            if (meta.story) progress.storiesUpdated += 1;
            if (meta.releaseYear) progress.yearsUpdated += 1;
            opts?.onLog?.(`✓ [فيلم] ${m.title} | سنة=${meta.releaseYear ?? '-'} | قصة=${meta.story ? 'OK' : '-'}`);
          }
        } catch {
          // Continue
        }
        progress.processedItems += 1;
        await sleep(160);
      }

      if (dirty) saveFullCatalogToDisk();
      const stats = getMetadataEnrichmentStats();
      progress.currentTitle = '';
      progress.lastMessage = `مكتمل: ${stats.withStory}/${stats.totalSeries} وصف · ${stats.withCast}/${stats.totalSeries} طاقم تمثيل · ${stats.withReleaseYear}/${stats.totalSeries} تاريخ إنتاج`;
      progress.completedAt = Date.now();
    } finally {
      progress.running = false;
      activePromise = null;
    }
    return {...progress};
  })();

  return activePromise;
}

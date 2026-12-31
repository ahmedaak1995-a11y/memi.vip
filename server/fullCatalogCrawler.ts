import fs from 'fs';
import path from 'path';
import type {
  CastMember,
  CustomSectionCatalog,
  FullCatalogStats,
  FullCrawlerProgress,
  MediaItem,
  MediaType,
  SeriesDetail,
  SeriesSeason,
} from '../src/types.ts';
import {recordWorkCast} from './actorIndex.ts';
import {normalizeArabicTurkishTitle} from './externalSources.ts';
import {groupEpisodesBySeason} from './seasonHelper.ts';
import {
  SHOOFLIVE_CATEGORIES,
  SHOOFLIVE_PRIMARY_ORIGIN,
  canonicalShoofliveUrl,
  detectShoofliveMaxPage,
  extractEpisodeNumberFromAny,
  fetchShoofliveHtml,
  isSafePublicMediaUrl,
  isShoofliveUrl,
  parseShoofliveCards,
  parseShoofliveHomeSection,
  parseShoofliveSeriesDetail,
  stripServersSuffix,
} from './shoofliveEngine.ts';

function extractSeriesSlugFromEpisodeUrl(epUrl: string): string | null {
  if (!epUrl) return null;
  try {
    const u = new URL(epUrl);
    const decoded = decodeURIComponent(u.pathname).replace(/\/+$/, '');
    const parts = decoded.split('/').filter(Boolean);
    const slug = parts[parts.length - 1] || '';
    if (!slug) return null;
    const stripped = slug
      .replace(/-(?:episode|ep|الحلقة|حلقة|bolum|section)-?\d+.*$/i, '')
      .replace(/-(?:season|موسم|الموسم)-?\d+.*$/i, '')
      .replace(/-+$/, '');
    if (stripped && stripped.length >= 2 && stripped !== slug) return stripped;
    return null;
  } catch {
    return null;
  }
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const FULL_CATALOG_PATH = path.join(DATA_DIR, 'full-catalog.json');

export interface IndexedSeriesRecord {
  url: string;
  title: string;
  poster: string;
  widePoster?: string;
  badge?: string;
  story?: string;
  cast?: string[];
  castLinks?: CastMember[];
  episodes: MediaItem[];
  seasons: SeriesSeason[];
  episodeCount: number;
  lastEpisodeNumber?: string;
  lastEpisodeUrl?: string;
  categoryIds: string[];
  releaseYear?: number;
  releaseDate?: string;
  releaseTimestamp?: number;
  metadataEnrichedAt?: number;
  discoveredAt: number;
  episodesFetchedAt: number;
  lastCheckedAt: number;
}

export interface FullCatalogDiskFile {
  version: number;
  updatedAt: number;
  lastFullCrawlAt: number | null;
  lastLatestCheckAt: number | null;
  lastRollingCheckAt: number | null;
  series: Record<string, IndexedSeriesRecord>;
  movies: Record<string, MediaItem>;
  latestEpisodes: MediaItem[];
  categories: Record<string, string[]>;
}

const DEFAULT_PROGRESS: FullCrawlerProgress = {
  running: false,
  mode: 'idle',
  phase: 'جاهز',
  currentLabel: '',
  pagesScanned: 0,
  pagesTotalEstimate: 0,
  itemsDiscovered: 0,
  seriesQueued: 0,
  seriesProcessed: 0,
  episodesIndexed: 0,
  newSeriesFound: 0,
  newMoviesFound: 0,
  newEpisodesFound: 0,
  duplicatesSkipped: 0,
  errorsCount: 0,
  startedAt: null,
  updatedAt: Date.now(),
  completedAt: null,
  lastMessage: 'جاهز لبدء الفهرسة الكاملة للمصدر أو فحص الحلقات الجديدة',
  aborted: false,
};

function createEmptyStore(): FullCatalogDiskFile {
  return {
    version: 1,
    updatedAt: 0,
    lastFullCrawlAt: null,
    lastLatestCheckAt: null,
    lastRollingCheckAt: null,
    series: {},
    movies: {},
    latestEpisodes: [],
    categories: {},
  };
}

function loadStoreFromDisk(): FullCatalogDiskFile {
  try {
    if (!fs.existsSync(FULL_CATALOG_PATH)) return createEmptyStore();
    const raw = fs.readFileSync(FULL_CATALOG_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<FullCatalogDiskFile>;
    return {
      version: 1,
      updatedAt: Number(parsed.updatedAt) || 0,
      lastFullCrawlAt: typeof parsed.lastFullCrawlAt === 'number' ? parsed.lastFullCrawlAt : null,
      lastLatestCheckAt:
        typeof parsed.lastLatestCheckAt === 'number' ? parsed.lastLatestCheckAt : null,
      lastRollingCheckAt:
        typeof parsed.lastRollingCheckAt === 'number' ? parsed.lastRollingCheckAt : null,
      series: parsed.series && typeof parsed.series === 'object' ? parsed.series : {},
      movies: parsed.movies && typeof parsed.movies === 'object' ? parsed.movies : {},
      latestEpisodes: Array.isArray(parsed.latestEpisodes) ? parsed.latestEpisodes : [],
      categories:
        parsed.categories && typeof parsed.categories === 'object' ? parsed.categories : {},
    };
  } catch {
    return createEmptyStore();
  }
}

let store: FullCatalogDiskFile = loadStoreFromDisk();
let progress: FullCrawlerProgress = {...DEFAULT_PROGRESS};
let abortRequested = false;
let activePromise: Promise<FullCrawlerProgress> | null = null;
const progressListeners = new Set<(p: FullCrawlerProgress, stats: FullCatalogStats) => void>();

export function reloadFullCatalogFromDisk(): FullCatalogDiskFile {
  store = loadStoreFromDisk();
  return store;
}

export function getFullCatalogRef(): FullCatalogDiskFile {
  return store;
}

export function saveFullCatalogToDisk(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, {recursive: true, mode: 0o700});
    }
    store.updatedAt = Date.now();
    const tmp = `${FULL_CATALOG_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store), {encoding: 'utf8', mode: 0o600});
    fs.renameSync(tmp, FULL_CATALOG_PATH);
  } catch {
    // Non-fatal write error; keep in-memory copy alive
  }
}

export function getFullCatalogStats(): FullCatalogStats {
  const seriesList = Object.values(store.series);
  let seriesWithEpisodes = 0;
  let totalEpisodesIndexed = 0;
  for (const s of seriesList) {
    const count = s.episodeCount || s.episodes?.length || 0;
    if (count > 0) seriesWithEpisodes += 1;
    totalEpisodesIndexed += count;
  }
  return {
    totalSeries: seriesList.length,
    seriesWithEpisodes,
    totalEpisodesIndexed,
    totalMovies: Object.keys(store.movies).length,
    totalLatestEpisodes: store.latestEpisodes.length,
    categoriesCount: Object.keys(store.categories).length,
    lastFullCrawlAt: store.lastFullCrawlAt,
    lastLatestCheckAt: store.lastLatestCheckAt,
    lastRollingCheckAt: store.lastRollingCheckAt,
    updatedAt: store.updatedAt,
  };
}

export function subscribeCrawlerProgress(
  listener: (p: FullCrawlerProgress, stats: FullCatalogStats) => void,
): () => void {
  progressListeners.add(listener);
  return () => {
    progressListeners.delete(listener);
  };
}

function emitProgress(patch: Partial<FullCrawlerProgress> = {}) {
  progress = {
    ...progress,
    ...patch,
    updatedAt: Date.now(),
  };
  const snapP = {...progress};
  const snapStats = getFullCatalogStats();
  for (const listener of progressListeners) {
    try {
      listener(snapP, snapStats);
    } catch {
      // Ignore closed subscriber
    }
  }
}

export function getCrawlerStatus(): {progress: FullCrawlerProgress; stats: FullCatalogStats} {
  return {
    progress: {...progress},
    stats: getFullCatalogStats(),
  };
}

export function stopCrawlerRun(): FullCrawlerProgress {
  if (progress.running) {
    abortRequested = true;
    emitProgress({
      aborted: true,
      phase: 'جارٍ الإيقاف...',
      lastMessage: 'تم طلب إيقاف الزحف بأمان وحفظ ما تم جمعه',
    });
  }
  return {...progress};
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pickHigherNumericEp(a?: string, b?: string): string | undefined {
  const na = a ? parseInt(a.replace(/\D+/g, ''), 10) : NaN;
  const nb = b ? parseInt(b.replace(/\D+/g, ''), 10) : NaN;
  if (Number.isFinite(na) && Number.isFinite(nb)) return String(Math.max(na, nb));
  return Number.isFinite(nb) ? String(nb) : Number.isFinite(na) ? String(na) : undefined;
}

function deriveSeriesUrlFromEpisode(epUrl: string): string | null {
  const slug = extractSeriesSlugFromEpisodeUrl(epUrl);
  if (!slug || slug.length < 2) return null;
  const candidate = `${SHOOFLIVE_PRIMARY_ORIGIN}/series/${encodeURIComponent(slug)}/`;
  return isShoofliveUrl(candidate) ? candidate : null;
}

function mergeEpisodesLists(existing: MediaItem[], incoming: MediaItem[], seriesTitle: string): {
  episodes: MediaItem[];
  seasons: SeriesSeason[];
  addedCount: number;
} {
  const map = new Map<string, MediaItem>();
  for (const ep of existing) {
    if (!ep?.url) continue;
    map.set(canonicalShoofliveUrl(ep.url), ep);
  }
  let addedCount = 0;
  for (const ep of incoming) {
    if (!ep?.url) continue;
    const key = canonicalShoofliveUrl(ep.url);
    const prev = map.get(key);
    if (!prev) {
      map.set(key, ep);
      addedCount += 1;
    } else {
      map.set(key, {
        ...prev,
        ...ep,
        poster: ep.poster || prev.poster,
        episodeNumber: ep.episodeNumber || prev.episodeNumber,
        title: (ep.title && ep.title.length >= prev.title.length ? ep.title : prev.title) || ep.title,
      });
    }
  }
  const grouped = groupEpisodesBySeason([...map.values()], seriesTitle);
  return {
    episodes: grouped.orderedEpisodes,
    seasons: grouped.seasons,
    addedCount,
  };
}

function upsertSeriesStub(item: MediaItem, categoryId?: string): boolean {
  const cleanUrl = stripServersSuffix(item.url);
  if (!cleanUrl || !isShoofliveUrl(cleanUrl)) return false;
  const canon = canonicalShoofliveUrl(cleanUrl);
  const existing = store.series[canon];
  const now = Date.now();
  if (!existing) {
    store.series[canon] = {
      url: cleanUrl,
      title: item.title,
      poster: item.poster,
      ...(item.widePoster ? {widePoster: item.widePoster} : {}),
      ...(item.badge ? {badge: item.badge} : {}),
      episodes: [],
      seasons: [],
      episodeCount: 0,
      categoryIds: categoryId ? [categoryId] : [],
      discoveredAt: now,
      episodesFetchedAt: 0,
      lastCheckedAt: 0,
    };
    return true;
  }
  existing.title = existing.title || item.title;
  if (!existing.poster && item.poster) existing.poster = item.poster;
  if (!existing.widePoster && item.widePoster) existing.widePoster = item.widePoster;
  if (!existing.badge && item.badge) existing.badge = item.badge;
  if (categoryId && !existing.categoryIds.includes(categoryId)) {
    existing.categoryIds.push(categoryId);
  }
  return false;
}

function upsertMovie(item: MediaItem): boolean {
  const cleanUrl = stripServersSuffix(item.url);
  if (!cleanUrl || !isShoofliveUrl(cleanUrl)) return false;
  const canon = canonicalShoofliveUrl(cleanUrl);
  const existing = store.movies[canon];
  if (!existing) {
    store.movies[canon] = {...item, url: cleanUrl, type: 'movie'};
    return true;
  }
  store.movies[canon] = {
    ...existing,
    poster: existing.poster || item.poster,
    widePoster: existing.widePoster || item.widePoster,
    badge: existing.badge || item.badge,
    description: existing.description || item.description,
  };
  return false;
}

function addCategoryMember(categoryId: string, canonUrl: string) {
  if (!store.categories[categoryId]) store.categories[categoryId] = [];
  if (!store.categories[categoryId].includes(canonUrl)) {
    store.categories[categoryId].push(canonUrl);
  }
}

function prependLatestEpisodes(incoming: MediaItem[]): {added: MediaItem[]; skipped: number} {
  const seen = new Set(store.latestEpisodes.map((ep) => canonicalShoofliveUrl(ep.url)));
  const added: MediaItem[] = [];
  let skipped = 0;
  for (const ep of incoming) {
    if (!ep?.url || !isShoofliveUrl(ep.url)) continue;
    const canon = canonicalShoofliveUrl(ep.url);
    if (seen.has(canon)) {
      skipped += 1;
      continue;
    }
    seen.add(canon);
    added.push({...ep, url: stripServersSuffix(ep.url)});
  }
  if (added.length > 0) {
    store.latestEpisodes = [...added, ...store.latestEpisodes].slice(0, 450);
  }
  return {added, skipped};
}

export async function fetchAndIndexSingleSeries(seriesUrl: string): Promise<{
  ok: boolean;
  addedEpisodes: number;
  totalEpisodes: number;
  record?: IndexedSeriesRecord;
}> {
  const cleanUrl = stripServersSuffix(seriesUrl);
  if (!cleanUrl || !isShoofliveUrl(cleanUrl) || !isSafePublicMediaUrl(cleanUrl)) {
    return {ok: false, addedEpisodes: 0, totalEpisodes: 0};
  }
  const canon = canonicalShoofliveUrl(cleanUrl);
  const {html} = await fetchShoofliveHtml(cleanUrl, {}, 2, 12000);
  const detail = parseShoofliveSeriesDetail(html, cleanUrl);
  const now = Date.now();
  const prev = store.series[canon];

  const merged = mergeEpisodesLists(
    prev?.episodes || [],
    detail.episodes || [],
    detail.title || prev?.title || 'مسلسل',
  );

  let highestEpNum = prev?.lastEpisodeNumber;
  let lastEpUrl = prev?.lastEpisodeUrl;
  for (const ep of merged.episodes) {
    const epNum = ep.episodeNumber || extractEpisodeNumberFromAny(`${ep.title} ${ep.url}`);
    const nextHigh = pickHigherNumericEp(highestEpNum, epNum);
    if (nextHigh && nextHigh !== highestEpNum) {
      highestEpNum = nextHigh;
      lastEpUrl = ep.url;
    } else if (!lastEpUrl) {
      lastEpUrl = ep.url;
    }
  }

  const record: IndexedSeriesRecord = {
    url: detail.url || cleanUrl,
    title: detail.title && detail.title !== 'مسلسل' ? detail.title : prev?.title || detail.title,
    poster: detail.cover || prev?.poster || '',
    ...(prev?.widePoster ? {widePoster: prev.widePoster} : {}),
    ...(prev?.badge ? {badge: prev.badge} : {}),
    ...(detail.story ? {story: detail.story} : prev?.story ? {story: prev.story} : {}),
    ...(detail.cast?.length ? {cast: detail.cast} : prev?.cast ? {cast: prev.cast} : {}),
    ...(detail.castLinks?.length
      ? {castLinks: detail.castLinks}
      : prev?.castLinks
        ? {castLinks: prev.castLinks}
        : {}),
    episodes: merged.episodes,
    seasons: merged.seasons,
    episodeCount: merged.episodes.length,
    ...(highestEpNum ? {lastEpisodeNumber: highestEpNum} : {}),
    ...(lastEpUrl ? {lastEpisodeUrl: lastEpUrl} : {}),
    categoryIds: prev?.categoryIds || [],
    discoveredAt: prev?.discoveredAt || now,
    episodesFetchedAt: now,
    lastCheckedAt: now,
  };

  store.series[canon] = record;

  if (detail.castLinks && detail.castLinks.length > 0) {
    try {
      recordWorkCast(
        {
          id: Buffer.from(record.url).toString('base64url'),
          title: record.title,
          url: record.url,
          poster: record.poster,
          type: 'series',
        },
        detail.castLinks,
      );
    } catch {
      // Non-fatal actor indexing
    }
  }

  return {
    ok: true,
    addedEpisodes: prev ? merged.addedCount : merged.episodes.length,
    totalEpisodes: merged.episodes.length,
    record,
  };
}

interface CrawlSourceTarget {
  id: string;
  label: string;
  path: string;
  fallbackType: MediaType;
  maxPagesCap: number;
}

function buildFullCrawlTargets(maxPagesOverride?: number): CrawlSourceTarget[] {
  const cap = Math.max(1, Math.min(120, maxPagesOverride || 80));
  const targets: CrawlSourceTarget[] = [
    {id: 'all_srs_dir', label: 'دليل المسلسلات الشامل', path: '/tvshows/', fallbackType: 'series', maxPagesCap: cap},
    {id: 'sl_movies', label: 'جميع الأفلام', path: '/films/', fallbackType: 'movie', maxPagesCap: cap},
    {id: 'latest_eps_recent', label: 'جديد الحلقات', path: '/episodes/', fallbackType: 'episode', maxPagesCap: Math.min(cap, 4)},
  ];
  for (const cat of SHOOFLIVE_CATEGORIES) {
    if (cat.path === '/films/' || cat.path === '/tvshows/' || cat.path === '/episodes/') continue;
    targets.push({
      id: cat.id,
      label: cat.title,
      path: cat.path,
      fallbackType: cat.targetType === 'movies' ? 'movie' : cat.targetType === 'latest' ? 'episode' : 'series',
      maxPagesCap: cap,
    });
  }
  return targets;
}

async function crawlTargetAllPages(
  target: CrawlSourceTarget,
  onProgressTick: () => void,
): Promise<{pagesScanned: number; newSeries: number; newMovies: number; newEpisodes: number; skipped: number; errors: number}> {
  let pagesScanned = 0;
  let newSeries = 0;
  let newMovies = 0;
  let newEpisodes = 0;
  let skipped = 0;
  let errors = 0;

  const baseUrl = `${SHOOFLIVE_PRIMARY_ORIGIN}${target.path}`;
  if (!isShoofliveUrl(baseUrl) || !isSafePublicMediaUrl(baseUrl)) {
    return {pagesScanned, newSeries, newMovies, newEpisodes, skipped, errors};
  }

  let firstHtml = '';
  try {
    const res = await fetchShoofliveHtml(baseUrl, {}, 2, 13000);
    firstHtml = res.html;
  } catch {
    return {pagesScanned: 0, newSeries: 0, newMovies: 0, newEpisodes: 0, skipped: 0, errors: 1};
  }

  const detectedMax = detectShoofliveMaxPage(firstHtml);
  const totalPages = Math.min(Math.max(1, detectedMax), target.maxPagesCap);
  emitProgress({
    currentLabel: `${target.label} (صفحة 1/${totalPages})`,
    pagesTotalEstimate: progress.pagesTotalEstimate + totalPages,
  });

  const processPageItems = (items: MediaItem[]): number => {
    let addedHere = 0;
    for (const item of items) {
      if (!isShoofliveUrl(item.url)) continue;
      const canon = canonicalShoofliveUrl(item.url);
      if (item.type === 'movie') {
        const isNew = upsertMovie(item);
        addCategoryMember(target.id, canon);
        if (isNew) {
          newMovies += 1;
          addedHere += 1;
        } else {
          skipped += 1;
        }
      } else if (item.type === 'episode') {
        const resEp = prependLatestEpisodes([item]);
        newEpisodes += resEp.added.length;
        skipped += resEp.skipped;
      } else {
        const isNew = upsertSeriesStub(item, target.id);
        addCategoryMember(target.id, canon);
        if (isNew) {
          newSeries += 1;
          addedHere += 1;
        } else {
          skipped += 1;
        }
      }
    }
    return addedHere;
  };

  let prevSignature = '';
  const p1Items = parseShoofliveCards(firstHtml, baseUrl, target.fallbackType);
  pagesScanned += 1;
  prevSignature = p1Items.map((i) => canonicalShoofliveUrl(i.url)).sort().join('|');
  processPageItems(p1Items);
  emitProgress({
    pagesScanned: progress.pagesScanned + 1,
    itemsDiscovered: progress.itemsDiscovered + p1Items.length,
    newSeriesFound: progress.newSeriesFound + newSeries,
    newMoviesFound: progress.newMoviesFound + newMovies,
    newEpisodesFound: progress.newEpisodesFound + newEpisodes,
    duplicatesSkipped: progress.duplicatesSkipped + skipped,
  });
  onProgressTick();

  // Crawl pages 2..totalPages politely with concurrency=2 and stop early if 404/empty/repeating
  let stopTarget = false;
  for (let p = 2; p <= totalPages && !abortRequested && !stopTarget; p += 2) {
    const batchPages = [p];
    if (p + 1 <= totalPages) batchPages.push(p + 1);

    const results = await Promise.allSettled(
      batchPages.map(async (pageNum) => {
        const pageUrl = `${baseUrl}page/${pageNum}/`;
        if (!isShoofliveUrl(pageUrl)) throw new Error('Invalid source page URL');
        await sleep(120 + Math.floor(Math.random() * 140));
        const res = await fetchShoofliveHtml(pageUrl, {Referer: baseUrl}, 1, 12000);
        return {pageNum, pageUrl, items: parseShoofliveCards(res.html, pageUrl, target.fallbackType)};
      }),
    );

    let anySuccess = false;
    for (const r of results) {
      if (abortRequested) break;
      if (r.status === 'rejected') {
        const msg = r.reason instanceof Error ? r.reason.message : '';
        if (/HTTP 404|HTTP 410/i.test(msg)) {
          stopTarget = true;
        } else {
          errors += 1;
          emitProgress({errorsCount: progress.errorsCount + 1});
        }
        continue;
      }
      const {pageNum, items} = r.value;
      pagesScanned += 1;
      if (items.length === 0) {
        stopTarget = true;
        continue;
      }
      const sig = items.map((i) => canonicalShoofliveUrl(i.url)).sort().join('|');
      if (sig && sig === prevSignature) {
        stopTarget = true;
        continue;
      }
      prevSignature = sig;
      anySuccess = true;
      const beforeS = newSeries;
      const beforeM = newMovies;
      const beforeE = newEpisodes;
      const beforeSk = skipped;
      processPageItems(items);
      emitProgress({
        currentLabel: `${target.label} (صفحة ${pageNum}/${totalPages})`,
        pagesScanned: progress.pagesScanned + 1,
        itemsDiscovered: progress.itemsDiscovered + items.length,
        newSeriesFound: progress.newSeriesFound + (newSeries - beforeS),
        newMoviesFound: progress.newMoviesFound + (newMovies - beforeM),
        newEpisodesFound: progress.newEpisodesFound + (newEpisodes - beforeE),
        duplicatesSkipped: progress.duplicatesSkipped + (skipped - beforeSk),
      });
      onProgressTick();
    }

    if (!anySuccess) {
      stopTarget = true;
    }
  }

  return {pagesScanned, newSeries, newMovies, newEpisodes, skipped, errors};
}

export interface CrawlerRunOptions {
  mode: 'full' | 'latest' | 'series';
  maxPages?: number;
  maxSeries?: number;
  force?: boolean;
  onUpdated?: (summary: {newSeries: number; newMovies: number; newEpisodes: number}) => void;
  onLog?: (msg: string) => void;
}

export function startCrawlerRun(options: CrawlerRunOptions): {
  started: boolean;
  status: FullCrawlerProgress;
  message?: string;
} {
  if (activePromise && progress.running) {
    return {
      started: false,
      status: {...progress},
      message: 'توجد عملية زحف قيد التشغيل حالياً',
    };
  }

  abortRequested = false;
  emitProgress({
    ...DEFAULT_PROGRESS,
    running: true,
    mode: options.mode,
    phase: options.mode === 'latest' ? 'فحص الحلقات الجديدة' : options.mode === 'series' ? 'جلب حلقات المسلسلات' : 'زحف صفحات المصدر',
    startedAt: Date.now(),
    completedAt: null,
    aborted: false,
    lastMessage:
      options.mode === 'full'
        ? 'بدأ الزحف الكامل لجميع صفحات المصدر...'
        : options.mode === 'series'
          ? 'بدأ الدخول لكل مسلسل وجلب جميع الحلقات...'
          : 'بدأ فحص آخر الحلقات والأعمال الجديدة...',
  });

  activePromise = (async (): Promise<FullCrawlerProgress> => {
    let totalNewSeries = 0;
    let totalNewMovies = 0;
    let totalNewEpisodes = 0;
    let saveCounter = 0;
    const maybeCheckpoint = () => {
      saveCounter += 1;
      if (saveCounter % 8 === 0) saveFullCatalogToDisk();
    };

    try {
      // Phase 1: Scan pages
      if (options.mode === 'full') {
        const targets = buildFullCrawlTargets(options.maxPages);
        // Quick homepage sweep first
        try {
          const homeRes = await fetchShoofliveHtml(`${SHOOFLIVE_PRIMARY_ORIGIN}/`, {}, 2, 12000);
          const homeEps = parseShoofliveHomeSection(homeRes.html, '.hs-eps', 'episode');
          const homeFilms = parseShoofliveHomeSection(homeRes.html, '.hs-films', 'movie');
          const homeSeries = parseShoofliveHomeSection(homeRes.html, '.hs-series', 'series');
          const epRes = prependLatestEpisodes(homeEps);
          totalNewEpisodes += epRes.added.length;
          for (const m of homeFilms) {
            if (upsertMovie(m)) totalNewMovies += 1;
          }
          for (const s of homeSeries) {
            if (upsertSeriesStub(s, 'home')) totalNewSeries += 1;
          }
          emitProgress({
            pagesScanned: 1,
            newEpisodesFound: totalNewEpisodes,
            newSeriesFound: totalNewSeries,
            newMoviesFound: totalNewMovies,
          });
        } catch {
          emitProgress({errorsCount: progress.errorsCount + 1});
        }

        for (const target of targets) {
          if (abortRequested) break;
          options.onLog?.(`Scanning ${target.label} (${target.path})...`);
          const res = await crawlTargetAllPages(target, maybeCheckpoint);
          totalNewSeries += res.newSeries;
          totalNewMovies += res.newMovies;
          totalNewEpisodes += res.newEpisodes;
          saveFullCatalogToDisk();
        }
        if (!abortRequested) {
          store.lastFullCrawlAt = Date.now();
        }
      } else if (options.mode === 'latest') {
        const checkRes = await runLatestEpisodesPass({
          pages: Math.max(1, Math.min(5, options.maxPages || 2)),
          rollingSeriesBatch: 10,
          onLog: options.onLog,
        });
        totalNewSeries += checkRes.newSeries;
        totalNewMovies += checkRes.newMovies;
        totalNewEpisodes += checkRes.newEpisodes;
        emitProgress({
          pagesScanned: checkRes.pagesScanned,
          newSeriesFound: totalNewSeries,
          newMoviesFound: totalNewMovies,
          newEpisodesFound: totalNewEpisodes,
          seriesProcessed: checkRes.seriesChecked,
          seriesQueued: checkRes.seriesChecked,
          episodesIndexed: getFullCatalogStats().totalEpisodesIndexed,
        });
      }

      // Phase 2: Enter every series and fetch ALL episodes (for 'full' and 'series' modes)
      if (!abortRequested && (options.mode === 'full' || options.mode === 'series')) {
        const now = Date.now();
        const staleThresholdMs = options.force ? 0 : 6 * 60 * 60 * 1000;
        const candidates = Object.values(store.series)
          .filter((s) => {
            if (options.force) return true;
            if (!s.episodesFetchedAt || s.episodeCount === 0) return true;
            return now - s.episodesFetchedAt > staleThresholdMs;
          })
          .sort((a, b) => (a.episodesFetchedAt || 0) - (b.episodesFetchedAt || 0));

        const maxSeries =
          typeof options.maxSeries === 'number' && options.maxSeries > 0
            ? Math.min(candidates.length, Math.round(options.maxSeries))
            : candidates.length;
        const queue = candidates.slice(0, maxSeries);

        emitProgress({
          phase: 'جلب حلقات كل مسلسل',
          seriesQueued: queue.length,
          seriesProcessed: 0,
          currentLabel: queue.length > 0 ? `تم تجهيز ${queue.length} مسلسل` : 'جميع المسلسلات محدثة',
        });

        let idx = 0;
        let processed = 0;
        const worker = async () => {
          while (!abortRequested && idx < queue.length) {
            const target = queue[idx++];
            try {
              emitProgress({currentLabel: target.title});
              const r = await fetchAndIndexSingleSeries(target.url);
              if (r.addedEpisodes > 0) {
                totalNewEpisodes += r.addedEpisodes;
                emitProgress({newEpisodesFound: totalNewEpisodes});
              }
              options.onLog?.(`[${processed + 1}/${queue.length}] ${target.title} -> ${r.totalEpisodes} ep (+${r.addedEpisodes})`);
            } catch {
              emitProgress({errorsCount: progress.errorsCount + 1});
            }
            processed += 1;
            emitProgress({
              seriesProcessed: processed,
              episodesIndexed: getFullCatalogStats().totalEpisodesIndexed,
            });
            maybeCheckpoint();
            await sleep(140 + Math.floor(Math.random() * 140));
          }
        };

        await Promise.all([worker(), worker()]);
      }

      saveFullCatalogToDisk();

      const stats = getFullCatalogStats();
      const summaryMsg = abortRequested
        ? `تم الإيقاف وحفظ التقدم (${stats.totalSeries} مسلسل · ${stats.totalEpisodesIndexed} حلقة · ${stats.totalMovies} فيلم)`
        : `اكتملت العملية: ${stats.totalSeries} مسلسل · ${stats.totalEpisodesIndexed} حلقة · ${stats.totalMovies} فيلم (جديد: +${totalNewSeries} مسلسل، +${totalNewEpisodes} حلقة، +${totalNewMovies} فيلم)`;

      emitProgress({
        running: false,
        phase: abortRequested ? 'تم الإيقاف' : 'مكتمل',
        currentLabel: '',
        completedAt: Date.now(),
        episodesIndexed: stats.totalEpisodesIndexed,
        lastMessage: summaryMsg,
      });

      if (totalNewSeries > 0 || totalNewMovies > 0 || totalNewEpisodes > 0) {
        options.onUpdated?.({
          newSeries: totalNewSeries,
          newMovies: totalNewMovies,
          newEpisodes: totalNewEpisodes,
        });
      }

      return {...progress};
    } catch (err) {
      saveFullCatalogToDisk();
      emitProgress({
        running: false,
        phase: 'خطأ',
        completedAt: Date.now(),
        lastMessage: err instanceof Error ? err.message : 'تعذر إكمال الزحف مؤقتاً',
      });
      return {...progress};
    } finally {
      activePromise = null;
    }
  })();

  return {started: true, status: {...progress}};
}

export async function waitForActiveCrawler(): Promise<FullCrawlerProgress | null> {
  if (activePromise) return activePromise;
  return null;
}

/**
 * Lightweight automatic check for newly published episodes, series & movies.
 * Designed to run safely in a background interval without overlapping full crawls.
 */
async function runLatestEpisodesPass(opts: {
  pages?: number;
  rollingSeriesBatch?: number;
  onLog?: (msg: string) => void;
}): Promise<{
  pagesScanned: number;
  seriesChecked: number;
  newSeries: number;
  newMovies: number;
  newEpisodes: number;
}> {
  const pages = Math.max(1, Math.min(4, opts.pages || 2));
  let pagesScanned = 0;
  let newSeries = 0;
  let newMovies = 0;
  let newEpisodes = 0;
  const affectedSeriesUrls = new Set<string>();

  // 1. Check homepage latest episodes, movies & series from shooflive.vip
  try {
    const homeRes = await fetchShoofliveHtml(`${SHOOFLIVE_PRIMARY_ORIGIN}/`, {}, 2, 11000);
    pagesScanned += 1;
    const homeEps = parseShoofliveHomeSection(homeRes.html, '.hs-eps', 'episode');
    const homeFilms = parseShoofliveHomeSection(homeRes.html, '.hs-films', 'movie');
    const homeSeries = parseShoofliveHomeSection(homeRes.html, '.hs-series', 'series');
    const addedEps = prependLatestEpisodes(homeEps);
    newEpisodes += addedEps.added.length;
    for (const ep of addedEps.added) {
      const sUrl = deriveSeriesUrlFromEpisode(ep.url);
      if (sUrl) affectedSeriesUrls.add(sUrl);
    }
    for (const m of homeFilms) {
      if (upsertMovie(m)) newMovies += 1;
    }
    for (const s of homeSeries) {
      if (upsertSeriesStub(s, 'home')) {
        newSeries += 1;
        affectedSeriesUrls.add(stripServersSuffix(s.url));
      }
    }
  } catch {
    // Continue to listing checks
  }

  // 2. Check /episodes/ page 1..pages for brand-new episodes
  for (let p = 1; p <= pages; p++) {
    const url =
      p === 1
        ? `${SHOOFLIVE_PRIMARY_ORIGIN}/episodes/`
        : `${SHOOFLIVE_PRIMARY_ORIGIN}/episodes/page/${p}/`;
    try {
      const res = await fetchShoofliveHtml(url, {}, 1, 11000);
      pagesScanned += 1;
      const cards = parseShoofliveCards(res.html, url, 'episode');
      const addedEps = prependLatestEpisodes(cards);
      newEpisodes += addedEps.added.length;
      for (const ep of addedEps.added) {
        const sUrl = deriveSeriesUrlFromEpisode(ep.url);
        if (sUrl) affectedSeriesUrls.add(sUrl);
      }
      if (addedEps.added.length === 0 && p >= 1) break;
    } catch {
      break;
    }
  }

  // 3. Check page 1 of /tvshows/ and /films/ for newly added series & movies
  try {
    const sRes = await fetchShoofliveHtml(`${SHOOFLIVE_PRIMARY_ORIGIN}/tvshows/`, {}, 1, 11000);
    pagesScanned += 1;
    for (const s of parseShoofliveCards(sRes.html, `${SHOOFLIVE_PRIMARY_ORIGIN}/tvshows/`, 'series')) {
      if (upsertSeriesStub(s, 'all_srs_dir')) {
        newSeries += 1;
        affectedSeriesUrls.add(stripServersSuffix(s.url));
      }
    }
  } catch {
    // Non-fatal
  }

  try {
    const mRes = await fetchShoofliveHtml(`${SHOOFLIVE_PRIMARY_ORIGIN}/films/`, {}, 1, 11000);
    pagesScanned += 1;
    for (const m of parseShoofliveCards(mRes.html, `${SHOOFLIVE_PRIMARY_ORIGIN}/films/`, 'movie')) {
      if (upsertMovie(m)) newMovies += 1;
    }
  } catch {
    // Non-fatal
  }

  // 4. Add rolling batch of stalest ongoing series so episodes never slip through
  const rollingBatch = Math.max(0, Math.min(25, opts.rollingSeriesBatch ?? 6));
  if (rollingBatch > 0) {
    const staleSeries = Object.values(store.series)
      .sort((a, b) => (a.lastCheckedAt || 0) - (b.lastCheckedAt || 0))
      .slice(0, rollingBatch);
    for (const s of staleSeries) {
      affectedSeriesUrls.add(s.url);
    }
    store.lastRollingCheckAt = Date.now();
  }

  // 5. Enter every newly affected series to sync ALL its episodes & seasons
  let seriesChecked = 0;
  const targets = [...affectedSeriesUrls].slice(0, 30);
  for (const sUrl of targets) {
    if (abortRequested) break;
    try {
      const r = await fetchAndIndexSingleSeries(sUrl);
      seriesChecked += 1;
      if (r.addedEpisodes > 0) {
        newEpisodes += r.addedEpisodes;
        opts.onLog?.(`New episodes in ${r.record?.title || sUrl}: +${r.addedEpisodes} (total ${r.totalEpisodes})`);
      }
      await sleep(100);
    } catch {
      // Skip transient error
    }
  }

  store.lastLatestCheckAt = Date.now();
  saveFullCatalogToDisk();

  return {pagesScanned, seriesChecked, newSeries, newMovies, newEpisodes};
}

let watcherInFlight = false;

export async function checkForNewEpisodesAuto(opts?: {
  pages?: number;
  rollingSeriesBatch?: number;
  onNewContent?: (summary: {newSeries: number; newMovies: number; newEpisodes: number; seriesChecked: number}) => void;
}): Promise<{
  skipped: boolean;
  pagesScanned: number;
  seriesChecked: number;
  newSeries: number;
  newMovies: number;
  newEpisodes: number;
}> {
  if (watcherInFlight || progress.running) {
    return {skipped: true, pagesScanned: 0, seriesChecked: 0, newSeries: 0, newMovies: 0, newEpisodes: 0};
  }
  watcherInFlight = true;
  try {
    const res = await runLatestEpisodesPass({
      pages: opts?.pages ?? 2,
      rollingSeriesBatch: opts?.rollingSeriesBatch ?? 8,
    });
    if (res.newSeries > 0 || res.newMovies > 0 || res.newEpisodes > 0) {
      opts?.onNewContent?.({
        newSeries: res.newSeries,
        newMovies: res.newMovies,
        newEpisodes: res.newEpisodes,
        seriesChecked: res.seriesChecked,
      });
    }
    return {skipped: false, ...res};
  } finally {
    watcherInFlight = false;
  }
}

// =========================================================================
// Fast Read Helpers for Serving Layer (/api/home, /api/series, /api/search)
// =========================================================================

export interface SeriesEpisodeMeta {
  episodeCount: number;
  seasonCount: number;
  lastEpisodeNumber?: string;
}

export function getSeriesEpisodeMetaMap(): Map<string, SeriesEpisodeMeta> {
  const map = new Map<string, SeriesEpisodeMeta>();
  for (const [canon, s] of Object.entries(store.series)) {
    const epCount = s.episodeCount || s.episodes?.length || 0;
    const seasonCount = s.seasons?.length || (epCount > 0 ? 1 : 0);
    if (epCount > 0) {
      map.set(canon, {
        episodeCount: epCount,
        seasonCount,
        ...(s.lastEpisodeNumber ? {lastEpisodeNumber: s.lastEpisodeNumber} : {}),
      });
    }
  }
  return map;
}

export function getSeriesEpisodeMetaByUrl(url: string): SeriesEpisodeMeta | null {
  if (!url) return null;
  const canon = canonicalShoofliveUrl(url);
  const s = store.series[canon];
  if (!s) return null;
  const epCount = s.episodeCount || s.episodes?.length || 0;
  if (epCount <= 0) return null;
  return {
    episodeCount: epCount,
    seasonCount: s.seasons?.length || 1,
    ...(s.lastEpisodeNumber ? {lastEpisodeNumber: s.lastEpisodeNumber} : {}),
  };
}

export function getIndexedSeriesCast(seriesUrl: string): {cast: string[]; castLinks: CastMember[]} | null {
  const canon = canonicalShoofliveUrl(seriesUrl);
  const rec = store.series[canon];
  if (!rec) return null;
  const castLinks = Array.isArray(rec.castLinks) ? rec.castLinks : [];
  const cast = Array.isArray(rec.cast) ? rec.cast : castLinks.map((c) => c.name);
  if (cast.length === 0 && castLinks.length === 0) return null;
  return {cast, castLinks};
}

export function updateSeriesCastInIndex(seriesUrl: string, castLinks: CastMember[]): boolean {
  const canon = canonicalShoofliveUrl(seriesUrl);
  const rec = store.series[canon];
  if (!rec || !Array.isArray(castLinks) || castLinks.length === 0) return false;
  rec.castLinks = castLinks;
  rec.cast = castLinks.map((c) => c.name);
  return true;
}

export function updateSeriesMetadataInIndex(
  seriesUrl: string,
  patch: {
    story?: string;
    castLinks?: CastMember[];
    releaseYear?: number;
    releaseDate?: string;
    releaseTimestamp?: number;
  },
): boolean {
  const canon = canonicalShoofliveUrl(seriesUrl);
  const rec = store.series[canon];
  if (!rec) return false;
  let changed = false;
  if (patch.story && patch.story.trim().length > 25) {
    rec.story = patch.story.trim();
    changed = true;
  }
  if (Array.isArray(patch.castLinks) && patch.castLinks.length > 0) {
    rec.castLinks = patch.castLinks;
    rec.cast = patch.castLinks.map((c) => c.name);
    changed = true;
  }
  if (typeof patch.releaseYear === 'number' && patch.releaseYear >= 1950 && patch.releaseYear <= 2030) {
    rec.releaseYear = patch.releaseYear;
    rec.releaseTimestamp =
      typeof patch.releaseTimestamp === 'number' && patch.releaseTimestamp > 0
        ? patch.releaseTimestamp
        : patch.releaseYear * 10000 + 101;
    if (patch.releaseDate) rec.releaseDate = patch.releaseDate;
    changed = true;
  }
  rec.metadataEnrichedAt = Date.now();
  return changed;
}

export function updateMovieMetadataInIndex(
  movieUrl: string,
  patch: {
    story?: string;
    releaseYear?: number;
  },
): boolean {
  const canon = canonicalShoofliveUrl(movieUrl);
  const rec = store.movies[canon];
  if (!rec) return false;
  if (patch.story && patch.story.trim().length > 25) {
    rec.description = patch.story.trim();
  }
  if (typeof patch.releaseYear === 'number' && patch.releaseYear >= 1950 && patch.releaseYear <= 2030) {
    (rec as MediaItem & {releaseYear?: number}).releaseYear = patch.releaseYear;
  }
  return true;
}

export function getSeriesReleaseTimestampMap(): Map<string, number> {
  const map = new Map<string, number>();
  for (const [canon, s] of Object.entries(store.series)) {
    const ts =
      typeof s.releaseTimestamp === 'number' && s.releaseTimestamp > 0
        ? s.releaseTimestamp
        : typeof s.releaseYear === 'number' && s.releaseYear >= 1950
          ? s.releaseYear * 10000 + 101
          : 0;
    if (ts > 0) map.set(canon, ts);
  }
  return map;
}

export function getSeriesStoryMap(): Map<string, string> {
  const map = new Map<string, string>();
  for (const [canon, s] of Object.entries(store.series)) {
    if (s.story && s.story.trim().length > 25) {
      map.set(canon, s.story.trim());
    }
  }
  return map;
}

export function getMovieStoryMap(): Map<string, string> {
  const map = new Map<string, string>();
  for (const [canon, m] of Object.entries(store.movies)) {
    const rec = m as MediaItem & {story?: string; description?: string};
    const text = (rec.story || rec.description || '').trim();
    if (text.length > 25) {
      map.set(canon, text);
    }
  }
  return map;
}

export function getSeriesReleaseYearMap(): Map<string, number> {
  const map = new Map<string, number>();
  for (const [canon, s] of Object.entries(store.series)) {
    if (typeof s.releaseYear === 'number' && s.releaseYear >= 1950) {
      map.set(canon, s.releaseYear);
    } else {
      const m = s.title.match(/\b(20[0-2]\d|19[89]\d)\b/);
      if (m) map.set(canon, parseInt(m[1], 10));
    }
  }
  return map;
}

function getRecordSortScore(s: IndexedSeriesRecord): number {
  if (typeof s.releaseTimestamp === 'number' && s.releaseTimestamp > 0) {
    return s.releaseTimestamp;
  }
  if (typeof s.releaseYear === 'number' && s.releaseYear >= 1950) {
    return s.releaseYear * 10000 + 101;
  }
  // Fallback: check year embedded in title (e.g. 2025 / 2024)
  const titleYear = s.title.match(/\b(20[0-2]\d|19[89]\d)\b/);
  if (titleYear) return parseInt(titleYear[1], 10) * 10000 + 101;
  return 0;
}

export function sortMediaItemsByProductionDate(items: MediaItem[]): MediaItem[] {
  if (items.length <= 1) return items;
  const tsMap = getSeriesReleaseTimestampMap();
  const getItemScore = (item: MediaItem): number => {
    const hit = tsMap.get(canonicalShoofliveUrl(item.url));
    if (hit) return hit;
    const titleYear = item.title.match(/\b(20[0-2]\d|19[89]\d)\b/);
    if (titleYear) return parseInt(titleYear[1], 10) * 10000 + 101;
    return 0;
  };
  return items
    .map((item, idx) => ({item, idx, score: getItemScore(item)}))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.idx - b.idx;
    })
    .map((x) => x.item);
}

export function getPaginatedSeriesByProductionDate(
  category: 'series' | 'archive',
  page: number,
  pageSize = 24,
): {items: MediaItem[]; total: number; totalPages: number} {
  const safePage = Math.max(1, page);
  const pool = Object.values(store.series).filter((s) => {
    if (category === 'archive') {
      return (
        /مدبلج|كامل|كاملة/i.test(s.title) ||
        s.categoryIds.some((c) => /mudablij|dubbed|complete/i.test(c))
      );
    }
    return true;
  });

  const sorted = [...pool].sort((a, b) => {
    const sa = getRecordSortScore(a);
    const sb = getRecordSortScore(b);
    if (sb !== sa) return sb - sa;
    return (b.episodesFetchedAt || b.discoveredAt) - (a.episodesFetchedAt || a.discoveredAt);
  });

  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = (safePage - 1) * pageSize;
  const slice = sorted.slice(start, start + pageSize);

  const items: MediaItem[] = slice.map((s) => {
    const epCount = s.episodeCount || s.episodes?.length || 0;
    const seasonCount = s.seasons?.length || (epCount > 0 ? 1 : 0);
    const badge = cleanEpisodeCountBadge(s.badge);
    return {
      id: Buffer.from(s.url).toString('base64url'),
      title: s.title,
      url: s.url,
      poster: s.poster,
      ...(s.widePoster ? {widePoster: s.widePoster} : {}),
      type: 'series' as const,
      ...(badge ? {badge} : {}),
      ...(epCount > 0 ? {episodeCount: epCount, seasonCount} : {}),
      ...(s.story ? {description: s.story} : {}),
      sourceName: 'ميمي',
    };
  });

  return {items, total, totalPages};
}

export function getMetadataEnrichmentStats(): {
  totalSeries: number;
  withStory: number;
  withCast: number;
  withReleaseYear: number;
  totalMovies: number;
  moviesWithStory: number;
} {
  const seriesList = Object.values(store.series);
  const moviesList = Object.values(store.movies);
  return {
    totalSeries: seriesList.length,
    withStory: seriesList.filter((s) => Boolean(s.story && s.story.trim().length > 25)).length,
    withCast: seriesList.filter((s) => Array.isArray(s.castLinks) && s.castLinks.length > 0).length,
    withReleaseYear: seriesList.filter((s) => typeof s.releaseYear === 'number' && s.releaseYear >= 1950).length,
    totalMovies: moviesList.length,
    moviesWithStory: moviesList.filter((m) => Boolean(m.description && m.description.trim().length > 25)).length,
  };
}

export function getIndexedSeriesListForEnrichment(): IndexedSeriesRecord[] {
  return Object.values(store.series).sort(
    (a, b) => (b.episodeCount || 0) - (a.episodeCount || 0) || (b.discoveredAt || 0) - (a.discoveredAt || 0),
  );
}

export function getIndexedMoviesListForEnrichment(): MediaItem[] {
  return Object.values(store.movies);
}

export function getIndexedSeriesDetail(seriesUrl: string): SeriesDetail | null {
  const canon = canonicalShoofliveUrl(seriesUrl);
  const rec = store.series[canon];
  if (!rec || !rec.episodes || rec.episodes.length === 0) return null;
  return {
    title: rec.title,
    url: rec.url,
    cover: rec.poster,
    story: rec.story || '',
    cast: rec.cast || [],
    castLinks: rec.castLinks || [],
    episodes: rec.episodes,
    seasons: rec.seasons,
  };
}

function cleanEpisodeCountBadge(badge?: string): string | undefined {
  if (!badge) return undefined;
  const trimmed = badge.trim();
  if (/^\d+\s*حلقة$/i.test(trimmed)) return undefined;
  return trimmed || undefined;
}

export function getIndexedCatalogLists(): {
  series: MediaItem[];
  movies: MediaItem[];
  latestEpisodes: MediaItem[];
  sections: CustomSectionCatalog[];
} {
  // Silently order series newest-by-production-date first!
  const seriesItems: MediaItem[] = Object.values(store.series)
    .sort((a, b) => {
      const sa = getRecordSortScore(a);
      const sb = getRecordSortScore(b);
      if (sb !== sa) return sb - sa;
      return (b.episodesFetchedAt || b.discoveredAt) - (a.episodesFetchedAt || a.discoveredAt);
    })
    .map((s) => {
      const epCount = s.episodeCount || s.episodes?.length || 0;
      const seasonCount = s.seasons?.length || (epCount > 0 ? 1 : 0);
      const badge = cleanEpisodeCountBadge(s.badge);
      return {
        id: Buffer.from(s.url).toString('base64url'),
        title: s.title,
        url: s.url,
        poster: s.poster,
        ...(s.widePoster ? {widePoster: s.widePoster} : {}),
        type: 'series' as const,
        ...(badge ? {badge} : {}),
        ...(epCount > 0 ? {episodeCount: epCount, seasonCount} : {}),
        ...(s.story ? {description: s.story} : {}),
        ...(s.releaseYear ? {releaseYear: s.releaseYear} : {}),
        ...(s.releaseDate ? {releaseDate: s.releaseDate} : {}),
        ...(s.releaseTimestamp ? {releaseTimestamp: s.releaseTimestamp} : {}),
        sourceName: 'ميمي',
      };
    });

  const movieItems: MediaItem[] = sortMediaItemsByProductionDate(
    Object.values(store.movies).map((m) => ({
      ...m,
      type: 'movie' as const,
      sourceName: 'ميمي',
    })),
  );

  const sections: CustomSectionCatalog[] = [];
  for (const cat of SHOOFLIVE_CATEGORIES) {
    const keys = store.categories[cat.id];
    if (!keys || keys.length === 0) continue;
    const items: MediaItem[] = [];
    for (const k of keys.slice(0, 60)) {
      const m = store.movies[k];
      if (m) {
        items.push({...m, sourceName: 'ميمي'});
        continue;
      }
      const s = store.series[k];
      if (s) {
        const epCount = s.episodeCount || s.episodes?.length || 0;
        const seasonCount = s.seasons?.length || (epCount > 0 ? 1 : 0);
        const badge = cleanEpisodeCountBadge(s.badge);
        items.push({
          id: Buffer.from(s.url).toString('base64url'),
          title: s.title,
          url: s.url,
          poster: s.poster,
          ...(s.widePoster ? {widePoster: s.widePoster} : {}),
          type: 'series',
          ...(badge ? {badge} : {}),
          ...(epCount > 0 ? {episodeCount: epCount, seasonCount} : {}),
          sourceName: 'ميمي',
        });
      }
    }
    if (items.length > 0) {
      sections.push({
        id: cat.id,
        title: cat.title,
        subtitle: cat.subtitle,
        items,
      });
    }
  }

  return {
    series: seriesItems,
    movies: movieItems,
    latestEpisodes: store.latestEpisodes.slice(0, 120),
    sections,
  };
}

export function searchIndexedFullCatalog(query: string, limit = 40): MediaItem[] {
  const normQ = normalizeArabicTurkishTitle(query);
  const rawQ = query.trim().toLowerCase();
  if (!rawQ) return [];
  const results: MediaItem[] = [];

  for (const s of Object.values(store.series)) {
    const matchesTitle =
      s.title.toLowerCase().includes(rawQ) ||
      (normQ.length >= 2 && normalizeArabicTurkishTitle(s.title).includes(normQ));
    const matchesCast =
      Array.isArray(s.cast) &&
      s.cast.some((actor) => actor.toLowerCase().includes(rawQ));
    if (matchesTitle || matchesCast) {
      const epCount = s.episodeCount || s.episodes?.length || 0;
      const seasonCount = s.seasons?.length || (epCount > 0 ? 1 : 0);
      const badge = cleanEpisodeCountBadge(s.badge);
      results.push({
        id: Buffer.from(s.url).toString('base64url'),
        title: s.title,
        url: s.url,
        poster: s.poster,
        ...(s.widePoster ? {widePoster: s.widePoster} : {}),
        type: 'series',
        ...(badge ? {badge} : {}),
        ...(epCount > 0 ? {episodeCount: epCount, seasonCount} : {}),
        sourceName: 'ميمي',
      });
      if (results.length >= limit) return results;
    }
  }

  for (const m of Object.values(store.movies)) {
    const matches =
      m.title.toLowerCase().includes(rawQ) ||
      (normQ.length >= 2 && normalizeArabicTurkishTitle(m.title).includes(normQ));
    if (matches) {
      results.push({...m, sourceName: 'ميمي'});
      if (results.length >= limit) return results;
    }
  }

  for (const ep of store.latestEpisodes) {
    const matches =
      ep.title.toLowerCase().includes(rawQ) ||
      (normQ.length >= 2 && normalizeArabicTurkishTitle(ep.title).includes(normQ));
    if (matches) {
      results.push({...ep, sourceName: 'ميمي'});
      if (results.length >= limit) return results;
    }
  }

  return results;
}

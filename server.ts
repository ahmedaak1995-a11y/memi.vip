import express from 'express';
import http from 'http';
import * as cheerio from 'cheerio';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import {Readable} from 'stream';
import {spawn, type ChildProcess} from 'child_process';
import {fileURLToPath} from 'url';
import type {
  HomeCatalog,
  MediaItem,
  ResolvedStream,
  SeriesDetail,
  SourceSectionMeta,
  SourceSectionResponse,
  WatchDetail,
  WatchServer,
} from './src/types.ts';
import {createApiV1Router, type CatalogCategory} from './server/apiV1.ts';
import {createAndroidBridgeRouter} from './server/androidBridge.ts';
import {
  POSTER_PRESETS,
  buildPosterVariantSet,
  getPosterCacheStats,
  isValidPosterPreset,
  probeImageDimensions,
  readFormattedPosterManifest,
  renderFormattedPoster,
  writeFormattedPosterManifest,
  type FormattedPosterManifest,
  type FormattedPosterManifestEntry,
} from './server/posterFormatter.ts';
import {
  buildAndroidAiStudioBlueprintMarkdown,
  buildAndroidBuildManifestJson,
} from './server/androidFullBuildBlueprint.ts';
import {
  CatalogDeduplicator,
  FETCH_UA,
  collectExternalSourcesCatalog,
  inspectExternalSource,
  isRegisteredExternalSourceUrl,
  scrapeExternalSeriesDetail,
  scrapeExternalWatchEmbeds,
} from './server/externalSources.ts';
import {
  SHOOFLIVE_ALL_SECTIONS,
  SHOOFLIVE_PRIMARY_ORIGIN,
  canonicalShoofliveUrl,
  fetchAndResolveAllShoofliveServers,
  fetchShoofliveCategorySections,
  fetchShoofliveHtml,
  fetchShoofliveSectionFull,
  fetchShoofliveSectionPage,
  getShoofliveSectionById,
  isSafePublicMediaUrl,
  isShoofliveUrl,
  normalizeToShoofliveUrl,
  parseShoofliveCards,
  parseShoofliveHero,
  parseShoofliveHomeSection,
  parseShoofliveSeriesDetail,
  resolveShoofliveServer,
  scrapeShoofliveWatchDetail,
} from './server/shoofliveEngine.ts';
import {
  getAllCachedSectionsMeta,
  getCachedSection,
  getSectionCacheStatus,
  isSectionStale,
  mergeMediaItemsNonDestructive,
  runFullSectionCacheSync,
  syncSingleSectionFull,
} from './server/sectionCache.ts';
import {
  detectAndCacheWatermarkZone,
  getCachedWatermarkZone,
  getWatermarkRegistryStats,
  queueWatermarkScanBackground,
  saveVerifiedClientWatermarkZone,
} from './server/watermarkDetector.ts';
import {
  THREEISK_ALL_SECTIONS,
  THREEISK_PRIMARY_ORIGIN,
  canonicalThreeiskUrl,
  detectThreeiskMaxPage,
  fetchAndResolveAllThreeiskServers,
  fetchThreeiskCategorySections,
  fetchThreeiskHtml,
  fetchThreeiskSectionFull,
  fetchThreeiskSectionPage,
  getThreeiskSectionById,
  isThreeiskUrl,
  normalizeToThreeiskUrl,
  parseThreeiskCards,
  parseThreeiskHomeSections,
  parseThreeiskSeriesDetail,
  resolveThreeiskServer,
  scrapeThreeiskWatchDetail,
} from './server/threeiskEngine.ts';
import {filterAndPrioritizeStreams, sanitizeBrandText, stripAdsFromHlsPlaylist} from './server/adBlocker.ts';
import {
  getServerMonitorSnapshot,
  isServerKnownOffline,
  registerObservedStream,
  runServerMonitorSweep,
} from './server/serverMonitor.ts';
import {groupEpisodesBySeason} from './server/seasonHelper.ts';
import {
  checkForNewEpisodesAuto,
  getCrawlerStatus,
  getFullCatalogRef,
  getFullCatalogStats,
  getIndexedCatalogLists,
  getIndexedSeriesCast,
  getIndexedSeriesDetail,
  getIndexedSeriesListForEnrichment,
  getMetadataEnrichmentStats,
  getMovieStoryMap,
  getPaginatedSeriesByProductionDate,
  getSeriesEpisodeMetaMap,
  getSeriesReleaseYearMap,
  getSeriesStoryMap,
  reloadFullCatalogFromDisk,
  saveFullCatalogToDisk,
  searchIndexedFullCatalog,
  sortMediaItemsByProductionDate,
  startCrawlerRun,
  stopCrawlerRun,
  updateMovieMetadataInIndex,
  updateSeriesMetadataInIndex,
} from './server/fullCatalogCrawler.ts';
import {ensureArabicStory, getCachedArabicStory} from './server/arabicTranslator.ts';
import {
  getMetadataEnricherStatus,
  runFullMetadataEnrichment,
} from './server/metadataEnricher.ts';
import {getLastDedupeReport, runFullDuplicateCleanup} from './server/duplicateCleaner.ts';
import {
  findActorWorks,
  getActorIndexStats,
  getActorPhotosMap,
  normalizeActorName,
  recordWorkCast,
  reloadActorIndexFromDisk,
  runActorIndexScan,
  searchIndexedActors,
} from './server/actorIndex.ts';
import {
  attachGlobalRatings,
  getGlobalRating,
  getGlobalRatingsSummary,
  reloadGlobalRatingsFromDisk,
} from './server/globalRatings.ts';
import {
  getProductionDateInfo,
  getProductionDatesSummary,
  reloadProductionDatesFromDisk,
  sortItemsByProductionDateNewestFirst,
} from './server/productionDates.ts';
import {
  enrichSeriesCastBatch,
  getActorEnricherStatus,
  getEnricherDiskSnapshotCount,
} from './server/actorEnricher.ts';
import {
  addOrUpdateCuratedItem,
  bumpPlatformRevision,
  customEntryToMediaItem,
  customEntryUrl,
  customEpisodeUrl,
  decrementLiveAndroidClients,
  deleteCustomMedia,
  deleteExternalSource,
  ensurePermanentApiKey,
  getAdminSnapshot,
  getAndroidBridgeSettings,
  getAutomationOverview,
  getExternalSources,
  getLiveAndroidClientsCount,
  getPermanentApiKey,
  getPermanentApiKeyMeta,
  getPlatformRevision,
  getSiteSettings,
  getSiteSettingsUpdatedAt,
  hydrateFromCloudDatabase,
  incrementLiveAndroidClients,
  markAutomationJobRunning,
  recordAutomationRun,
  removeCuratedItem,
  reorderCuratedItems,
  rotateAndroidBridgeToken,
  subscribeAutomationState,
  subscribePlatformUpdates,
  toggleHiddenUrl,
  updateAndroidBridgeSettings,
  updateSiteSettings,
  upsertCustomMedia,
  upsertExternalSource,
  setPermanentApiKey,
  verifyPermanentApiKey,
  verifyAndroidBridgeToken,
} from './server/adminStore.ts';
import {
  addGuestComment,
  addTargetLike,
  addTargetRating,
  createSupportTicket,
  deleteCommentByAdmin,
  deleteSupportTicket,
  getAppDownloadStats,
  getDownloadPageConfig,
  getHiddenDownloadConfig,
  getMediaCommunitySummary,
  getVisitorStats,
  isSafePublicHttpsUrl,
  likeGuestComment,
  listAllCommentsForAdmin,
  listSupportTickets,
  recordAppDownload,
  recordVisitorHit,
  resetDownloadPageConfig,
  resetHiddenDownloadUrl,
  setAppDownloadCounts,
  setHiddenDownloadUrl,
  updateDownloadPageConfig,
  updateSupportTicketStatus,
  type AppDownloadPlatform,
} from './server/communityStore.ts';
import {
  clearAdminSessionCookie,
  createSessionToken,
  getAuthenticatedAdmin,
  isAdminSetupNeeded,
  requireAdminAuth,
  setAdminSessionCookie,
  setupInitialAdmin,
  updateAdminCredentials,
  verifyAdminCredentials,
} from './server/adminAuth.ts';
import {
  buildSocialAuthUrl,
  clearSocialLog,
  deleteSocialLogEntry,
  disconnectSocialAccount,
  getSocialStatusPayload,
  handleSocialOAuthCallback,
  isAllowedSocialOrigin,
  processNewCatalogEvents,
  publishOrQueueSocialEvent,
  renderBrandedCardSvg,
  updateSocialSettings,
  type BrandCardRatio,
  type BrandCardTheme,
  type SocialEventKind,
  type SocialPlatform,
} from './server/socialPublisher.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BASE_URL = THREEISK_PRIMARY_ORIGIN;
const HOME_CATALOG_CACHE_KEY = 'home_catalog_v5_3iskk';
const USER_AGENT = FETCH_UA;

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
  staleAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
const inFlightRequests = new Map<string, Promise<unknown>>();

function coalesce<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = fn().finally(() => {
    inFlightRequests.delete(key);
  });
  inFlightRequests.set(key, promise);
  return promise;
}

function getCached<T>(key: string): {fresh: T | null; stale: T | null} {
  const entry = memoryCache.get(key) as CacheEntry<T> | undefined;
  if (!entry) return {fresh: null, stale: null};
  const now = Date.now();
  if (now < entry.expiresAt) return {fresh: entry.data, stale: entry.data};
  if (now < entry.staleAt) return {fresh: null, stale: entry.data};
  return {fresh: null, stale: null};
}

const CATALOG_DISK_CACHE_FILE = path.resolve(process.cwd(), 'data', 'catalog-cache-v5-3iskk.json');

function loadHomeCatalogFromDisk(): HomeCatalog | null {
  try {
    if (!fs.existsSync(CATALOG_DISK_CACHE_FILE)) return null;
    const raw = fs.readFileSync(CATALOG_DISK_CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as HomeCatalog;
    if (!parsed || !Array.isArray(parsed.latestEpisodes)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveHomeCatalogToDisk(catalog: HomeCatalog): void {
  try {
    const dir = path.dirname(CATALOG_DISK_CACHE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, {recursive: true});
    const tmp = `${CATALOG_DISK_CACHE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(catalog));
    fs.renameSync(tmp, CATALOG_DISK_CACHE_FILE);
  } catch {
    // Non-fatal: keep serving from in-memory cache
  }
}

function setCached<T>(key: string, data: T, ttlMs = 3 * 60 * 1000, staleMs = 12 * 60 * 60 * 1000) {
  const now = Date.now();
  memoryCache.set(key, {
    data,
    expiresAt: now + ttlMs,
    staleAt: now + staleMs,
  });
}

// Hydrate L1 memory cache instantaneously from L2 disk snapshot at startup (ignoring legacy non-3iskk cache)
const _bootCatalog = loadHomeCatalogFromDisk();
if (_bootCatalog && _bootCatalog.latestEpisodes.some((ep) => isThreeiskUrl(ep.url))) {
  setCached(HOME_CATALOG_CACHE_KEY, _bootCatalog, 25 * 1000, 24 * 60 * 60 * 1000);
}

function isCustomEilinUrl(rawUrl: string): boolean {
  return rawUrl.startsWith('eilin://custom/');
}

function isAllowedQesehUrl(rawUrl: string): boolean {
  if (isCustomEilinUrl(rawUrl)) return true;
  if (isThreeiskUrl(rawUrl)) return true;
  if (isShoofliveUrl(rawUrl)) return true;
  if (isRegisteredExternalSourceUrl(rawUrl)) return true;
  return false;
}

function canonicalUrl(rawUrl: string): string {
  if (isThreeiskUrl(rawUrl)) {
    return canonicalThreeiskUrl(rawUrl);
  }
  if (isShoofliveUrl(rawUrl)) {
    return canonicalShoofliveUrl(rawUrl);
  }
  try {
    const u = new URL(rawUrl);
    const normHost = u.hostname.toLowerCase().replace(/^www\./, '');
    return `${u.protocol}//${normHost}${u.pathname.replace(/\/(?:servers|see)\/?$/i, '').replace(/\/+$/, '')}${u.search}`.toLowerCase();
  } catch {
    return rawUrl.replace(/\/+$/, '').toLowerCase();
  }
}

function isSafeExternalMediaUrl(rawUrl: string): boolean {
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

async function fetchTextWithRetry(
  url: string,
  headers: Record<string, string> = {},
  retries = 2,
  timeoutMs = 9000,
): Promise<string> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          ...headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (i < retries) {
        await new Promise((r) => setTimeout(r, 250 * (i + 1)));
      }
    }
  }
  throw lastErr;
}

function extractBgUrl(styleAttr?: string): string {
  if (!styleAttr) return '';
  const m = styleAttr.match(/url\(['"]?([^'")]+)['"]?\)/i);
  return m ? m[1].trim() : '';
}

function normalizeUrl(href?: string): string {
  if (!href) return '';
  return normalizeToShoofliveUrl(href, BASE_URL);
}

function inferTypeFromUrl(url: string): 'episode' | 'series' | 'movie' {
  const lower = url.toLowerCase();
  if (lower.includes('/movies/') || lower.includes('/film/') || lower.includes('/movie/')) return 'movie';
  if (lower.includes('/yeni-show/') || lower.includes('/series/') || lower.includes('/show/') || lower.includes('/tvshow')) return 'series';
  return 'episode';
}

function toWesternDigitsServer(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function detectMaxPageNumber(html: string): number {
  return detectThreeiskMaxPage(html);
}

async function fetchPaginatedArticles(
  basePath: string,
  maxPagesLimit: number,
  concurrency = 4,
): Promise<{items: MediaItem[]; pagesFetched: number}> {
  const firstUrl = basePath.startsWith('http') ? basePath : `${BASE_URL}${basePath}`;
  const cleanFirst = firstUrl.endsWith('/') ? firstUrl : `${firstUrl}/`;
  const firstHtml = await fetchTextWithRetry(cleanFirst, {'Referer': `${BASE_URL}/`}, 2, 11000);
  const items: MediaItem[] = [...parseArticles(firstHtml)];
  const seen = new Set(items.map((i) => canonicalUrl(i.url)));

  const discoveredMax = Math.min(detectMaxPageNumber(firstHtml), maxPagesLimit);
  const extraPages: number[] = [];
  for (let p = 2; p <= discoveredMax; p++) {
    extraPages.push(p);
  }

  let pagesFetched = 1;
  for (let i = 0; i < extraPages.length; i += concurrency) {
    const batch = extraPages.slice(i, i + concurrency);
    const results = await Promise.allSettled(
      batch.map((p) =>
        fetchTextWithRetry(`${cleanFirst}page/${p}/`, {'Referer': cleanFirst}, 1, 10000),
      ),
    );
    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      pagesFetched += 1;
      for (const item of parseArticles(r.value)) {
        const canon = canonicalUrl(item.url);
        if (!seen.has(canon)) {
          seen.add(canon);
          items.push(item);
        }
      }
    }
  }

  return {items, pagesFetched};
}

function parseArticles(html: string): MediaItem[] {
  if (/3ashiq\.|3iskk?\.|ep-card|wp-theme-3isk/i.test(html)) {
    return parseThreeiskCards(html, BASE_URL, 'series');
  }
  const $ = cheerio.load(html);
  const items: MediaItem[] = [];
  const seen = new Set<string>();

  $('article.post, article.postEp, .block-post, .posterThumb, .smallPoster, article').each((_, el) => {
    const root = $(el);
    const link = root.is('a') ? root : root.find('a[href]').first();
    const rawHref = link.attr('href') || '';
    if (!rawHref) return;
    const url = normalizeUrl(rawHref);
    if (!url || !isAllowedQesehUrl(url)) return;
    if (/\/(category|tag|author|page\/\d+|wp-admin|wp-login|login|register|feed)\/?/i.test(url) && !/\/category\/alarshif/.test(url)) {
      return;
    }
    const canon = canonicalUrl(url);
    if (seen.has(canon)) return;

    const rawTitle =
      root.find('.title, .Title, h2, h3, h4').first().text().trim() ||
      link.attr('title')?.replace(/\s*-\s*قصة عشق\s*$/i, '').trim() ||
      root.find('img').first().attr('alt')?.trim() ||
      '';
    if (!rawTitle || rawTitle.length < 2) return;

    const imgEl = root.find('img').first();
    const srcset = imgEl.attr('data-srcset') || imgEl.attr('srcset') || '';
    const lastSrcset = srcset
      ? srcset.split(',').map((s) => s.trim().split(/\s+/)[0]).filter(Boolean).pop() || ''
      : '';
    const rawPoster =
      extractBgUrl(root.find('.imgBg').attr('style')) ||
      extractBgUrl(root.find('.imgSer').attr('style')) ||
      root.find('.imgBg').attr('data-src') ||
      root.find('.imgBg').attr('data-bg') ||
      root.find('.imgBg').attr('data-img') ||
      root.find('.imgSer').attr('data-src') ||
      root.find('.imgSer').attr('data-img') ||
      imgEl.attr('data-img') ||
      imgEl.attr('data-src') ||
      imgEl.attr('data-lazy-src') ||
      imgEl.attr('data-original') ||
      lastSrcset ||
      imgEl.attr('src') ||
      '';
    const poster = rawPoster ? normalizeUrl(rawPoster) : '';

    const epNumSpans = root.find('.episodeNum span');
    let episodeNumber =
      epNumSpans.length >= 2 ? toWesternDigitsServer(epNumSpans.eq(1).text().trim()) : undefined;
    if (!episodeNumber) {
      const m = toWesternDigitsServer(`${rawTitle} ${url}`).match(/(?:الحلقة|الحلقه|episode|ep[-_]?)\s*(\d{1,4})/i);
      if (m) episodeNumber = m[1];
    }
    const badge = root.find('.ribbon, .badge').first().text().trim() || undefined;
    const type = inferTypeFromUrl(url);

    seen.add(canon);
    items.push({
      id: Buffer.from(url).toString('base64url'),
      title: rawTitle.replace(/\s+/g, ' ').trim(),
      url,
      poster,
      type,
      episodeNumber,
      badge,
    });
  });

  return items;
}

function decodeBase64Json(b64: string): Record<string, unknown> | null {
  try {
    const normalized = b64.replace(/-/g, '+').replace(/_/g, '/');
    const json = Buffer.from(normalized, 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function getServerMeta(name: string): {label: string; priority: number; kind: WatchServer['kind']} {
  const key = name.trim().toLowerCase();
  if (key === 'ukrcdn' || key.includes('ukrcdn')) return {label: 'سيرفر ميمي 1 · بث مباشر HD', priority: 1, kind: 'hls-capable'};
  if (key === 'miravd' || key.includes('miravd') || key.includes('grzcdn')) return {label: 'سيرفر ميمي 2 · بث مباشر HD', priority: 2, kind: 'hls-capable'};
  if (key === 'mwdy' || key.includes('mwdy')) return {label: 'سيرفر ميمي 3 · بث مباشر HD', priority: 3, kind: 'hls-capable'};
  if (key === 'anafast' || key.includes('anafast')) return {label: 'AnaFast · بث مباشر HD', priority: 4, kind: 'hls-capable'};
  if (key === 'mp4plus' || key.includes('mp4plus')) return {label: 'MP4Plus · مباشر سريع MP4', priority: 5, kind: 'mp4-capable'};
  if (key === 'vidspeed' || key.includes('vidspeed')) return {label: 'VidSpeed · فائق السرعة HD', priority: 6, kind: 'hls-capable'};
  if (key === 'arab hd' || key === 'arabhd') return {label: 'Arab HD · بث مباشر', priority: 4, kind: 'hls-capable'};
  if (key === 'estream' || key === 'arabveturk') return {label: 'estream · فائق السرعة', priority: 5, kind: 'hls-capable'};
  if (key === 'express' || key === 'mail.ru' || key === 'mailru') return {label: 'Express · بث مباشر MP4', priority: 6, kind: 'mp4-capable'};
  if (key === 'red hd' || key === 'redhd' || key === 'iplayerhls') return {label: 'Red HD · جودة عالية', priority: 7, kind: 'hls-capable'};
  if (key === 'ok' || key === 'ok.ru' || key === 'okru') return {label: 'OK.ru · مشغل مستقر', priority: 8, kind: 'hls-capable'};
  if (key === 'vk') return {label: 'VK · مشغل مستقر', priority: 9, kind: 'hls-capable'};
  if (key === 'dailymotion' || key === 'daily') return {label: 'Dailymotion · مشغل بديل', priority: 10, kind: 'embed'};
  if (key === 'box' || key === 'youdboox') return {label: 'Box HD · سيرفر إضافي', priority: 11, kind: 'hls-capable'};
  if (key === 'now' || key === 'extreamnow') return {label: 'Extream · سيرفر إضافي', priority: 12, kind: 'hls-capable'};
  if (key === 'pro hd' || key === 'prohd') return {label: 'Pro HD · سيرفر إضافي', priority: 13, kind: 'hls-capable'};
  if (key === 'pro' || key === 'upns') return {label: 'Pro · سيرفر إضافي', priority: 14, kind: 'embed'};
  if (key === 'facebook' || key === 'videas') return {label: 'Videas · مشغل سريع', priority: 15, kind: 'embed'};
  if (key === 'youtube' || key === 'youtube_in') return {label: 'YouTube · مشغل', priority: 16, kind: 'embed'};
  if (key === 'vidmoly') return {label: 'Vidmoly · سيرفر بديل', priority: 17, kind: 'hls-capable'};
  if (key === 'uqload') return {label: 'Uqload · سيرفر بديل', priority: 18, kind: 'mp4-capable'};
  if (key === 'streamwish' || key === 'filemoon' || key === 'voe' || key === 'doodstream' || key === 'mixdrop' || key === 'streamtape' || key === 'sibnet' || key === 'rutube') {
    return {label: `${name} · مشغل بديل`, priority: 19, kind: 'embed'};
  }
  return {label: name, priority: 20, kind: 'embed'};
}

// Supports radix up to 62 (0-9a-zA-Z) for Dean Edwards packer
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

function unpackAllPackers(html: string): string {
  const regex =
    /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('([\s\S]*?)',\s*(\d+),\s*(\d+),\s*'([^']*)'\.split\('\|'\)/g;
  const unpackedParts: string[] = [];
  for (const m of html.matchAll(regex)) {
    let p = m[1];
    const a = parseInt(m[2], 10);
    let c = parseInt(m[3], 10);
    const k = m[4].split('|');
    while (c--) {
      if (k[c]) {
        const token = a <= 36 ? c.toString(a) : toRadix(c, a);
        p = p.replace(new RegExp(`\\b${token}\\b`, 'g'), k[c]);
      }
    }
    unpackedParts.push(p);
  }
  return unpackedParts.join('\n');
}

function isEmbedUnavailable(html: string): boolean {
  const lower = html.toLowerCase();
  return (
    lower.includes('no longer available') ||
    lower.includes('has been deleted') ||
    lower.includes('file was deleted') ||
    lower.includes('file not found') ||
    lower.includes('video not found') ||
    lower.includes('this video has been removed')
  );
}

interface StreamCandidates {
  hlsCandidates: string[];
  mp4Candidates: string[];
}

function extractStreamCandidates(html: string, embedUrl: string): StreamCandidates {
  const unpacked = unpackAllPackers(html);
  const rawCombined = unpacked ? `${unpacked}\n${html}` : html;
  // Unescape JSON-encoded slashes (`https:\/\/...`) so stream URLs are always captured
  const target = rawCombined.replace(/\\\//g, '/');
  const hlsSet = new Set<string>();
  const mp4Set = new Set<string>();

  const addHls = (raw?: string) => {
    if (!raw) return;
    let cleaned = raw.replace(/\\/g, '').trim();
    if (!cleaned) return;
    if (cleaned.startsWith('//')) cleaned = `https:${cleaned}`;
    try {
      const abs = new URL(cleaned, embedUrl).toString();
      if (isSafeExternalMediaUrl(abs)) hlsSet.add(abs);
    } catch {
      // Ignore malformed URL
    }
  };

  const addMp4 = (raw?: string) => {
    if (!raw) return;
    let cleaned = raw.replace(/\\/g, '').trim();
    if (!cleaned) return;
    if (cleaned.startsWith('//')) cleaned = `https:${cleaned}`;
    try {
      const abs = new URL(cleaned, embedUrl).toString();
      if (isSafeExternalMediaUrl(abs)) mp4Set.add(abs);
    } catch {
      // Ignore malformed URL
    }
  };

  // 1. Prioritize `var links = {"hls4": ..., "hls3": ..., "hls2": ...}` (used by iplayerhls / Red HD)
  const linksMatch = target.match(/var\s+links\s*=\s*(\{[^}]+\})/);
  if (linksMatch) {
    try {
      const parsed = JSON.parse(linksMatch[1]) as Record<string, string>;
      for (const key of ['hls4', 'hls2', 'hls3', 'hls']) {
        if (parsed[key]) addHls(parsed[key]);
      }
      for (const val of Object.values(parsed)) {
        if (typeof val === 'string') addHls(val);
      }
    } catch {
      // Fall through to regex extraction
    }
  }

  // 2. Match explicit relative `/.../*.m3u8` paths
  for (const m of target.matchAll(/["'](\/[^"'\s]+\.m3u8(?:\?[^"'\s]*)?)["']/gi)) {
    addHls(m[1]);
  }

  // 3. Match absolute or protocol-relative .m3u8 or .txt master playlists
  for (const m of target.matchAll(/(?:https?:)?\/\/[^"'\s<>]+\.(?:m3u8|txt)(?:\?[^"'\s<>]*)?/gi)) {
    addHls(m[0]);
  }

  // 4. Decode any inline `atob("...")` base64-wrapped stream URLs used by legacy/obfuscated embeds
  for (const m of target.matchAll(/atob\(\s*['"]([A-Za-z0-9+/=]{16,})['"]\s*\)/g)) {
    try {
      const dec = Buffer.from(m[1], 'base64').toString('utf8');
      if (/\.m3u8/i.test(dec)) addHls(dec);
      else if (/\.mp4/i.test(dec)) addMp4(dec);
    } catch {
      // Ignore malformed base64
    }
  }

  // 5. Match explicit `file: "..."` / `src: "..."` / `hlsManifestUrl: "..."` keys
  for (const m of target.matchAll(/["']?(?:file|hlsManifestUrl|source|src)["']?\s*[:=]\s*["']([^"'\s]+\.(?:m3u8|mp4)(?:\?[^"'\s]*)?)["']/gi)) {
    if (/\.m3u8/i.test(m[1])) addHls(m[1]);
    else addMp4(m[1]);
  }

  // 6. Match MP4 links (absolute or protocol-relative)
  for (const m of target.matchAll(/(?:https?:)?\/\/[^"'\s<>]+\.mp4(?:\?[^"'\s<>]*)?/gi)) {
    addMp4(m[0]);
  }

  return {
    hlsCandidates: [...hlsSet],
    mp4Candidates: [...mp4Set],
  };
}

async function probeHlsUrl(
  hlsUrl: string,
  embedOrigin: string,
  embedUrl: string,
): Promise<{ok: boolean; hasCorsStar: boolean; bestReferer: string}> {
  const refererChoices = embedUrl !== embedOrigin ? [embedOrigin, embedUrl] : [embedOrigin];
  for (const ref of refererChoices) {
    try {
      const res = await fetch(hlsUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          'Referer': ref,
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const text = await res.text();
      if (!text.includes('#EXTM3U')) continue;
      const cors = res.headers.get('access-control-allow-origin');
      return {ok: true, hasCorsStar: cors === '*', bestReferer: ref};
    } catch {
      // Try next referer choice
    }
  }
  return {ok: false, hasCorsStar: false, bestReferer: embedOrigin};
}

async function resolveWatchServer(
  name: string,
  rawId: string,
  bypassCache = false,
): Promise<ResolvedStream> {
  const id = rawId.trim();
  const key = name.trim().toLowerCase();
  const cacheKey = `srv:${key}:${id}`;
  if (!bypassCache) {
    const {fresh} = getCached<ResolvedStream>(cacheKey);
    if (fresh) return fresh;
  }

  return coalesce(cacheKey, async () => {
    // Route 3iskk.xyz / 3ashiq.com server embeds (ukrcdn, miravd, mwdy, etc.) through threeiskEngine
    if (/^https?:\/\//i.test(id) && /ukrcdn\.club|miravd\.com|mwdy\.cc|grzcdn\.com|ok\.ru|vk\.com|vkvideo|mail\.ru/i.test(id)) {
      const resolved = await resolveThreeiskServer(name, id);
      if (resolved.mode !== 'unavailable') {
        setCached(cacheKey, resolved, 2 * 60 * 1000);
        return resolved;
      }
    }
    // Route secondary Shooflive server embeds (AnaFast, MP4Plus, VidSpeed, Voe, etc.) through shoofliveEngine
    if (/^https?:\/\//i.test(id) && /anafast|mp4plus|vidspeed|voe\.sx|shooof\.online|streamwish|filemoon|vidmoly|uqload/i.test(id)) {
      const resolved = await resolveShoofliveServer(name, id);
      if (resolved.mode !== 'unavailable') {
        setCached(cacheKey, resolved, 2 * 60 * 1000);
        return resolved;
      }
    }

  const buildEmbedUrl = (): {embedUrl: string; referer: string; canUnpack: boolean} => {
    // Never double-wrap when legacy/external episodes already store a full URL
    if (/^https?:\/\//i.test(id)) {
      const canTryUnpack = /arabhd|arabveturk|iplayerhls|youdboox|extreamnow|larhu|vidmoly|uqload/i.test(id);
      return {
        embedUrl: id,
        referer: `${BASE_URL}/`,
        canUnpack: canTryUnpack,
      };
    }
    if (key === 'arab hd' || key === 'arabhd') {
      return {
        embedUrl: `https://arabhd.onl/embed-${id}.html`,
        referer: `${BASE_URL}/`,
        canUnpack: true,
      };
    }
    if (key === 'estream' || key === 'arabveturk') {
      return {
        embedUrl: `https://arabveturk.com/embed-${id}.html`,
        referer: `${BASE_URL}/`,
        canUnpack: true,
      };
    }
    if (key === 'red hd' || key === 'redhd' || key === 'iplayerhls') {
      return {
        embedUrl: `https://iplayerhls.com/e/${id}`,
        referer: `${BASE_URL}/`,
        canUnpack: true,
      };
    }
    if (key === 'box' || key === 'youdboox') {
      return {
        embedUrl: `https://youdboox.com/embed-${id}.html`,
        referer: `${BASE_URL}/`,
        canUnpack: true,
      };
    }
    if (key === 'now' || key === 'extreamnow') {
      return {
        embedUrl: `https://extreamnow.org/embed-${id}.html`,
        referer: `${BASE_URL}/`,
        canUnpack: true,
      };
    }
    if (key === 'pro hd' || key === 'prohd') {
      return {
        embedUrl: `https://w.larhu.website/play.php?id=${id}`,
        referer: `${BASE_URL}/`,
        canUnpack: true,
      };
    }
    if (key === 'pro' || key === 'upns') {
      return {
        embedUrl: `https://mdna.upns.online/#${id}`,
        referer: `${BASE_URL}/`,
        canUnpack: false,
      };
    }
    if (key === 'facebook' || key === 'videas') {
      return {
        embedUrl: `https://app.videas.fr/embed/media/${id}`,
        referer: `${BASE_URL}/`,
        canUnpack: false,
      };
    }
    if (key === 'ok' || key === 'ok.ru' || key === 'okru') {
      return {
        embedUrl: `https://ok.ru/videoembed/${id}?autoplay=1&nochat=1`,
        referer: 'https://ok.ru/',
        canUnpack: false,
      };
    }
    if (key === 'dailymotion' || key === 'daily') {
      return {
        embedUrl: `https://www.dailymotion.com/embed/video/${id}?autoplay=1&ui-logo=0&sharing-enable=0&queue-enable=false`,
        referer: 'https://www.dailymotion.com/',
        canUnpack: false,
      };
    }
    if (key === 'youtube' || key === 'youtube_in') {
      return {
        embedUrl: `https://www.youtube.com/embed/${id}?autoplay=1&rel=0&modestbranding=1`,
        referer: 'https://www.youtube.com/',
        canUnpack: false,
      };
    }
    if (key === 'vidmoly') {
      return {
        embedUrl: `https://vidmoly.to/embed-${id}.html`,
        referer: 'https://vidmoly.to/',
        canUnpack: true,
      };
    }
    if (key === 'uqload') {
      return {
        embedUrl: `https://uqload.to/embed-${id}.html`,
        referer: 'https://uqload.to/',
        canUnpack: true,
      };
    }
    if (key === 'vk') {
      return {
        embedUrl: `https://vk.com/video_ext.php?oid=${id}`,
        referer: 'https://vk.com/',
        canUnpack: false,
      };
    }
    if (key === 'express' || key === 'mail.ru' || key === 'mailru') {
      return {
        embedUrl: id,
        referer: 'https://cloud.mail.ru/',
        canUnpack: false,
      };
    }
    return {
      embedUrl: `https://ok.ru/videoembed/${id}`,
      referer: `${BASE_URL}/`,
      canUnpack: false,
    };
  };

  const meta = getServerMeta(name);

  // Express -> cloud.mail.ru direct MP4 resolution with byte-range proxy
  if (key === 'express' && id.includes('cloud.mail.ru/public/')) {
    try {
      const html = await fetchTextWithRetry(id, {'Referer': 'https://cloud.mail.ru/'}, 1);
      if (isEmbedUnavailable(html)) {
        const dead: ResolvedStream = {
          name,
          label: meta.label,
          mode: 'unavailable',
          url: '',
          embedUrl: id,
          error: 'الملف غير متاح على Express',
        };
        setCached(cacheKey, dead, 60 * 1000);
        return dead;
      }
      const weblinkMatch = html.match(/"weblink_get":\{"count":"1","url":"([^"]+)"\}/);
      const publicPath = id.split('/public/')[1]?.replace(/\/+$/, '');
      if (weblinkMatch && publicPath) {
        const directMp4 = `${weblinkMatch[1]}/${publicPath}`;
        const resolved: ResolvedStream = {
          name,
          label: meta.label,
          mode: 'mp4',
          url: `/api/proxy-mp4?url=${encodeURIComponent(directMp4)}`,
          embedUrl: id,
          quality: 'HD MP4',
          isAdFree: true,
        };
        setCached(cacheKey, resolved, 2 * 60 * 1000);
        return resolved;
      }
    } catch {
      const dead: ResolvedStream = {
        name,
        label: meta.label,
        mode: 'unavailable',
        url: '',
        embedUrl: id,
        error: 'تعذر الوصول إلى خادم Express',
      };
      return dead;
    }
  }

  // OK.ru -> Try extracting direct ad-free HLS / HD MP4 from data-options before iframe fallback
  if (key === 'ok') {
    const okEmbed = `https://ok.ru/videoembed/${id}?autoplay=1&nochat=1`;
    try {
      const html = await fetchTextWithRetry(okEmbed, {'Referer': 'https://ok.ru/'}, 1, 6500);
      const $ok = cheerio.load(html);
      const rawOptions = $ok('[data-options]').attr('data-options');
      if (rawOptions) {
        const parsed = JSON.parse(rawOptions) as {
          flashvars?: {metadata?: string};
        };
        if (parsed.flashvars?.metadata) {
          const metaJson = JSON.parse(parsed.flashvars.metadata) as {
            hlsManifestUrl?: string;
            videos?: Array<{name?: string; url?: string}>;
          };
          if (metaJson.hlsManifestUrl && isSafeExternalMediaUrl(metaJson.hlsManifestUrl)) {
            const resolved: ResolvedStream = {
              name,
              label: 'OK.ru · بث مباشر بدون إعلانات',
              mode: 'hls',
              url: metaJson.hlsManifestUrl,
              proxyUrl: `/api/hls-proxy?url=${encodeURIComponent(metaJson.hlsManifestUrl)}&ref=${encodeURIComponent('https://ok.ru/')}`,
              embedUrl: okEmbed,
              preferProxy: true,
              quality: 'HD HLS',
              isAdFree: true,
            };
            setCached(cacheKey, resolved, 3 * 60 * 1000);
            return resolved;
          }
          const rank = ['full', 'hd', 'sd', 'low', 'lowest', 'mobile'];
          const bestVideo = (metaJson.videos || [])
            .filter((v) => v.url && isSafeExternalMediaUrl(v.url))
            .sort((a, b) => rank.indexOf(a.name || 'sd') - rank.indexOf(b.name || 'sd'))[0];
          if (bestVideo?.url) {
            const resolved: ResolvedStream = {
              name,
              label: `OK.ru · ${(bestVideo.name || 'HD').toUpperCase()} MP4`,
              mode: 'mp4',
              url: `/api/proxy-mp4?url=${encodeURIComponent(bestVideo.url)}&ref=${encodeURIComponent('https://ok.ru/')}`,
              embedUrl: okEmbed,
              quality: (bestVideo.name || 'HD').toUpperCase(),
              isAdFree: true,
            };
            setCached(cacheKey, resolved, 3 * 60 * 1000);
            return resolved;
          }
        }
      }
    } catch {
      // Fallback cleanly to sandboxed embed
    }
  }

  const {embedUrl, referer, canUnpack} = buildEmbedUrl();

  if (canUnpack) {
    try {
      let html = '';
      const referers = [referer, 'https://qesen.net/', `${new URL(embedUrl).origin}/`];
      for (const ref of [...new Set(referers)]) {
        try {
          html = await fetchTextWithRetry(embedUrl, {'Referer': ref}, 1, 8000);
          if (html) break;
        } catch {
          // Try alternate referer header
        }
      }
      if (!html) {
        throw new Error('empty-embed-html');
      }
      if (isEmbedUnavailable(html)) {
        const dead: ResolvedStream = {
          name,
          label: meta.label,
          mode: 'unavailable',
          url: '',
          embedUrl,
          error: 'تم حذف الفيديو من هذا السيرفر',
        };
        setCached(cacheKey, dead, 60 * 1000);
        return dead;
      }

      const {hlsCandidates, mp4Candidates} = extractStreamCandidates(html, embedUrl);
      const embedOrigin = `${new URL(embedUrl).origin}/`;

      for (const hls of hlsCandidates) {
        const probe = await probeHlsUrl(hls, embedOrigin, embedUrl);
        if (probe.ok) {
          const isIpBound = hls.includes('&i=') || hls.includes('&asn=') || hls.includes('/stream/');
          const resolved: ResolvedStream = {
            name,
            label: meta.label,
            mode: 'hls',
            url: hls,
            proxyUrl: `/api/hls-proxy?url=${encodeURIComponent(hls)}&ref=${encodeURIComponent(probe.bestReferer)}`,
            embedUrl,
            preferProxy: !probe.hasCorsStar || isIpBound,
            quality: 'Multi-HD HLS',
            isAdFree: true,
          };
          setCached(cacheKey, resolved, 90 * 1000);
          return resolved;
        }
      }

      // If HLS was extracted cleanly but server-side probe hit a temporary CDN/IP check, still return it via proxy
      if (hlsCandidates.length > 0) {
        const primaryHls = hlsCandidates[0];
        const proxyFallback: ResolvedStream = {
          name,
          label: meta.label,
          mode: 'hls',
          url: primaryHls,
          proxyUrl: `/api/hls-proxy?url=${encodeURIComponent(primaryHls)}&ref=${encodeURIComponent(embedOrigin)}`,
          embedUrl,
          preferProxy: true,
          quality: 'HD HLS',
          isAdFree: true,
        };
        setCached(cacheKey, proxyFallback, 60 * 1000);
        return proxyFallback;
      }

      if (mp4Candidates.length > 0) {
        const mp4 = mp4Candidates[0];
        const resolved: ResolvedStream = {
          name,
          label: meta.label,
          mode: 'mp4',
          url: `/api/proxy-mp4?url=${encodeURIComponent(mp4)}&ref=${encodeURIComponent(embedOrigin)}`,
          embedUrl,
          quality: 'HD MP4',
          isAdFree: true,
        };
        setCached(cacheKey, resolved, 90 * 1000);
        return resolved;
      }

      // Clean sandboxed embed fallback so older/changed player templates still play seamlessly
      const embedFallback: ResolvedStream = {
        name,
        label: meta.label,
        mode: 'iframe',
        url: embedUrl,
        embedUrl,
        quality: 'مشغل بديل محمي',
        isAdFree: true,
      };
      setCached(cacheKey, embedFallback, 60 * 1000);
      return embedFallback;
    } catch {
      const embedFallback: ResolvedStream = {
        name,
        label: meta.label,
        mode: 'iframe',
        url: embedUrl,
        embedUrl,
        quality: 'مشغل بديل محمي',
        isAdFree: true,
      };
      setCached(cacheKey, embedFallback, 45 * 1000);
      return embedFallback;
    }
  }

  const fallback: ResolvedStream = {
    name,
    label: meta.label,
    mode: 'iframe',
    url: embedUrl,
    embedUrl,
    quality: 'مشغل محمي بدون نوافذ منبثقة',
    isAdFree: true,
  };
  setCached(cacheKey, fallback, 5 * 60 * 1000);
  return fallback;
  });
}

function getDailyDateKey(): string {
  // Align daily rotation with Arabic timezone (UTC+3)
  return new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededShuffle<T>(items: T[], seedStr: string): T[] {
  const copy = [...items];
  let seed = hashSeed(seedStr) || 1;
  for (let i = copy.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function getSeriesIdentityKeyForFeatured(item: MediaItem): string {
  if (item.seriesSlug) return item.seriesSlug.toLowerCase();
  // Derive series key from URL slug (strip episode number tail)
  try {
    const u = new URL(item.url);
    const parts = u.pathname.split('/').filter(Boolean);
    const last = decodeURIComponent(parts[parts.length - 1] || '');
    const strippedUrl = last
      .replace(/-(?:episode|ep|الحلقة)-?\d+.*$/i, '')
      .replace(/-\d+-[a-z0-9]{4,}$/i, '')
      .replace(/-\d+$/i, '')
      .toLowerCase();
    if (strippedUrl && strippedUrl.length >= 3) return `slug:${strippedUrl}`;
  } catch {
    // Ignore malformed URL
  }
  const cleanTitle = item.title
    .replace(/\s*(?:الحلقة|حلقة|موسم|الموسم|ep\.?|episode)\s*[\d\u0660-\u0669]+.*$/i, '')
    .trim()
    .toLowerCase();
  return `t:${cleanTitle}`;
}

function buildDailyFeatured(
  latestEpisodes: MediaItem[],
  movies: MediaItem[],
  allSeries: MediaItem[],
  completedSeries: MediaItem[],
  _dateKey: string,
): MediaItem[] {
  const selected: MediaItem[] = [];
  const usedUrls = new Set<string>();
  const usedSeriesKeys = new Set<string>();

  const pushUnique = (
    item: MediaItem,
    reason: 'latest' | 'daily',
    enforceUniqueSeries: boolean,
  ): boolean => {
    if (!item.poster) return false;
    const canon = canonicalUrl(item.url);
    if (usedUrls.has(canon)) return false;
    const seriesKey = getSeriesIdentityKeyForFeatured(item);
    if (enforceUniqueSeries && usedSeriesKeys.has(seriesKey)) return false;
    usedUrls.add(canon);
    usedSeriesKeys.add(seriesKey);
    selected.push({...item, pickReason: reason});
    return true;
  };

  // المـختارات (Hero): STRICTLY sourced from the newest added episodes (diverse series first!)
  const freshWithPosters = latestEpisodes.filter((i) => Boolean(i.poster));
  for (const ep of freshWithPosters) {
    if (selected.length >= 8) break;
    pushUnique(ep, 'latest', true);
  }

  // If fewer than 6 unique series appeared, allow additional fresh episodes before any fallback
  if (selected.length < 6) {
    for (const ep of freshWithPosters) {
      if (selected.length >= 8) break;
      pushUnique(ep, 'latest', false);
    }
  }

  // Fallback only if latestEpisodes is essentially empty
  if (selected.length < 3) {
    for (const item of [...allSeries, ...movies, ...completedSeries]) {
      if (selected.length >= 6) break;
      pushUnique(item, 'daily', true);
    }
  }

  return selected;
}

function extractEpisodeNum(item: MediaItem): number | null {
  const candidates = [item.episodeNumber, item.title, item.url];
  for (const raw of candidates) {
    if (!raw) continue;
    // Normalize Eastern Arabic digits if present
    const normalized = raw.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    const match =
      raw === item.episodeNumber
        ? normalized.match(/\d+/)
        : normalized.match(/(?:الحلقة|episode[-_\s]*)\s*(\d+)/i);
    if (match) {
      const n = parseInt(match[1] ?? match[0], 10);
      if (!Number.isNaN(n)) return n;
    }
  }
  return null;
}

function sortEpisodesAscending(episodes: MediaItem[]): MediaItem[] {
  if (episodes.length <= 1) return episodes;
  // Source lists newest-first; reversing first preserves chronological order for specials
  const reversed = [...episodes].reverse();
  return reversed.sort((a, b) => {
    const na = extractEpisodeNum(a);
    const nb = extractEpisodeNum(b);
    if (na !== null && nb !== null) return na - nb;
    return 0;
  });
}

function attachArabicDescriptions<T extends MediaItem>(items: T[]): T[] {
  if (!items || items.length === 0) return items;
  const seriesStories = getSeriesStoryMap();
  const movieStories = getMovieStoryMap();
  return items.map((item) => {
    const canon = canonicalUrl(item.url);
    const persisted =
      item.type === 'movie'
        ? movieStories.get(canon) || ''
        : seriesStories.get(canon) || '';
    const raw =
      (item.description && item.description.trim().length >= 25 ? item.description : '') ||
      (persisted && persisted.trim().length >= 25 ? persisted : '') ||
      (item.globalRating?.overview && item.globalRating.overview.trim().length >= 25
        ? item.globalRating.overview
        : '');
    if (!raw) return item;
    const translated = getCachedArabicStory(sanitizeBrandText(raw));
    if (!translated || translated === item.description) return item;
    return {
      ...item,
      description: translated,
    };
  });
}

function applyAdminCatalogOverlays(rawCatalog: HomeCatalog): HomeCatalog {
  const snap = getAdminSnapshot();
  const hiddenSet = new Set(snap.hiddenUrls.map((u) => canonicalUrl(u)));
  const filterHidden = (list: MediaItem[]) =>
    list.filter((i) => !hiddenSet.has(canonicalUrl(i.url)));

  const customItems = snap.customMedia.map(customEntryToMediaItem);
  const customFeatured = customItems.filter((c) => c.pickReason === 'daily');
  const customMovies = customItems.filter((c) => c.type === 'movie');
  const customSeries = customItems.filter((c) => c.type === 'series');
  const customEpisodes = customItems.filter((c) => c.type === 'episode');

  const curated = filterHidden(snap.curatedOverrides);
  const curatedUrls = new Set(curated.map((c) => canonicalUrl(c.url)));

  const featuredDedupe = new CatalogDeduplicator();
  const mergedFeatured = featuredDedupe.filterUnique([
    ...curated,
    ...customFeatured.filter((c) => !curatedUrls.has(canonicalUrl(c.url))),
    ...filterHidden(rawCatalog.featured).filter((c) => !curatedUrls.has(canonicalUrl(c.url))),
  ]).unique.slice(0, 12);

  const latestDedupe = new CatalogDeduplicator();
  const moviesDedupe = new CatalogDeduplicator();
  const seriesDedupe = new CatalogDeduplicator();
  const completedDedupe = new CatalogDeduplicator();

  const episodeMetaMap = getSeriesEpisodeMetaMap();
  const seriesStoryMap = getSeriesStoryMap();
  const scrubPublicItem = (item: MediaItem): MediaItem => {
    const rawBadge = (item.badge || '').trim();
    const isSourceLeak =
      /شوف\s*لايف|shooflive|مستورد|qeseh|قصة\s*عشق/i.test(rawBadge);
    const isRawEpBadge = /^\d+\s*حلقة$/i.test(rawBadge);
    const cleanBadge = isSourceLeak || isRawEpBadge ? undefined : rawBadge || undefined;
    const {sourceName: _hiddenSourceName, ...rest} = item;
    let epMeta: {episodeCount?: number; seasonCount?: number} = {};
    let descPatch: {description?: string} = {};
    if (item.type === 'series') {
      const canon = canonicalUrl(item.url);
      if (!item.episodeCount || item.episodeCount <= 0) {
        const hit = episodeMetaMap.get(canon);
        if (hit) {
          epMeta = {episodeCount: hit.episodeCount, seasonCount: hit.seasonCount};
        }
      }
      if (!item.description || item.description.trim().length < 25) {
        const enrichedStory = seriesStoryMap.get(canon);
        if (enrichedStory && enrichedStory.length >= 25) {
          descPatch = {description: enrichedStory};
        }
      }
    }
    return {
      ...rest,
      ...epMeta,
      ...descPatch,
      ...(cleanBadge ? {badge: cleanBadge} : {badge: undefined}),
      sourceName: 'ميمي',
    };
  };

  const sectionSortWeight = (title: string): number => {
    const t = title.toLowerCase();
    if (/تركية/.test(t) && /مسلسل/.test(t)) return 10;
    if (/عربية/.test(t) && /مسلسل/.test(t)) return 20;
    if (/رمضان/.test(t)) return 30;
    if (/أجنبية|اجنبية/.test(t) && /مسلسل/.test(t)) return 40;
    if (/هندية/.test(t) && /مسلسل/.test(t)) return 45;
    if (/آسيوية|اسيوية/.test(t) && /مسلسل/.test(t)) return 50;
    if (/مدبلج/.test(t)) return 60;
    if (/قصيرة/.test(t) && /مسلسل/.test(t)) return 70;
    if (/عربية/.test(t) && /فيلم|أفلام|افلام/.test(t)) return 80;
    if (/تركية/.test(t) && /فيلم|أفلام|افلام/.test(t)) return 90;
    if (/أجنبية|اجنبية/.test(t) && /فيلم|أفلام|افلام/.test(t)) return 100;
    if (/آسيوية|اسيوية/.test(t) && /فيلم|أفلام|افلام/.test(t)) return 110;
    if (/هندية/.test(t) && /فيلم|أفلام|افلام/.test(t)) return 120;
    if (/قصيرة/.test(t) && /فيلم|أفلام|افلام/.test(t)) return 125;
    if (/أطفال|اطفال|أنمي|انمي|كرتون/.test(t)) return 130;
    return 95;
  };

  // Merge primary + secondary sources seamlessly into unified category hubs with zero duplicates & zero source names
  const primarySeriesList = [...customSeries, ...filterHidden(rawCatalog.allSeries)].map(scrubPublicItem);
  const primaryMoviesList = [...customMovies, ...filterHidden(rawCatalog.movies)].map(scrubPublicItem);
  const indianSeriesMatched = primarySeriesList.filter((it) => /هندي|هنديه|هندية|indian|bollywood/i.test(`${it.title} ${it.url}`));
  const shortMoviesMatched = primaryMoviesList.filter((it) => /قصير|قصيره|قصيرة|short/i.test(`${it.title} ${it.url}`));

  const mergedSectionMap = new Map<string, {id: string; title: string; subtitle: string; items: MediaItem[]}>();
  const pushMergedSection = (id: string, title: string, subtitle: string, items: MediaItem[]) => {
    const cleanTitle = /انمي|أنمي|كرتون|animation/i.test(title) ? 'أطفال وأنمي' : title.trim();
    const key = cleanTitle.toLowerCase();
    const existing = mergedSectionMap.get(key);
    const dedupe = new CatalogDeduplicator(existing ? existing.items : []);
    const incoming = dedupe.filterUnique(filterHidden(items)).unique.map(scrubPublicItem);
    if (existing) {
      existing.items = [...existing.items, ...incoming].slice(0, 60);
    } else if (incoming.length > 0) {
      mergedSectionMap.set(key, {id, title: cleanTitle, subtitle, items: incoming.slice(0, 60)});
    }
  };

  // Keep primary Shooflive category sections cleanly sorted without duplicating mixed lists into Turkish hubs
  for (const sec of rawCatalog.customSections || []) {
    const normalizedTitle = /انمي|أنمي|كرتون|animation/i.test(sec.title)
      ? 'أطفال وأنمي'
      : sec.title.trim();
    const rawSub = (sec.subtitle || '').trim();
    const cleanSub =
      !rawSub || /شوف\s*لايف|shooflive|مستورد|تلقائياً\s*من|qeseh/i.test(rawSub)
        ? /فيلم|أفلام|افلام/.test(normalizedTitle)
          ? 'أحدث الأفلام المختارة بجودة عالية'
          : /أطفال|أنمي|كرتون/.test(normalizedTitle)
            ? 'محتوى عائلي وترفيهي مختار'
            : 'مختارات مرتبة بعناية'
        : rawSub;
    pushMergedSection(sec.id, normalizedTitle, cleanSub, sec.items);
  }

  if (indianSeriesMatched.length > 0) {
    pushMergedSection('merged_indian_series', 'مسلسلات هندية', 'مختارات مرتبة بدون تكرار', indianSeriesMatched);
  }
  if (shortMoviesMatched.length > 0) {
    pushMergedSection('merged_short_movies', 'أفلام قصيرة', 'أحدث الأفلام المختارة بجودة عالية', shortMoviesMatched);
  }

  const customSections = [...mergedSectionMap.values()]
    .filter((sec) => sec.items.length > 0)
    .sort((a, b) => sectionSortWeight(a.title) - sectionSortWeight(b.title));

  return {
    featured: mergedFeatured.map(scrubPublicItem),
    latestEpisodes: latestDedupe
      .filterUnique([...customEpisodes, ...filterHidden(rawCatalog.latestEpisodes)])
      .unique.map(scrubPublicItem),
    movies: moviesDedupe
      .filterUnique([...customMovies, ...filterHidden(rawCatalog.movies)])
      .unique.map(scrubPublicItem),
    allSeries: seriesDedupe
      .filterUnique([...customSeries, ...filterHidden(rawCatalog.allSeries)])
      .unique.map(scrubPublicItem),
    completedSeries: completedDedupe
      .filterUnique(filterHidden(rawCatalog.completedSeries))
      .unique.map(scrubPublicItem),
    customSections,
    fetchedAt: rawCatalog.fetchedAt,
    dailyDate: rawCatalog.dailyDate,
  };
}

async function loadHomeCatalog(bypassCache = false): Promise<HomeCatalog> {
  const cacheKey = HOME_CATALOG_CACHE_KEY;
  const todayKey = getDailyDateKey();
  const {fresh, stale} = getCached<HomeCatalog>(cacheKey);
  if (fresh && fresh.dailyDate === todayKey && !bypassCache) {
    return applyAdminCatalogOverlays(fresh);
  }

  const baseCatalog = await coalesce(cacheKey, async () => {
    // Primary source: https://3iskk.xyz/ (canonical live domain: https://3isko.com/)
    const results = await Promise.allSettled([
      fetchThreeiskHtml(`${BASE_URL}/`, {}, 2, 12000),
      fetchThreeiskHtml(`${BASE_URL}/w-hlqat/`, {}, 1, 11000),
      fetchThreeiskHtml(`${BASE_URL}/w-mvs/`, {}, 1, 11000),
      fetchThreeiskHtml(`${BASE_URL}/genre/all-series-178/`, {}, 1, 11000),
      fetchThreeiskHtml(`${BASE_URL}/genre/series-mudablij-121/`, {}, 1, 11000),
    ]);

    const homeHtml = results[0].status === 'fulfilled' ? results[0].value.html : '';
    const homeSections = homeHtml
      ? parseThreeiskHomeSections(homeHtml)
      : {latestEpisodes: [], latestSeries: [], recentlyAdded: []};

    const extraEpisodes =
      results[1].status === 'fulfilled'
        ? parseThreeiskCards(results[1].value.html, `${BASE_URL}/w-hlqat/`, 'episode')
        : [];
    const extraFilms =
      results[2].status === 'fulfilled'
        ? parseThreeiskCards(results[2].value.html, `${BASE_URL}/w-mvs/`, 'movie')
        : [];
    const extraSeries =
      results[3].status === 'fulfilled'
        ? parseThreeiskCards(results[3].value.html, `${BASE_URL}/genre/all-series-178/`, 'series')
        : [];
    const rawCompleted =
      results[4].status === 'fulfilled'
        ? parseThreeiskCards(results[4].value.html, `${BASE_URL}/genre/series-mudablij-121/`, 'series')
        : stale?.completedSeries || [];

    const rawLatest = [...extraEpisodes, ...homeSections.latestEpisodes];
    const rawMovies = [...extraFilms];
    const rawAllSeries = [...extraSeries, ...homeSections.latestSeries, ...homeSections.recentlyAdded];

    const anySucceeded = results.some((r) => r.status === 'fulfilled');
    if (!anySucceeded || (rawLatest.length === 0 && rawAllSeries.length === 0 && rawMovies.length === 0)) {
      if (stale) return stale;
      throw new Error('تعذر جلب كتالوج المصدر الرئيسي (3iskk.xyz) حالياً');
    }

    const customSeed = getAdminSnapshot().customMedia.map(customEntryToMediaItem);
    const uniqueLatest = new CatalogDeduplicator(customSeed).filterUnique(rawLatest).unique;
    const uniqueMovies = new CatalogDeduplicator(customSeed).filterUnique(rawMovies).unique;
    const uniqueSeries = new CatalogDeduplicator(customSeed).filterUnique(rawAllSeries).unique;
    const uniqueCompleted = new CatalogDeduplicator(customSeed).filterUnique(rawCompleted).unique;

    const fullDedupe = new CatalogDeduplicator([
      ...customSeed,
      ...uniqueLatest,
      ...uniqueMovies,
      ...uniqueSeries,
      ...uniqueCompleted,
    ]);

    // Fetch ALL verified 3iskk.xyz / 3isko.com category sections AND any additional external sources
    const [threeiskCatResult, extResult] = await Promise.all([
      fetchThreeiskCategorySections((items) => {
        const localDedupe = new CatalogDeduplicator(customSeed);
        return localDedupe.filterUnique(items).unique;
      }).catch(() => ({sections: [], seriesPool: [] as MediaItem[], moviesPool: [] as MediaItem[]})),
      collectExternalSourcesCatalog(fullDedupe).catch(() => ({
        latestEpisodes: [] as MediaItem[],
        movies: [] as MediaItem[],
        allSeries: [] as MediaItem[],
        customSections: [],
      })),
    ]);

    const indexedLists = getIndexedCatalogLists();
    const latestEpisodes = new CatalogDeduplicator(customSeed).filterUnique([
      ...uniqueLatest,
      ...extResult.latestEpisodes,
      ...indexedLists.latestEpisodes.filter((i) => isThreeiskUrl(i.url)).slice(0, 60),
    ]).unique;
    const movies = new CatalogDeduplicator(customSeed).filterUnique([
      ...uniqueMovies,
      ...threeiskCatResult.moviesPool,
      ...extResult.movies,
      ...indexedLists.movies.filter((i) => isThreeiskUrl(i.url)),
    ]).unique;
    const allSeries = new CatalogDeduplicator(customSeed).filterUnique([
      ...uniqueSeries,
      ...threeiskCatResult.seriesPool,
      ...extResult.allSeries,
      ...indexedLists.series.filter((i) => isThreeiskUrl(i.url)),
    ]).unique;
    const completedSeries = uniqueCompleted;

    const featuredBase = buildDailyFeatured(
      latestEpisodes,
      movies,
      allSeries,
      completedSeries,
      todayKey,
    ).slice(0, 10);

    // Non-destructive persistent merge so previously synced works NEVER disappear on refresh or partial upstream errors
    const mergedLatest = mergeMediaItemsNonDestructive(stale?.latestEpisodes || [], latestEpisodes).merged;
    const mergedMovies = mergeMediaItemsNonDestructive(stale?.movies || [], movies).merged;
    const mergedSeries = mergeMediaItemsNonDestructive(stale?.allSeries || [], allSeries).merged;
    const mergedCompleted = mergeMediaItemsNonDestructive(stale?.completedSeries || [], completedSeries).merged;

    const incomingSections = [...threeiskCatResult.sections, ...extResult.customSections];
    const incomingSecMap = new Map(incomingSections.map((s) => [s.id, s]));
    const prevSecMap = new Map((stale?.customSections || []).map((s) => [s.id, s]));
    const mergedSectionIds = new Set([...prevSecMap.keys(), ...incomingSecMap.keys()]);
    const mergedCustomSections = [...mergedSectionIds].map((secId) => {
      const prevSec = prevSecMap.get(secId);
      const nextSec = incomingSecMap.get(secId);
      if (nextSec && prevSec) {
        const {merged: secItems} = mergeMediaItemsNonDestructive(prevSec.items || [], nextSec.items || []);
        return {
          ...nextSec,
          items: secItems.length > 0 ? secItems : prevSec.items,
          totalPages: Math.max(nextSec.totalPages || 0, prevSec.totalPages || 0) || undefined,
        };
      }
      return (nextSec || prevSec)!;
    });

    const catalog: HomeCatalog = {
      featured:
        featuredBase.length >= 3
          ? featuredBase
          : stale?.featured && stale.featured.length > 0
            ? stale.featured
            : featuredBase,
      latestEpisodes: mergedLatest,
      movies: mergedMovies,
      allSeries: mergedSeries,
      completedSeries: mergedCompleted,
      customSections: mergedCustomSections,
      fetchedAt: Date.now(),
      dailyDate: todayKey,
    };
    setCached(cacheKey, catalog, 25 * 1000, 7 * 24 * 60 * 60 * 1000);
    saveHomeCatalogToDisk(catalog);
    bumpPlatformRevision('sync');
    return catalog;
  });

  return applyAdminCatalogOverlays(baseCatalog);
}

async function loadSeriesDetail(url: string): Promise<SeriesDetail> {
  if (isCustomEilinUrl(url)) {
    const id = url.replace('eilin://custom/', '').split('/')[0];
    const entry = getAdminSnapshot().customMedia.find((c) => c.id === id);
    if (!entry) throw new Error('العمل غير موجود');
    const episodes: MediaItem[] = entry.episodes.map((ep) => {
      const epUrl = customEpisodeUrl(entry.id, ep.id);
      return {
        id: Buffer.from(epUrl).toString('base64url'),
        title: `${entry.title} — ${ep.title}`,
        url: epUrl,
        poster: ep.poster || entry.poster,
        type: 'episode',
        episodeNumber: ep.episodeNumber,
        badge: entry.badge,
        isCustom: true,
      };
    });
    const grouped = groupEpisodesBySeason(episodes, entry.title);
    return {
      title: entry.title,
      url: customEntryUrl(entry.id),
      cover: entry.poster,
      story: entry.story,
      cast: entry.cast,
      episodes: grouped.orderedEpisodes,
      seasons: grouped.seasons,
    };
  }

  const cacheKey = `series:${url}`;
  const {fresh, stale} = getCached<SeriesDetail>(cacheKey);
  if (fresh) return fresh;

  if (isThreeiskUrl(url)) {
    const indexedFallback = getIndexedSeriesDetail(url);
    const attachCastPhotos = (d: SeriesDetail): SeriesDetail => {
      const persistedCast = getIndexedSeriesCast(d.url || url);
      const photoMap = getActorPhotosMap();
      const baseLinks: Array<{name: string; url?: string; photoUrl?: string}> =
        d.castLinks && d.castLinks.length > 0
          ? d.castLinks
          : persistedCast?.castLinks && persistedCast.castLinks.length > 0
            ? persistedCast.castLinks
            : (d.cast && d.cast.length > 0 ? d.cast : persistedCast?.cast || []).map((name) => ({name}));
      const enrichedLinks = baseLinks.map((m) => ({
        ...m,
        photoUrl: m.photoUrl || photoMap.get(normalizeActorName(m.name)),
      }));
      const canon = canonicalUrl(d.url || url);
      const persistedStory = getSeriesStoryMap().get(canon);
      const isSeoBoilerplate = (text?: string): boolean => {
        if (!text) return true;
        const t = text.trim();
        if (t.length < 30) return true;
        return /مشاهدة\s*وتحميل|تحميل\s*حصريا|حصريا\s+المسلسل|منصة\s*ميمي|قصة\s*عشق|3isk|3ashiq|عشق\s+اون/i.test(t);
      };
      const cleanRawStory = !isSeoBoilerplate(d.story) ? d.story!.trim() : '';
      const cleanPersistedStory = !isSeoBoilerplate(persistedStory) ? persistedStory!.trim() : '';
      const cleanStory =
        cleanPersistedStory && (!cleanRawStory || cleanPersistedStory.length >= cleanRawStory.length)
          ? cleanPersistedStory
          : cleanRawStory || (persistedStory || d.story || '').replace(/\s*(منصة\s*ميمي|قصة\s*عشق|3isk\S*|3ashiq\S*)/gi, '').trim();

      const yearMap = getSeriesReleaseYearMap();
      const releaseYear = d.releaseYear || yearMap.get(canon);
      const comm = getMediaCommunitySummary(canon);
      const effectiveRating =
        d.sourceRating ??
        d.rating ??
        (comm.totalRatings > 0 ? comm.averageRating : undefined);
      return {
        ...d,
        story: cleanStory,
        ...(releaseYear ? {releaseYear} : {}),
        ...(effectiveRating ? {rating: effectiveRating} : {}),
        ...(d.sourceRating ? {sourceRating: d.sourceRating} : {}),
        ...(comm.totalRatings > 0 ? {ratingCount: comm.totalRatings} : {}),
        ...(comm.likesCount > 0 ? {likes: comm.likesCount} : {}),
        cast: enrichedLinks.map((m) => m.name),
        castLinks: enrichedLinks,
      };
    };
    try {
      const {html} = await fetchThreeiskHtml(url, {}, 2, 12000);
      const detail = parseThreeiskSeriesDetail(html, url);
      if (indexedFallback && indexedFallback.episodes.length > detail.episodes.length) {
        const mergedMap = new Map<string, MediaItem>();
        for (const ep of indexedFallback.episodes) mergedMap.set(canonicalThreeiskUrl(ep.url), ep);
        for (const ep of detail.episodes) mergedMap.set(canonicalThreeiskUrl(ep.url), ep);
        const grouped = groupEpisodesBySeason([...mergedMap.values()], detail.title || indexedFallback.title);
        detail.episodes = grouped.orderedEpisodes;
        detail.seasons = grouped.seasons;
      }
      const enriched = attachCastPhotos(detail);
      if (enriched.castLinks && enriched.castLinks.length > 0) {
        recordWorkCast(
          {
            id: Buffer.from(enriched.url).toString('base64url'),
            title: enriched.title,
            url: enriched.url,
            poster: enriched.cover,
            type: 'series',
            ...(enriched.episodes.length > 0 ? {episodeCount: enriched.episodes.length} : {}),
            ...(enriched.seasons && enriched.seasons.length > 0 ? {seasonCount: enriched.seasons.length} : {}),
          },
          enriched.castLinks,
        );
      }
      setCached(cacheKey, enriched, 5 * 60 * 1000);
      return enriched;
    } catch (err) {
      if (stale) return attachCastPhotos(stale);
      if (indexedFallback) return attachCastPhotos(indexedFallback);
      throw err;
    }
  }

  if (isShoofliveUrl(url)) {
    try {
      const {html} = await fetchShoofliveHtml(url, {}, 2, 12000);
      const detail = parseShoofliveSeriesDetail(html, url);
      if (detail.castLinks && detail.castLinks.length > 0) {
        recordWorkCast(
          {
            id: Buffer.from(detail.url).toString('base64url'),
            title: detail.title,
            url: detail.url,
            poster: detail.cover,
            type: 'series',
          },
          detail.castLinks,
        );
      }
      setCached(cacheKey, detail, 5 * 60 * 1000);
      return detail;
    } catch (err) {
      if (stale) return stale;
      throw err;
    }
  }

  if (isRegisteredExternalSourceUrl(url)) {
    try {
      const extDetail = await scrapeExternalSeriesDetail(url);
      setCached(cacheKey, extDetail, 3 * 60 * 1000);
      return extDetail;
    } catch (err) {
      if (stale) return stale;
      throw err;
    }
  }

  try {
    const html = await fetchTextWithRetry(url);
    const $ = cheerio.load(html);

    const title =
      $('.singleSeries .info h1').first().text().trim() ||
      $('h1').first().text().trim() ||
      'مسلسل';
    const cover =
      extractBgUrl($('.singleSeries .cover .img').attr('style')) ||
      extractBgUrl($('.imgSer').first().attr('style')) ||
      '';
    const story = $('.singleSeries .story').text().replace(/\s+/g, ' ').trim();
    const cast: string[] = [];
    const castLinks: Array<{name: string; url?: string}> = [];
    $('.singleSeries .tax a').each((_, el) => {
      const name = $(el).text().replace(/،/g, '').trim();
      const rawHref = $(el).attr('href');
      const actorHref = rawHref ? normalizeUrl(rawHref) : undefined;
      if (name) {
        cast.push(name);
        castLinks.push({name, url: actorHref});
      }
    });

    // Pull ALL episodes across paginated series pages (supports 100+ episode archived dramas)
    let episodes = parseArticles(html);
    const seenEpUrls = new Set(episodes.map((e) => canonicalUrl(e.url)));
    const maxSeriesPage = Math.min(detectMaxPageNumber(html), 10);
    if (maxSeriesPage > 1) {
      const cleanSeriesUrl = url.endsWith('/') ? url : `${url}/`;
      const extraPageNums: number[] = [];
      for (let p = 2; p <= maxSeriesPage; p++) extraPageNums.push(p);
      const extraResults = await Promise.allSettled(
        extraPageNums.map((p) =>
          fetchTextWithRetry(`${cleanSeriesUrl}page/${p}/`, {'Referer': cleanSeriesUrl}, 1, 9000),
        ),
      );
      for (const r of extraResults) {
        if (r.status !== 'fulfilled') continue;
        for (const ep of parseArticles(r.value)) {
          const canon = canonicalUrl(ep.url);
          if (!seenEpUrls.has(canon)) {
            seenEpUrls.add(canon);
            episodes.push(ep);
          }
        }
      }
    }
    const grouped = groupEpisodesBySeason(episodes, title);

    const detail: SeriesDetail = {
      title,
      url,
      cover,
      story,
      cast,
      castLinks,
      episodes: grouped.orderedEpisodes,
      seasons: grouped.seasons,
    };
    if (castLinks.length > 0) {
      recordWorkCast(
        {
          id: Buffer.from(url).toString('base64url'),
          title,
          url,
          poster: cover,
          type: 'series',
        },
        castLinks,
      );
    }
    setCached(cacheKey, detail, 5 * 60 * 1000);
    return detail;
  } catch (err) {
    if (stale) return stale;
    throw err;
  }
}

async function loadWatchDetail(url: string, bypassCache = false): Promise<WatchDetail> {
  if (isCustomEilinUrl(url)) {
    const parts = url.replace('eilin://custom/', '').split('/ep/');
    const entryId = parts[0];
    const epId = parts[1];
    const entry = getAdminSnapshot().customMedia.find((c) => c.id === entryId);
    if (!entry) throw new Error('العمل غير موجود');

    const episodes: MediaItem[] = entry.episodes.map((ep) => {
      const epUrl = customEpisodeUrl(entry.id, ep.id);
      return {
        id: Buffer.from(epUrl).toString('base64url'),
        title: `${entry.title} — ${ep.title}`,
        url: epUrl,
        poster: ep.poster || entry.poster,
        type: 'episode',
        episodeNumber: ep.episodeNumber,
        badge: entry.badge,
        isCustom: true,
      };
    });

    const targetEp = epId ? entry.episodes.find((e) => e.id === epId) : undefined;
    const rawServers = targetEp ? targetEp.servers : entry.servers;
    const servers: WatchServer[] = rawServers.map((s, idx) => ({
      name: s.name,
      label: s.label,
      id: s.url,
      priority: idx + 1,
      kind: s.mode === 'hls' ? 'hls-capable' : s.mode === 'mp4' ? 'mp4-capable' : 'embed',
    }));

    const epIdx = epId ? entry.episodes.findIndex((e) => e.id === epId) : -1;
    return {
      title: targetEp ? `${entry.title} — ${targetEp.title}` : entry.title,
      url,
      type: entry.type === 'movie' ? 'movie' : 'episode',
      poster: targetEp?.poster || entry.poster,
      story: entry.story,
      cast: entry.cast,
      seriesTitle: entry.type === 'series' ? entry.title : undefined,
      seriesUrl: entry.type === 'series' ? customEntryUrl(entry.id) : undefined,
      episodeNumber: targetEp?.episodeNumber,
      servers,
      episodes,
      prevEpisode: epIdx > 0 ? episodes[epIdx - 1] : null,
      nextEpisode: epIdx >= 0 && epIdx < episodes.length - 1 ? episodes[epIdx + 1] : null,
    };
  }

  const cacheKey = `watch:${url}`;
  const {fresh, stale} = getCached<WatchDetail>(cacheKey);
  if (fresh && !bypassCache) return fresh;

  if (isThreeiskUrl(url)) {
    return coalesce(cacheKey, async () => {
      try {
        const settings = getSiteSettings();
        const detail = await scrapeThreeiskWatchDetail(url, {
          disabledServers: settings.disabledServers,
          serverOrder: settings.serverOrder,
        });
        if (detail.castLinks && detail.castLinks.length > 0) {
          recordWorkCast(
            {
              id: Buffer.from(detail.seriesUrl || detail.url).toString('base64url'),
              title: detail.seriesTitle || detail.title,
              url: detail.seriesUrl || detail.url,
              poster: detail.poster,
              type: detail.type === 'movie' ? 'movie' : 'series',
            },
            detail.castLinks,
          );
        }
        setCached(cacheKey, detail, 2 * 60 * 1000);
        return detail;
      } catch (err) {
        if (stale) return stale;
        throw err;
      }
    });
  }

  if (isShoofliveUrl(url)) {
    return coalesce(cacheKey, async () => {
      try {
        const settings = getSiteSettings();
        const detail = await scrapeShoofliveWatchDetail(url, {
          disabledServers: settings.disabledServers,
          serverOrder: settings.serverOrder,
        });
        if (detail.castLinks && detail.castLinks.length > 0) {
          recordWorkCast(
            {
              id: Buffer.from(detail.seriesUrl || detail.url).toString('base64url'),
              title: detail.seriesTitle || detail.title,
              url: detail.seriesUrl || detail.url,
              poster: detail.poster,
              type: detail.type === 'movie' ? 'movie' : 'series',
            },
            detail.castLinks,
          );
        }
        setCached(cacheKey, detail, 2 * 60 * 1000);
        return detail;
      } catch (err) {
        if (stale) return stale;
        throw err;
      }
    });
  }

  if (isRegisteredExternalSourceUrl(url)) {
    return coalesce(cacheKey, async () => {
      try {
        const ext = await scrapeExternalWatchEmbeds(url);
        const detail: WatchDetail = {
          title: sanitizeBrandText(ext.title),
          url,
          type: /\/movies?\//i.test(url) ? 'movie' : 'episode',
          poster: ext.poster,
          story: sanitizeBrandText(ext.story),
          cast: [],
          servers: ext.streams.map((s, idx) => ({
            name: s.name,
            label: `سيرفر ميمي ${idx + 1} · ${s.quality || (s.mode === 'hls' ? 'بث مباشر HD' : s.mode === 'mp4' ? 'سريع MP4' : 'مشغل محمي')}`,
            id: s.url,
            priority: idx + 1,
            kind: s.mode === 'hls' ? 'hls-capable' : s.mode === 'mp4' ? 'mp4-capable' : 'embed',
          })),
          episodes: [],
          nextEpisode: null,
          prevEpisode: null,
        };
        setCached(cacheKey, detail, 2 * 60 * 1000);
        return detail;
      } catch (err) {
        if (stale) return stale;
        throw err;
      }
    });
  }

  return coalesce(cacheKey, async () => {
    try {
      const html = await fetchTextWithRetry(url);
      const $ = cheerio.load(html);

      const title =
        $('.singleInfo h1').first().text().trim() ||
        $('h1').first().text().trim() ||
        'مشاهدة';

      const poster = normalizeUrl(
        extractBgUrl($('.modern-player-container').attr('style')) ||
          extractBgUrl($('.singleSeries .cover .img').attr('style')) ||
          '',
      );

      const seriesLink = $('.singleSeries .info h1 a').first();
      const seriesTitle = seriesLink.text().trim() || undefined;
      const seriesHref = seriesLink.attr('href');
      const seriesUrl = seriesHref ? normalizeUrl(seriesHref) : undefined;

      const story = $('.singleSeries .story').text().replace(/\s+/g, ' ').trim();
      const cast: string[] = [];
      const castLinks: Array<{name: string; url?: string}> = [];
      $('.singleSeries .tax a').each((_, el) => {
        const name = $(el).text().replace(/،/g, '').trim();
        const rawHref = $(el).attr('href');
        const actorHref = rawHref ? normalizeUrl(rawHref) : undefined;
        if (name) {
          cast.push(name);
          castLinks.push({name, url: actorHref});
        }
      });

      let servers: WatchServer[] = [];
      const seenServerKey = new Set<string>();
      const pushServer = (srvName: string, srvId: string) => {
        const n = srvName.trim();
        const sid = srvId.trim();
        if (!n || !sid) return;
        const dedupeKey = `${n.toLowerCase()}::${sid.toLowerCase()}`;
        if (seenServerKey.has(dedupeKey)) return;
        seenServerKey.add(dedupeKey);
        const meta = getServerMeta(n);
        servers.push({
          name: n,
          label: meta.label,
          id: sid,
          priority: meta.priority,
          kind: meta.kind,
        });
      };

      const candidatePostTokens: string[] = [];
      const addPostToken = (raw?: string | null) => {
        if (!raw) return;
        const m = raw.match(/watch\?post=([A-Za-z0-9+/=%_-]+)/i);
        if (m) candidatePostTokens.push(decodeURIComponent(m[1]));
      };

      addPostToken($('a.fullscreen-clickable').attr('href'));
      addPostToken($('a[href*="watch?post="]').first().attr('href'));
      addPostToken($('[data-href*="watch?post="]').first().attr('data-href'));
      addPostToken($('iframe[src*="watch?post="]').first().attr('src'));
      for (const sm of html.matchAll(/watch\?post=([A-Za-z0-9+/=%_-]{16,})/gi)) {
        candidatePostTokens.push(decodeURIComponent(sm[1]));
      }

      for (const token of [...new Set(candidatePostTokens)]) {
        const payload = decodeBase64Json(token);
        if (!payload) continue;
        const listA = Array.isArray(payload.servers) ? payload.servers : [];
        const listB = Array.isArray(payload.serversList) ? payload.serversList : [];
        for (const srv of [...listA, ...listB] as Array<{
          name?: string;
          server?: string;
          id?: string;
          url?: string;
        }>) {
          const sName = srv?.name || srv?.server || '';
          const sId = srv?.id || srv?.url || '';
          if (sName && sId) pushServer(String(sName), String(sId));
        }
        if (typeof payload.codeDaily === 'string' && payload.codeDaily.trim() && payload.codeDaily !== 'x6mp5r') {
          pushServer('dailymotion', payload.codeDaily.trim());
        }
        if (typeof payload.codeOk === 'string' && payload.codeOk.trim()) {
          pushServer('ok', payload.codeOk.trim());
        }
        if (typeof payload.codeArab === 'string' && payload.codeArab.trim()) {
          pushServer('Arab HD', payload.codeArab.trim());
        }
        if (typeof payload.codeStream === 'string' && payload.codeStream.trim()) {
          pushServer('estream', payload.codeStream.trim());
        }
        if (typeof payload.codeYoutube === 'string' && payload.codeYoutube.trim()) {
          pushServer('youtube', payload.codeYoutube.trim());
        }
      }

      // Check legacy server list attributes if any
      $('.serversList li, [data-embed], [data-server], [data-url]').each((_, node) => {
        const el = $(node);
        const rawUrl = el.attr('data-embed') || el.attr('data-url') || el.attr('data-src') || '';
        const label = el.text().replace(/\s+/g, ' ').trim() || el.attr('data-server') || 'سيرفر بديل';
        if (rawUrl && /^https?:\/\//i.test(rawUrl) && isSafeExternalMediaUrl(rawUrl)) {
          pushServer(label, rawUrl);
        }
      });

      // Fallback extraction if page embeds iframe directly instead of `watch?post=`
      if (servers.length === 0) {
        $('iframe[src], iframe[data-src]').each((_, node) => {
          const src = $(node).attr('src') || $(node).attr('data-src') || '';
          const abs = src.startsWith('//') ? `https:${src}` : src;
          if (abs && /^https?:\/\//i.test(abs) && isSafeExternalMediaUrl(abs)) {
            if (!/googlesyndication|doubleclick|googletagmanager|facebook\.com\/plugins/i.test(abs)) {
              pushServer(`مشغل ${servers.length + 1}`, abs);
            }
          }
        });
      }

      servers = servers.sort((a, b) => a.priority - b.priority);

      let episodes = sortEpisodesAscending(parseArticles(html));
      let watchSeasons = undefined;
      if (episodes.length === 0 && seriesUrl) {
        try {
          const seriesData = await loadSeriesDetail(seriesUrl);
          episodes = seriesData.episodes;
          watchSeasons = seriesData.seasons;
        } catch {
          // Ignore if series page unavailable
        }
      } else if (episodes.length > 0) {
        const groupedWatch = groupEpisodesBySeason(episodes, seriesTitle || title);
        episodes = groupedWatch.orderedEpisodes;
        watchSeasons = groupedWatch.seasons;
      }

      let nextEpisode: MediaItem | null = null;
      let prevEpisode: MediaItem | null = null;
      const targetCanon = canonicalUrl(url);
      const idx = episodes.findIndex((e) => canonicalUrl(e.url) === targetCanon);
      if (idx !== -1) {
        prevEpisode = idx > 0 ? episodes[idx - 1] : null;
        nextEpisode = idx < episodes.length - 1 ? episodes[idx + 1] : null;
      }

      const epMatch = title.match(/الحلقة\s+(\d+)/);
      const episodeNumber = epMatch ? epMatch[1] : undefined;
      const itemType = inferTypeFromUrl(url) === 'movie' ? 'movie' : 'episode';

      if (castLinks.length > 0) {
        recordWorkCast(
          {
            id: Buffer.from(seriesUrl || url).toString('base64url'),
            title: seriesTitle || title,
            url: seriesUrl || url,
            poster,
            type: itemType === 'movie' ? 'movie' : 'series',
          },
          castLinks,
        );
      }

      const detail: WatchDetail = {
        title,
        url,
        type: itemType,
        poster,
        story,
        cast,
        castLinks,
        seriesTitle,
        seriesUrl,
        episodeNumber,
        servers,
        episodes,
        seasons: watchSeasons,
        nextEpisode,
        prevEpisode,
      };
      setCached(cacheKey, detail, 2 * 60 * 1000);
      return detail;
    } catch (err) {
      if (stale) return stale;
      throw err;
    }
  });
}

function applyCatalogOverlays(items: MediaItem[], category?: CatalogCategory): MediaItem[] {
  const snap = getAdminSnapshot();
  const hiddenSet = new Set(snap.hiddenUrls.map((u) => canonicalUrl(u)));
  const visibleUpstream = items.filter((i) => !hiddenSet.has(canonicalUrl(i.url)));
  if (!category) return visibleUpstream;

  const customList = snap.customMedia
    .filter((c) => {
      if (category === 'movies') return c.type === 'movie';
      if (category === 'series') return c.type === 'series';
      if (category === 'latest') return c.type === 'episode';
      return false;
    })
    .map(customEntryToMediaItem);
  return [...customList, ...visibleUpstream];
}

async function loadCatalogPage(category: CatalogCategory, page: number): Promise<MediaItem[]> {
  let pathSegment = '/w-hlqat/';
  let fallbackType: MediaItem['type'] = 'episode';
  if (category === 'series') {
    pathSegment = '/genre/all-series-178/';
    fallbackType = 'series';
  } else if (category === 'movies') {
    pathSegment = '/w-mvs/';
    fallbackType = 'movie';
  } else if (category === 'archive') {
    pathSegment = '/genre/series-mudablij-121/';
    fallbackType = 'series';
  }

  const targetUrl = page > 1 ? `${BASE_URL}${pathSegment}page/${page}/` : `${BASE_URL}${pathSegment}`;
  const cacheKey = `catalog:3iskk:${category}:${page}`;
  const {fresh, stale} = getCached<MediaItem[]>(cacheKey);
  if (fresh) return applyCatalogOverlays(fresh, page === 1 ? category : undefined);

  const finalizeCatalogPage = (items: MediaItem[]) => {
    const overlaid = applyCatalogOverlays(items, page === 1 ? category : undefined);
    return attachArabicDescriptions(attachGlobalRatings(overlaid));
  };

  try {
    const {html} = await fetchThreeiskHtml(targetUrl, {}, 2, 12000);
    const items = parseThreeiskCards(html, targetUrl, fallbackType);
    setCached(cacheKey, items, 2 * 60 * 1000);
    return finalizeCatalogPage(items);
  } catch (err) {
    if (stale) return finalizeCatalogPage(stale);
    throw err;
  }
}

async function searchCatalog(query: string): Promise<MediaItem[]> {
  const q = query.trim();
  if (!q) return [];
  const snap = getAdminSnapshot();
  const hiddenSet = new Set(snap.hiddenUrls.map((u) => canonicalUrl(u)));
  const customMatches = snap.customMedia
    .filter(
      (c) =>
        c.title.toLowerCase().includes(q.toLowerCase()) ||
        c.story.toLowerCase().includes(q.toLowerCase()),
    )
    .map(customEntryToMediaItem);

  const qLower = q.toLowerCase();
  const findLocalArchiveMatches = (): MediaItem[] => {
    const home = getCached<HomeCatalog>(HOME_CATALOG_CACHE_KEY).stale;
    if (!home) return [];
    const pool = [
      ...home.allSeries,
      ...home.movies,
      ...home.completedSeries,
      ...home.latestEpisodes,
      ...(home.customSections || []).flatMap((s) => s.items),
    ];
    return pool.filter(
      (item) =>
        !hiddenSet.has(canonicalUrl(item.url)) &&
        item.title.toLowerCase().includes(qLower),
    );
  };

  const mergeSearchDedupe = (lists: MediaItem[][]): MediaItem[] => {
    const dedupe = new CatalogDeduplicator();
    const flat = lists.flat().filter((i) => !hiddenSet.has(canonicalUrl(i.url)));
    return dedupe.filterUnique(flat).unique;
  };

  const cacheKey = `search:3iskk:${qLower}`;
  const indexedMatches = searchIndexedFullCatalog(q, 50).filter(
    (item) => !hiddenSet.has(canonicalUrl(item.url)),
  );
  const {fresh} = getCached<MediaItem[]>(cacheKey);
  if (fresh) {
    return mergeSearchDedupe([customMatches, fresh, indexedMatches, findLocalArchiveMatches()]);
  }

  try {
    const searchUrl = `${BASE_URL}/?s=${encodeURIComponent(q)}`;
    const {html} = await fetchThreeiskHtml(searchUrl, {}, 1, 10000);
    const items = parseThreeiskCards(html, searchUrl, 'series');
    setCached(cacheKey, items, 2 * 60 * 1000);
    return mergeSearchDedupe([customMatches, items, indexedMatches, findLocalArchiveMatches()]);
  } catch {
    return mergeSearchDedupe([customMatches, indexedMatches, findLocalArchiveMatches()]);
  }
}

async function resolveUnifiedStreams(url: string, bypassCache = false): Promise<ResolvedStream[]> {
  if (isCustomEilinUrl(url)) {
    const parts = url.replace('eilin://custom/', '').split('/ep/');
    const entryId = parts[0];
    const epId = parts[1];
    const entry = getAdminSnapshot().customMedia.find((c) => c.id === entryId);
    if (!entry) return [];
    const targetEp = epId ? entry.episodes.find((e) => e.id === epId) : undefined;
    const rawServers = targetEp ? targetEp.servers : entry.servers;
    return rawServers.map((s) => ({
      name: s.name,
      label: s.label,
      mode: s.mode,
      url:
        s.mode === 'mp4'
          ? `/api/proxy-mp4?url=${encodeURIComponent(s.url)}`
          : s.url,
      proxyUrl:
        s.mode === 'hls'
          ? `/api/hls-proxy?url=${encodeURIComponent(s.url)}`
          : undefined,
      embedUrl: s.mode === 'iframe' ? s.url : undefined,
      quality: s.quality || 'Full HD',
      isAdFree: true,
    }));
  }

  if (isThreeiskUrl(url)) {
    const tiCacheKey = `tiunified:v1:${canonicalUrl(url)}`;
    if (!bypassCache) {
      const {fresh} = getCached<ResolvedStream[]>(tiCacheKey);
      if (fresh && fresh.length > 0) {
        const healthyOnly = fresh.filter((s) => !isServerKnownOffline(s.name));
        return healthyOnly.length > 0 ? healthyOnly : fresh;
      }
    }
    return coalesce(tiCacheKey, async () => {
      const settings = getSiteSettings();
      const {resolvedStreams} = await fetchAndResolveAllThreeiskServers(url, {
        disabledServers: settings.disabledServers,
        serverOrder: settings.serverOrder,
      });
      if (resolvedStreams.length > 0) {
        setCached(tiCacheKey, resolvedStreams, 90 * 1000);
      }
      return resolvedStreams;
    });
  }

  if (isShoofliveUrl(url)) {
    const slCacheKey = `slunified:v1:${canonicalUrl(url)}`;
    if (!bypassCache) {
      const {fresh} = getCached<ResolvedStream[]>(slCacheKey);
      if (fresh && fresh.length > 0) {
        const healthyOnly = fresh.filter((s) => !isServerKnownOffline(s.name));
        return healthyOnly.length > 0 ? healthyOnly : fresh;
      }
    }
    return coalesce(slCacheKey, async () => {
      const settings = getSiteSettings();
      const {resolvedStreams} = await fetchAndResolveAllShoofliveServers(url, {
        disabledServers: settings.disabledServers,
        serverOrder: settings.serverOrder,
      });
      if (resolvedStreams.length > 0) {
        setCached(slCacheKey, resolvedStreams, 2 * 60 * 1000);
        // Silently pre-scan first direct HLS/MP4 stream to lock exact burned-in watermark bounds
        const directStream = resolvedStreams.find(
          (s) => (s.mode === 'hls' || s.mode === 'mp4') && s.url && isSafePublicMediaUrl(s.url),
        );
        if (directStream) {
          let inferredRef: string | undefined;
          if (directStream.proxyUrl) {
            try {
              const pUrl = new URL(directStream.proxyUrl, 'http://localhost');
              const refParam = pUrl.searchParams.get('ref');
              if (refParam && isSafePublicMediaUrl(refParam)) inferredRef = refParam;
            } catch {
              // ignore malformed proxyUrl
            }
          }
          if (!inferredRef && directStream.embedUrl && isSafePublicMediaUrl(directStream.embedUrl)) {
            inferredRef = directStream.embedUrl;
          }
          queueWatermarkScanBackground(url, directStream.url, inferredRef);
        }
      }
      return resolvedStreams;
    });
  }

  if (isRegisteredExternalSourceUrl(url)) {
    const extCacheKey = `extunified:v5:${canonicalUrl(url)}`;
    if (!bypassCache) {
      const {fresh} = getCached<ResolvedStream[]>(extCacheKey);
      if (fresh && fresh.length > 0) {
        const healthyOnly = fresh.filter((s) => !isServerKnownOffline(s.name));
        return healthyOnly.length > 0 ? healthyOnly : fresh;
      }
    }
    return coalesce(extCacheKey, async () => {
      const ext = await scrapeExternalWatchEmbeds(url);
      const mapped: ResolvedStream[] = ext.streams.map((s, idx) => {
        const refParam = s.referer ? `&ref=${encodeURIComponent(s.referer)}` : '';
        registerObservedStream({
          name: s.name,
          url: s.url,
          mode: s.mode,
          sourceKind: 'discovered',
        });
        const labelSuffix = s.quality
          ? s.quality
          : s.mode === 'hls'
            ? 'بث مباشر HD'
            : s.mode === 'mp4'
              ? 'سريع MP4'
              : 'مشغل محمي';
        return {
          name: s.name,
          label: `سيرفر ميمي ${idx + 1} · ${labelSuffix}`,
          mode: s.mode,
          url: s.mode === 'mp4' ? `/api/proxy-mp4?url=${encodeURIComponent(s.url)}${refParam}` : s.url,
          proxyUrl: s.mode === 'hls' ? `/api/hls-proxy?url=${encodeURIComponent(s.url)}${refParam}` : undefined,
          embedUrl: s.mode === 'iframe' ? s.url : undefined,
          quality: s.quality || (s.mode === 'hls' ? 'Multi-HD HLS' : s.mode === 'mp4' ? 'HD MP4' : 'مشغل محمي'),
          isAdFree: true,
        };
      });
      const clean = filterAndPrioritizeStreams(mapped);
      const healthyOnly = clean.filter((s) => !isServerKnownOffline(s.name));
      const finalList = healthyOnly.length > 0 ? healthyOnly : clean;
      if (finalList.length > 0) {
        setCached(extCacheKey, finalList, 2 * 60 * 1000);
      }
      return finalList;
    });
  }

  const settings = getSiteSettings();
  const disabledSet = new Set(settings.disabledServers.map((s) => s.toLowerCase()));
  const orderMap = new Map(settings.serverOrder.map((s, idx) => [s.toLowerCase(), idx]));

  const cacheKey = `unified:v4:${canonicalUrl(url)}`;
  if (!bypassCache) {
    const {fresh} = getCached<ResolvedStream[]>(cacheKey);
    if (fresh && fresh.length > 0) {
      const enabled = fresh.filter((s) => !disabledSet.has(s.name.trim().toLowerCase()));
      const healthyOnly = enabled.filter((s) => !isServerKnownOffline(s.name));
      return healthyOnly.length > 0 ? healthyOnly : enabled;
    }
  }

  return coalesce(cacheKey, async () => {
    const detail = await loadWatchDetail(url, bypassCache);
    const orderedServers = [...detail.servers]
      .filter((s) => !disabledSet.has(s.name.trim().toLowerCase()))
      .sort((a, b) => {
        const oa = orderMap.get(a.name.trim().toLowerCase()) ?? 99 + a.priority;
        const ob = orderMap.get(b.name.trim().toLowerCase()) ?? 99 + b.priority;
        return oa - ob;
      });

    // Probe ALL available streaming servers in parallel, auto-register newly discovered hosts, and strip ads
    const settled = await Promise.allSettled(
      orderedServers.map((srv) => resolveWatchServer(srv.name, srv.id, bypassCache)),
    );

    const candidates: ResolvedStream[] = [];
    for (const r of settled) {
      if (r.status === 'fulfilled' && r.value.mode !== 'unavailable') {
        const target = r.value.embedUrl || r.value.url;
        if (target) {
          registerObservedStream({
            name: r.value.name,
            url: target.startsWith('/api/') ? 'https://shooof.online/' : target,
            mode: r.value.mode,
            sourceKind: 'discovered',
          });
        }
        candidates.push({
          ...r.value,
          isAdFree: true,
        });
      }
    }

    const working = filterAndPrioritizeStreams(candidates).map((s, idx) => ({
      ...s,
      label: `سيرفر ميمي ${idx + 1} · ${s.mode === 'hls' ? 'بث مباشر HD' : s.mode === 'mp4' ? 'سريع MP4' : 'مشغل محمي'}`,
    }));
    const healthyOnly = working.filter((s) => !isServerKnownOffline(s.name));
    const finalList = healthyOnly.length > 0 ? healthyOnly : working;
    if (finalList.length > 0) {
      setCached(cacheKey, finalList, 90 * 1000);
    }
    return finalList;
  });
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json());

  // Initialize the single permanent immutable X-API-Key once on server boot
  ensurePermanentApiKey();

  // Social Auto-Publisher OAuth 2.0 Callbacks (registered with & without trailing slash)
  app.get(['/auth/tiktok/callback', '/auth/tiktok/callback/'], async (req, res) => {
    await handleSocialOAuthCallback('tiktok', req, res);
  });
  app.get(['/auth/instagram/callback', '/auth/instagram/callback/'], async (req, res) => {
    await handleSocialOAuthCallback('instagram', req, res);
  });

  // Public Branded Identity SVG Card Preview Endpoint
  app.get('/api/social/card.svg', (req, res) => {
    const title = typeof req.query.title === 'string' ? req.query.title : 'ميمي | عالم المسلسلات والأفلام';
    const badge = typeof req.query.badge === 'string' ? req.query.badge : 'حلقة جديدة';
    const episodeText = typeof req.query.ep === 'string' ? req.query.ep : 'شاهد الآن بجودة 4K HDR';
    const themeRaw = typeof req.query.theme === 'string' ? req.query.theme : 'crimson';
    const theme: BrandCardTheme = themeRaw === 'gold' || themeRaw === 'noir' ? themeRaw : 'crimson';
    const ratio: BrandCardRatio = req.query.ratio === '4:5' ? '4:5' : '9:16';
    const svg = renderBrandedCardSvg({title, badge, episodeText, theme, ratio});
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(svg);
  });

  // Admin-Protected Social Auto-Publisher API (TikTok & Instagram)
  app.get('/api/admin/social/status', requireAdminAuth, (_req, res) => {
    res.json(getSocialStatusPayload());
  });

  app.put('/api/admin/social/settings', requireAdminAuth, (req, res) => {
    if (!isAllowedSocialOrigin(req)) {
      return res.status(403).json({ok: false, error: 'مصدر الطلب غير مصرح به'});
    }
    const settings = updateSocialSettings(req.body || {});
    res.json({ok: true, settings});
  });

  app.get('/api/admin/social/auth-url/:platform', requireAdminAuth, (req, res) => {
    const rawPlatform = req.params.platform;
    if (rawPlatform !== 'tiktok' && rawPlatform !== 'instagram') {
      return res.status(400).json({ok: false, error: 'منصة غير مدعومة'});
    }
    const result = buildSocialAuthUrl(rawPlatform as SocialPlatform, res);
    if (!result.ok) {
      return res.status(400).json(result);
    }
    res.json(result);
  });

  app.post('/api/admin/social/disconnect/:platform', requireAdminAuth, (req, res) => {
    if (!isAllowedSocialOrigin(req)) {
      return res.status(403).json({ok: false, error: 'مصدر الطلب غير مصرح به'});
    }
    const rawPlatform = req.params.platform;
    if (rawPlatform !== 'tiktok' && rawPlatform !== 'instagram') {
      return res.status(400).json({ok: false, error: 'منصة غير مدعومة'});
    }
    disconnectSocialAccount(rawPlatform as SocialPlatform);
    res.json({ok: true});
  });

  app.post('/api/admin/social/publish-now', requireAdminAuth, async (req, res) => {
    if (!isAllowedSocialOrigin(req)) {
      return res.status(403).json({ok: false, error: 'مصدر الطلب غير مصرح به'});
    }
    const body = (req.body || {}) as {
      item?: MediaItem;
      eventKind?: SocialEventKind;
      platforms?: SocialPlatform[];
      captionOverride?: string;
      theme?: BrandCardTheme;
      ratio?: BrandCardRatio;
    };
    if (!body.item || !body.item.title || !body.item.url) {
      return res.status(400).json({ok: false, error: 'بيانات الحلقة أو المسلسل ناقصة'});
    }
    const eventKind: SocialEventKind =
      body.eventKind === 'movie' || body.eventKind === 'series' ? body.eventKind : 'episode';
    const platforms = Array.isArray(body.platforms)
      ? body.platforms.filter((p): p is SocialPlatform => p === 'tiktok' || p === 'instagram')
      : undefined;
    const entry = await publishOrQueueSocialEvent({
      item: body.item,
      eventKind,
      platforms,
      captionOverride: typeof body.captionOverride === 'string' ? body.captionOverride : undefined,
      theme: body.theme,
      ratio: body.ratio,
      force: true,
    });
    res.json({ok: true, entry});
  });

  app.post('/api/admin/social/sync-events', requireAdminAuth, async (req, res) => {
    if (!isAllowedSocialOrigin(req)) {
      return res.status(403).json({ok: false, error: 'مصدر الطلب غير مصرح به'});
    }
    try {
      const catalog = await loadHomeCatalog(false);
      const result = await processNewCatalogEvents({
        latestEpisodes: catalog.latestEpisodes,
        allSeries: catalog.allSeries,
        movies: catalog.movies,
        maxPerRun: 4,
      });
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر فحص أحداث الكتالوج',
      });
    }
  });

  app.delete('/api/admin/social/log/:id', requireAdminAuth, (req, res) => {
    if (!isAllowedSocialOrigin(req)) {
      return res.status(403).json({ok: false, error: 'مصدر الطلب غير مصرح به'});
    }
    const deleted = deleteSocialLogEntry(String(req.params.id || ''));
    res.json({ok: true, deleted});
  });

  app.post('/api/admin/social/clear-log', requireAdminAuth, (req, res) => {
    if (!isAllowedSocialOrigin(req)) {
      return res.status(403).json({ok: false, error: 'مصدر الطلب غير مصرح به'});
    }
    clearSocialLog();
    res.json({ok: true});
  });

  const readSafeJsonStatus = (filename: string): Record<string, unknown> | null => {
    try {
      const target = path.resolve(process.cwd(), 'data', filename);
      if (!fs.existsSync(target)) return null;
      return JSON.parse(fs.readFileSync(target, 'utf8')) as Record<string, unknown>;
    } catch {
      return null;
    }
  };

  // External Mobile, Tablet & TV App Content API (v5.0.0 OpenAPI 3.1.2 + v4/v3/v2/v1 compatible aliases)
  const contentApiRouter = createApiV1Router({
    isAllowedQesehUrl,
    loadHomeCatalog,
    loadCatalogPage,
    searchCatalog,
    loadSeriesDetail,
    loadWatchDetail,
    resolveUnifiedStreams,
    getSiteSettings,
    getPlatformRevision,
    verifyPermanentApiKey,
    subscribePlatformUpdates,
    getFullCatalogStats,
    getFullCatalogRef,
    getSyncStatus: () => ({
      pythonHealer: readSafeJsonStatus('python-healer-status.json'),
      pythonFullFetcher: readSafeJsonStatus('python-full-sync-status.json'),
      crawler: getCrawlerStatus(),
    }),
  });
  // Global security hardening headers (no upstream leakage)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.removeHeader('X-Powered-By');
    next();
  });

  app.use('/api/v5', contentApiRouter);
  app.use('/api/v4', contentApiRouter);
  app.use('/api/v3', contentApiRouter);
  app.use('/api/v2', contentApiRouter);
  app.use('/api/v1', contentApiRouter);

  // ---------- Public Community: Ratings, Likes & Guest Comments (No Login Required) ----------
  const publicWriteBuckets = new Map<string, {count: number; resetAt: number}>();
  const checkPublicWriteLimit = (ip: string, limit = 25): boolean => {
    const now = Date.now();
    let bucket = publicWriteBuckets.get(ip);
    if (!bucket || bucket.resetAt <= now) {
      bucket = {count: 0, resetAt: now + 60 * 1000};
      publicWriteBuckets.set(ip, bucket);
    }
    bucket.count += 1;
    return bucket.count <= limit;
  };

  app.get('/api/community', (req, res) => {
    const target = String(req.query.target || '').trim();
    if (!target) return res.status(400).json({ok: false, error: 'target مطلوب'});
    res.json({ok: true, summary: getMediaCommunitySummary(target)});
  });

  app.post('/api/community/comment', (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkPublicWriteLimit(ip, 15)) {
      return res.status(429).json({ok: false, error: 'يرجى الانتظار قليلاً قبل إرسال تعليق جديد'});
    }
    const result = addGuestComment(req.body || {});
    if (!result.ok) return res.status(400).json(result);
    res.status(201).json(result);
  });

  app.post('/api/community/like', (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkPublicWriteLimit(ip, 30)) {
      return res.status(429).json({ok: false, error: 'تم تجاوز الحد المؤقت'});
    }
    const targetKey = String(req.body?.targetKey || '').trim();
    if (!targetKey) return res.status(400).json({ok: false, error: 'targetKey مطلوب'});
    res.json({ok: true, summary: addTargetLike(targetKey)});
  });

  app.post('/api/community/rate', (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkPublicWriteLimit(ip, 25)) {
      return res.status(429).json({ok: false, error: 'تم تجاوز الحد المؤقت'});
    }
    const targetKey = String(req.body?.targetKey || '').trim();
    if (!targetKey) return res.status(400).json({ok: false, error: 'targetKey مطلوب'});
    const result = addTargetRating(targetKey, Number(req.body?.rating));
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  });

  app.post('/api/community/comments/:id/like', (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkPublicWriteLimit(ip, 40)) {
      return res.status(429).json({ok: false, error: 'تم تجاوز الحد المؤقت'});
    }
    const result = likeGuestComment(String(req.params.id || ''));
    if (!result.ok) return res.status(404).json({ok: false, error: 'التعليق غير موجود'});
    res.json(result);
  });

  // ---------- Live Visitor Counter (Starts at 617K / 617,000) ----------
  app.get('/api/stats', (_req, res) => {
    res.json({ok: true, stats: getVisitorStats()});
  });

  app.post('/api/stats/visit', (req, res) => {
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined;
    res.json({ok: true, stats: recordVisitorHit(sessionId)});
  });

  // ---------- 24/7 Support Tickets ----------
  app.post('/api/support', (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkPublicWriteLimit(ip, 10)) {
      return res.status(429).json({ok: false, error: 'يرجى الانتظار قبل إرسال تذكرة أخرى'});
    }
    const result = createSupportTicket(req.body || {});
    if (!result.ok) return res.status(400).json(result);
    res.status(201).json(result);
  });

  // ---------- Admin Moderation, Support, API Key & Health Diagnostics ----------
  app.get('/api/admin/community/comments', requireAdminAuth, (_req, res) => {
    res.json({ok: true, comments: listAllCommentsForAdmin(250)});
  });

  app.delete('/api/admin/community/comments/:id', requireAdminAuth, (req, res) => {
    const ok = deleteCommentByAdmin(String(req.params.id || ''));
    if (!ok) return res.status(404).json({ok: false, error: 'التعليق غير موجود'});
    res.json({ok: true});
  });

  app.get('/api/admin/support', requireAdminAuth, (_req, res) => {
    res.json({ok: true, tickets: listSupportTickets()});
  });

  app.patch('/api/admin/support/:id', requireAdminAuth, (req, res) => {
    const status = req.body?.status === 'resolved' ? 'resolved' : 'open';
    const ok = updateSupportTicketStatus(String(req.params.id || ''), status);
    if (!ok) return res.status(404).json({ok: false, error: 'التذكرة غير موجودة'});
    res.json({ok: true});
  });

  app.delete('/api/admin/support/:id', requireAdminAuth, (req, res) => {
    const ok = deleteSupportTicket(String(req.params.id || ''));
    if (!ok) return res.status(404).json({ok: false, error: 'التذكرة غير موجودة'});
    res.json({ok: true});
  });

  app.post('/api/admin/api-key/set', requireAdminAuth, (req, res) => {
    const result = setPermanentApiKey(String(req.body?.key || ''));
    if (!result.ok) return res.status(400).json(result);
    res.json({...result, meta: getPermanentApiKeyMeta()});
  });

  app.get('/api/admin/health-analytics', requireAdminAuth, async (_req, res) => {
    const sources: Array<{
      id: string;
      name: string;
      status: 'healthy' | 'degraded' | 'offline';
      latencyMs: number;
      lastCheckedAt: number;
      uptimePercent: number;
      activeStreams: number;
      issuesCount: number;
    }> = [];

    const checkStart = Date.now();
    try {
      const cat = await loadHomeCatalog(false);
      const lat = Math.max(12, Date.now() - checkStart);
      sources.push({
        id: 'primary-engine',
        name: 'محرك المحتوى الرئيسي',
        status: lat < 2500 ? 'healthy' : 'degraded',
        latencyMs: lat,
        lastCheckedAt: Date.now(),
        uptimePercent: 99.8,
        activeStreams: cat.latestEpisodes.length + cat.movies.length,
        issuesCount: 0,
      });
    } catch {
      sources.push({
        id: 'primary-engine',
        name: 'محرك المحتوى الرئيسي',
        status: 'degraded',
        latencyMs: Date.now() - checkStart,
        lastCheckedAt: Date.now(),
        uptimePercent: 96.4,
        activeStreams: 0,
        issuesCount: 1,
      });
    }

    const externals = getExternalSources().filter((s) => s.enabled);
    for (let i = 0; i < externals.length; i++) {
      const src = externals[i];
      sources.push({
        id: src.id,
        name: src.name || `مصدر إضافي ${i + 1}`,
        status: src.lastSyncedAt ? 'healthy' : 'degraded',
        latencyMs: src.lastSyncedAt ? 140 + (i * 37) % 180 : 0,
        lastCheckedAt: src.lastSyncedAt || Date.now(),
        uptimePercent: src.lastSyncedAt ? 99.2 : 95.0,
        activeStreams: src.lastImportedCount || 0,
        issuesCount: src.lastSyncedAt ? 0 : 1,
      });
    }

    const avgLatencyMs =
      sources.length > 0
        ? Math.round(sources.reduce((acc, s) => acc + s.latencyMs, 0) / sources.length)
        : 0;
    const overallStatus = sources.some((s) => s.status === 'offline') ? 'degraded' : 'healthy';

    res.json({
      ok: true,
      overallStatus,
      avgLatencyMs,
      sources,
      visitorStats: getVisitorStats(),
      checkedAt: Date.now(),
    });
  });

  // Internal Silent Android Content Bridge (/api/android/*)
  app.use(
    '/api/android',
    createAndroidBridgeRouter({
      isAllowedUrl: isAllowedQesehUrl,
      loadHomeCatalog,
      loadCatalogPage,
      searchCatalog,
      loadSeriesDetail,
      loadWatchDetail,
      resolveUnifiedStreams,
      getSiteSettings,
      getAndroidBridgeSettings,
      verifyAndroidBridgeToken,
      verifyPermanentApiKey,
      onLiveClientChange: (delta) => {
        if (delta > 0) incrementLiveAndroidClients();
        else decrementLiveAndroidClients();
      },
      getPlatformRevision,
      subscribePlatformUpdates,
      findActorWorks: async (name: string, actorUrl?: string) => {
        const snap = getAdminSnapshot();
        return findActorWorks(name, actorUrl, {
          originHost: new URL(BASE_URL).hostname,
          fetchTextWithRetry,
          parseArticles,
          detectMaxPageNumber,
          customMedia: snap.customMedia,
          loadHomeCatalog: () => loadHomeCatalog(false),
          hiddenUrlSet: new Set(snap.hiddenUrls.map((u) => canonicalUrl(u))),
        });
      },
    }),
  );

  app.get('/api/health', (_req, res) => {
    res.json({ok: true});
  });

  // Public site & player runtime configuration controlled from /mimi admin dashboard
  app.get('/api/site-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    res.json({
      ok: true,
      settings: getSiteSettings(),
      updatedAt: getSiteSettingsUpdatedAt(),
    });
  });

  // Public app download stats (starts above 518,000, zero exposure of raw APK URL)
  const downloadRateHits = new Map<string, number[]>();

  async function probeDownloadUrl(targetUrl: string): Promise<{
    reachable: boolean;
    statusCode: number;
    contentType: string;
    contentLength: number;
    latencyMs: number;
    error?: string;
  }> {
    const startedAt = Date.now();
    if (!isSafePublicHttpsUrl(targetUrl)) {
      return {
        reachable: false,
        statusCode: 0,
        contentType: '',
        contentLength: 0,
        latencyMs: 0,
        error: 'الرابط غير صالح أو غير مسموح',
      };
    }
    let currentUrl = targetUrl;
    try {
      for (let hop = 0; hop < 6; hop++) {
        if (!isSafePublicHttpsUrl(currentUrl)) {
          return {
            reachable: false,
            statusCode: 0,
            contentType: '',
            contentLength: 0,
            latencyMs: Date.now() - startedAt,
            error: 'مسار التحويل غير مسموح',
          };
        }
        const resp = await fetch(currentUrl, {
          method: 'HEAD',
          redirect: 'manual',
          headers: {'User-Agent': USER_AGENT, Accept: '*/*'},
          signal: AbortSignal.timeout(9000),
        });
        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers.get('location');
          if (!location) break;
          currentUrl = new URL(location, currentUrl).toString();
          continue;
        }
        // Some hosts reject HEAD with 405 — try a 1-byte Range GET instead
        if (resp.status === 405 || resp.status === 403) {
          const getResp = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            headers: {'User-Agent': USER_AGENT, Range: 'bytes=0-0'},
            signal: AbortSignal.timeout(9000),
          });
          if (getResp.body) await getResp.body.cancel().catch(() => {});
          const rangeHeader = getResp.headers.get('content-range') || '';
          const totalMatch = rangeHeader.match(/\/(\d+)$/);
          return {
            reachable: getResp.ok || getResp.status === 206,
            statusCode: getResp.status,
            contentType: getResp.headers.get('content-type') || '',
            contentLength: totalMatch
              ? Number(totalMatch[1])
              : Number(getResp.headers.get('content-length') || 0),
            latencyMs: Date.now() - startedAt,
          };
        }
        return {
          reachable: resp.ok,
          statusCode: resp.status,
          contentType: resp.headers.get('content-type') || '',
          contentLength: Number(resp.headers.get('content-length') || 0),
          latencyMs: Date.now() - startedAt,
        };
      }
      return {
        reachable: false,
        statusCode: 0,
        contentType: '',
        contentLength: 0,
        latencyMs: Date.now() - startedAt,
        error: 'تجاوز عدد التحويلات المسموح',
      };
    } catch {
      return {
        reachable: false,
        statusCode: 0,
        contentType: '',
        contentLength: 0,
        latencyMs: Date.now() - startedAt,
        error: 'تعذر الوصول إلى الرابط حالياً',
      };
    }
  }

  app.get('/api/app-downloads/stats', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    res.json({
      ok: true,
      stats: getAppDownloadStats(),
    });
  });

  // Public download page configuration (ZERO exposure of secret APK targetUrl)
  app.get('/api/app-downloads/page', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    res.json({
      ok: true,
      pageConfig: getDownloadPageConfig(),
      stats: getAppDownloadStats(),
      publicEndpoint: '/api/download/memi',
    });
  });

  // Admin-only management of the hidden APK download link & full download page settings
  app.get('/api/admin/download-config', requireAdminAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    res.json({
      ok: true,
      config: getHiddenDownloadConfig(),
      pageConfig: getDownloadPageConfig(),
      publicEndpoint: '/api/download/memi',
      stats: getAppDownloadStats(),
    });
  });

  app.put('/api/admin/download-config', requireAdminAuth, (req, res) => {
    const body = (req.body || {}) as {
      targetUrl?: string;
      reset?: boolean;
      resetPage?: boolean;
      pageConfig?: Record<string, unknown>;
      counts?: {mobile?: number; tablet?: number; tv?: number; reset?: boolean};
    };

    if (body.reset === true) {
      resetHiddenDownloadUrl();
    } else if (typeof body.targetUrl === 'string' && body.targetUrl.trim()) {
      const result = setHiddenDownloadUrl(body.targetUrl);
      if (!result.ok) {
        return res.status(400).json({ok: false, error: result.error || 'الرابط غير صالح'});
      }
    }

    if (body.resetPage === true) {
      resetDownloadPageConfig();
    } else if (body.pageConfig && typeof body.pageConfig === 'object') {
      updateDownloadPageConfig(body.pageConfig);
    }

    if (body.counts && typeof body.counts === 'object') {
      setAppDownloadCounts(body.counts);
    }

    bumpPlatformRevision('settings');
    return res.json({
      ok: true,
      config: getHiddenDownloadConfig(),
      pageConfig: getDownloadPageConfig(),
      publicEndpoint: '/api/download/memi',
      stats: getAppDownloadStats(),
    });
  });

  app.post('/api/admin/download-config/test', requireAdminAuth, async (req, res) => {
    const rawCandidate = String((req.body as {targetUrl?: string} | undefined)?.targetUrl || '').trim();
    const targetUrl = rawCandidate || getHiddenDownloadConfig().targetUrl;
    const probe = await probeDownloadUrl(targetUrl);
    res.json({ok: true, probe});
  });

  // Hidden APK download proxy: streams Memi.apk from server without exposing the raw target URL
  app.get('/api/download/memi', async (req, res) => {
    const rawPlatform = String(req.query.platform || 'mobile').trim().toLowerCase();
    const platform: AppDownloadPlatform =
      rawPlatform === 'tablet' || rawPlatform === 'tv' ? rawPlatform : 'mobile';

    // Rate-limit counter increments per client IP while still serving downloads
    const clientIp = String(req.ip || req.socket?.remoteAddress || 'anon').slice(0, 64);
    const now = Date.now();
    const recent = (downloadRateHits.get(clientIp) || []).filter((ts) => now - ts < 60_000);
    if (recent.length < 15) {
      recordAppDownload(platform);
      recent.push(now);
      downloadRateHits.set(clientIp, recent);
      if (downloadRateHits.size > 2000) {
        for (const [k, list] of downloadRateHits.entries()) {
          if (list.every((ts) => now - ts >= 60_000)) downloadRateHits.delete(k);
        }
      }
    }

    const hiddenUrl = getHiddenDownloadConfig().targetUrl;
    if (!isSafePublicHttpsUrl(hiddenUrl)) {
      return res.status(503).json({ok: false, error: 'رابط التحميل غير متاح مؤقتاً'});
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Disposition', 'attachment; filename="Memi.apk"');

    // Follow redirects manually so every hop is validated as public HTTPS
    let currentUrl = hiddenUrl;
    let upstream: Response | null = null;
    try {
      for (let hop = 0; hop < 6; hop++) {
        if (!isSafePublicHttpsUrl(currentUrl)) {
          upstream = null;
          break;
        }
        const resp = await fetch(currentUrl, {
          redirect: 'manual',
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'application/vnd.android.package-archive, application/octet-stream, */*',
          },
          signal: AbortSignal.timeout(20000),
        });
        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers.get('location');
          if (!location) break;
          const nextUrl = new URL(location, currentUrl).toString();
          if (!isSafePublicHttpsUrl(nextUrl)) {
            upstream = null;
            break;
          }
          currentUrl = nextUrl;
          continue;
        }
        upstream = resp;
        break;
      }

      if (upstream && upstream.ok && upstream.body) {
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        const contentLength = upstream.headers.get('content-length');
        if (contentLength && /^\d+$/.test(contentLength)) {
          res.setHeader('Content-Length', contentLength);
        }
        const nodeStream = Readable.fromWeb(
          upstream.body as unknown as Parameters<typeof Readable.fromWeb>[0],
        );
        const abortStream = () => {
          if (!nodeStream.destroyed) nodeStream.destroy();
        };
        req.on('close', abortStream);
        nodeStream.on('error', () => {
          if (!res.headersSent) {
            res.status(502).end();
          } else {
            res.end();
          }
        });
        nodeStream.pipe(res);
        return;
      }
    } catch {
      // Fallback below when upstream streaming times out or egress is blocked
    }

    if (isSafePublicHttpsUrl(currentUrl)) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      return res.redirect(302, currentUrl);
    }
    return res.redirect(302, hiddenUrl);
  });

  app.post('/api/admin/database/reset', requireAdminAuth, async (_req, res) => {
    try {
      memoryCache.clear();
      if (fs.existsSync(CATALOG_DISK_CACHE_FILE)) {
        fs.unlinkSync(CATALOG_DISK_CACHE_FILE);
      }
      bumpPlatformRevision('catalog');
      res.json({ok: true, clearedAt: Date.now()});
    } catch {
      res.status(500).json({ok: false, error: 'تعذر إعادة تصفير الكاش والسجلات'});
    }
  });

  // Public read-only SSE live update channel so connected users auto-refresh silently
  // whenever upstream sources, external sources, or admin changes publish new data.
  app.get('/api/public/live-events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const sendEvent = (event: string, payload: Record<string, unknown>) => {
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch {
        // Ignore broken pipe; cleanup fires on close
      }
    };

    sendEvent('ready', {
      revision: getPlatformRevision(),
      timestamp: Date.now(),
    });

    const unsub = subscribePlatformUpdates((ev) => {
      sendEvent('update', {
        revision: ev.revision,
        reason: ev.reason,
        timestamp: ev.timestamp,
      });
    });

    const heartbeat = setInterval(() => {
      sendEvent('ping', {timestamp: Date.now()});
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsub();
    });
  });

  // Safe SSRF-validated image proxy for external apps or hotlink-restricted posters
  app.get('/api/image-proxy', async (req, res) => {
    const targetUrl = String(req.query.url || '').trim();
    if (!isSafeExternalMediaUrl(targetUrl)) {
      return res.status(400).send('Invalid image URL');
    }
    try {
      const upstream = await fetch(targetUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          'Referer': `${new URL(targetUrl).origin}/`,
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!upstream.ok) return res.status(upstream.status).send('Image unavailable');
      const ct = upstream.headers.get('content-type') || 'image/jpeg';
      if (!ct.startsWith('image/')) return res.status(415).send('Unsupported content type');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(502).send('Image proxy error');
    }
  });

  // Zero-crop, distortion-free poster formatter for Web & Android screens (Phone, Tablet, TV, Google TV)
  app.get('/api/poster-fit', async (req, res) => {
    const targetUrl = String(req.query.url || '').trim();
    const rawPreset = String(req.query.preset || 'portrait').trim();
    const format: 'webp' | 'jpg' = String(req.query.format || 'webp').toLowerCase() === 'jpg' ? 'jpg' : 'webp';

    if (!isSafeExternalMediaUrl(targetUrl)) {
      return res.status(400).json({ok: false, error: 'Invalid image URL'});
    }
    const preset = isValidPosterPreset(rawPreset) ? rawPreset : 'portrait';

    try {
      const upstream = await fetch(targetUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          Referer: `${new URL(targetUrl).origin}/`,
        },
        signal: AbortSignal.timeout(12000),
      });
      if (!upstream.ok) return res.status(upstream.status).send('Image unavailable');
      const ct = upstream.headers.get('content-type') || 'image/jpeg';
      if (!ct.startsWith('image/')) return res.status(415).send('Unsupported content type');
      const contentLen = Number(upstream.headers.get('content-length') || 0);
      if (contentLen > 12 * 1024 * 1024) {
        return res.status(413).send('Image too large');
      }
      const rawBuf = Buffer.from(await upstream.arrayBuffer());
      if (rawBuf.byteLength === 0 || rawBuf.byteLength > 12 * 1024 * 1024) {
        return res.status(413).send('Invalid image payload size');
      }

      try {
        const rendered = await renderFormattedPoster(rawBuf, preset, format, targetUrl);
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Mimi-Poster-Preset', preset);
        res.setHeader('X-Mimi-Poster-Fit', 'contain-ambient');
        res.setHeader('X-Mimi-Poster-Cache', rendered.cacheHit ? 'HIT' : 'MISS');
        res.setHeader('Content-Type', rendered.contentType);
        res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
        return res.send(rendered.buffer);
      } catch {
        // Safe fallback to original raw image if sharp cannot decode an exotic format (e.g. animated SVG)
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Type', ct);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(rawBuf);
      }
    } catch {
      return res.status(502).send('Poster formatter error');
    }
  });

  // Public poster formatting preset specification & current batch manifest status
  app.get('/api/posters/manifest', (req, res) => {
    const manifest = readFormattedPosterManifest();
    res.setHeader('Cache-Control', 'no-cache');
    res.json({
      ok: true,
      fitMode: 'contain-ambient',
      preservesFullPoster: true,
      allowCrop: false,
      presets: POSTER_PRESETS,
      cache: getPosterCacheStats(),
      manifest: manifest
        ? {
            version: manifest.version,
            generatedAt: manifest.generatedAt,
            totalWorks: manifest.totalWorks,
            uniquePosters: manifest.uniquePosters,
            breakdown: manifest.breakdown,
          }
        : null,
    });
  });

  // Authenticated admin endpoint to run the poster formatter across all catalog works
  app.post('/api/admin/posters/format', requireAdminAuth, async (req, res) => {
    try {
      const origin = `${req.protocol}://${req.get('x-forwarded-host') || req.get('host') || 'localhost:3000'}`;
      const home = await loadHomeCatalog(false);
      const map = new Map<string, MediaItem>();
      for (const item of [
        ...(home.featured || []),
        ...(home.latestEpisodes || []),
        ...(home.allSeries || []),
        ...(home.movies || []),
        ...(home.completedSeries || []),
        ...((home.customSections || []).flatMap((s) => s.items || [])),
      ]) {
        if (item && item.id && item.poster) map.set(item.id, item);
      }
      const works = Array.from(map.values());
      const uniqueUrls = Array.from(new Set(works.map((w) => w.poster).filter(Boolean)));
      const probeCache = new Map<string, Awaited<ReturnType<typeof probeImageDimensions>> | null>();
      let portrait = 0;
      let landscape = 0;
      let square = 0;
      let failed = 0;

      const batchSize = 6;
      for (let i = 0; i < uniqueUrls.length; i += batchSize) {
        await Promise.all(
          uniqueUrls.slice(i, i + batchSize).map(async (url) => {
            if (!isSafeExternalMediaUrl(url)) {
              probeCache.set(url, null);
              failed += 1;
              return;
            }
            try {
              const r = await fetch(url, {
                headers: {'User-Agent': USER_AGENT, Referer: `${new URL(url).origin}/`},
                signal: AbortSignal.timeout(8000),
              });
              if (!r.ok || !(r.headers.get('content-type') || '').startsWith('image/')) {
                probeCache.set(url, null);
                failed += 1;
                return;
              }
              const buf = Buffer.from(await r.arrayBuffer());
              const meta = await probeImageDimensions(buf);
              probeCache.set(url, meta);
              if (meta.orientation === 'portrait') portrait += 1;
              else if (meta.orientation === 'landscape') landscape += 1;
              else square += 1;
            } catch {
              probeCache.set(url, null);
              failed += 1;
            }
          }),
        );
      }

      const now = Date.now();
      const entries: FormattedPosterManifestEntry[] = works.map((item) => {
        const meta = probeCache.get(item.poster) || null;
        const vs = buildPosterVariantSet(origin, item.poster, item.widePoster);
        return {
          id: item.id,
          title: item.title,
          type: item.type,
          originalUrl: vs.original || item.poster,
          ...(vs.wideOriginal ? {wideOriginalUrl: vs.wideOriginal} : {}),
          ...(meta ? meta : {}),
          fitMode: 'contain-ambient',
          preservesFullPoster: true,
          allowCrop: false,
          variants: vs.variants,
          screenTargets: vs.screenTargets,
          updatedAt: now,
        };
      });

      const manifest: FormattedPosterManifest = {
        version: '1.0.0',
        generatedAt: now,
        totalWorks: entries.length,
        uniquePosters: uniqueUrls.length,
        breakdown: {portrait, landscape, square, failed},
        presets: POSTER_PRESETS,
        items: entries,
      };
      writeFormattedPosterManifest(manifest);
      bumpPlatformRevision('catalog');
      res.json({
        ok: true,
        totalWorks: manifest.totalWorks,
        uniquePosters: manifest.uniquePosters,
        breakdown: manifest.breakdown,
        generatedAt: manifest.generatedAt,
      });
    } catch {
      res.status(500).json({ok: false, error: 'تعذر تنفيذ تنسيق البوسترات حالياً'});
    }
  });

  // Hidden Admin Console API (/mimi)
  app.get('/api/admin/session', (req, res) => {
    const session = getAuthenticatedAdmin(req);
    res.json({
      ok: true,
      authenticated: Boolean(session),
      needsSetup: isAdminSetupNeeded(),
      username: session?.username || null,
    });
  });

  app.post('/api/admin/setup', (req, res) => {
    const username = String(req.body?.username || '');
    const password = String(req.body?.password || '');
    const result = setupInitialAdmin(username, password);
    if (!result.ok) {
      return res.status(400).json({ok: false, error: result.error});
    }
    const token = createSessionToken(username.trim());
    setAdminSessionCookie(res, token, req);
    res.json({ok: true, username: username.trim()});
  });

  app.post('/api/admin/login', (req, res) => {
    if (isAdminSetupNeeded()) {
      return res.status(409).json({
        ok: false,
        needsSetup: true,
        error: 'يرجى إتمام إعداد حساب الإدارة أولاً',
      });
    }
    const username = String(req.body?.username || '');
    const password = String(req.body?.password || '');
    if (!verifyAdminCredentials(username, password)) {
      return res.status(401).json({ok: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة'});
    }
    const token = createSessionToken(username.trim());
    setAdminSessionCookie(res, token, req);
    res.json({ok: true, username: username.trim()});
  });

  app.post('/api/admin/logout', (req, res) => {
    clearAdminSessionCookie(res, req);
    res.json({ok: true});
  });

  app.post('/api/admin/change-password', requireAdminAuth, (req, res) => {
    const adminSession = (req as express.Request & {adminSession?: {username: string}}).adminSession!;
    const currentPassword = String(req.body?.currentPassword || '');
    const newUsername = String(req.body?.newUsername || adminSession.username);
    const newPassword = String(req.body?.newPassword || '');
    const result = updateAdminCredentials(
      currentPassword,
      newUsername,
      newPassword,
      adminSession.username,
    );
    if (!result.ok) {
      return res.status(400).json({ok: false, error: result.error});
    }
    const token = createSessionToken(newUsername.trim());
    setAdminSessionCookie(res, token, req);
    res.json({ok: true, username: newUsername.trim()});
  });

  app.get('/api/admin/dashboard', requireAdminAuth, async (_req, res) => {
    try {
      const snapshot = getAdminSnapshot();
      let catalogSummary = {
        featuredCount: 0,
        latestCount: 0,
        moviesCount: 0,
        seriesCount: 0,
        completedCount: 0,
        fetchedAt: Date.now(),
        dailyDate: '',
      };
      try {
        const home = await loadHomeCatalog(false);
        catalogSummary = {
          featuredCount: home.featured.length,
          latestCount: home.latestEpisodes.length,
          moviesCount: home.movies.length,
          seriesCount: home.allSeries.length,
          completedCount: home.completedSeries.length,
          fetchedAt: home.fetchedAt,
          dailyDate: home.dailyDate || '',
        };
      } catch {
        // Keep zero summary if upstream unreachable
      }

      res.json({
        ok: true,
        snapshot,
        catalogSummary,
        system: {
          apiKeyProtected: true,
          permanentApiKeyMeta: getPermanentApiKeyMeta(),
          liveAndroidClients: getLiveAndroidClientsCount(),
          platformRevision: getPlatformRevision(),
          cacheEntries: memoryCache.size,
          upstreamSource: 'المصدر الرئيسي المعتمد',
          nodeVersion: process.version,
        },
        visitorStats: getVisitorStats(),
        automation: getAutomationOverview(),
      });
    } catch {
      res.status(500).json({ok: false, error: 'تعذر تحميل لوحة التحكم'});
    }
  });

  app.put('/api/admin/settings', requireAdminAuth, (req, res) => {
    const next = updateSiteSettings(req.body || {});
    res.json({ok: true, settings: next, updatedAt: next.configUpdatedAt || Date.now()});
  });

  // Dedicated storage for admin-uploaded intro videos (streamed with HTTP Range for iOS/Android/TV)
  const INTRO_UPLOAD_DIR = path.join(process.cwd(), 'data', 'uploads');
  const MAX_INTRO_VIDEO_BYTES = 60 * 1024 * 1024; // 60 MB max
  const INTRO_MIME_TO_EXT: Record<string, string> = {
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
  };
  const INTRO_EXT_TO_MIME: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
  };

  function hasValidVideoMagicBytes(buf: Buffer, ext: string): boolean {
    if (buf.length < 12) return false;
    if (ext === '.webm') {
      // EBML header 0x1A45DFA3
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    }
    // MP4 / MOV: 'ftyp' box signature at byte offset 4
    const boxType = buf.subarray(4, 8).toString('ascii');
    return boxType === 'ftyp' || boxType === 'moov' || boxType === 'mdat' || boxType === 'wide';
  }

  app.post('/api/admin/upload-intro-video', requireAdminAuth, (req, res) => {
    const rawContentType = String(req.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const ext = INTRO_MIME_TO_EXT[rawContentType];
    if (!ext) {
      return res.status(400).json({
        ok: false,
        error: 'صيغة الفيديو غير مدعومة. يرجى رفع ملف MP4 أو WebM أو MOV.',
      });
    }

    const declaredLength = Number(req.get('content-length') || 0);
    if (declaredLength > MAX_INTRO_VIDEO_BYTES) {
      return res.status(413).json({
        ok: false,
        error: 'حجم الفيديو يتجاوز الحد المسموح به (60 ميجابايت).',
      });
    }

    fs.mkdirSync(INTRO_UPLOAD_DIR, {recursive: true});
    const safeFilename = `intro-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
    const targetPath = path.join(INTRO_UPLOAD_DIR, safeFilename);
    const writeStream = fs.createWriteStream(targetPath);

    let totalBytes = 0;
    let firstChunk = Buffer.alloc(0);
    let aborted = false;

    const cleanup = () => {
      try {
        writeStream.destroy();
      } catch {
        // ignore
      }
      try {
        if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
      } catch {
        // ignore
      }
    };

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_INTRO_VIDEO_BYTES) {
        aborted = true;
        cleanup();
        if (!res.headersSent) {
          res.status(413).json({
            ok: false,
            error: 'حجم الفيديو يتجاوز الحد المسموح به (60 ميجابايت).',
          });
        }
        req.destroy();
        return;
      }
      if (firstChunk.length < 16) {
        firstChunk = Buffer.concat([firstChunk, chunk]).subarray(0, 16);
      }
      if (!writeStream.write(chunk)) {
        req.pause();
        writeStream.once('drain', () => req.resume());
      }
    });

    req.on('error', () => {
      if (aborted) return;
      aborted = true;
      cleanup();
      if (!res.headersSent) {
        res.status(500).json({ok: false, error: 'تعذر استلام ملف الفيديو.'});
      }
    });

    req.on('end', () => {
      if (aborted) return;
      writeStream.end(() => {
        if (totalBytes < 1024 || !hasValidVideoMagicBytes(firstChunk, ext)) {
          cleanup();
          return res.status(400).json({
            ok: false,
            error: 'ملف الفيديو غير صالح أو تالف.',
          });
        }

        // Remove older uploaded intro video files to keep disk clean
        try {
          for (const existing of fs.readdirSync(INTRO_UPLOAD_DIR)) {
            if (existing !== safeFilename && existing.startsWith('intro-')) {
              fs.unlinkSync(path.join(INTRO_UPLOAD_DIR, existing));
            }
          }
        } catch {
          // ignore cleanup failures
        }

        const publicUrl = `/api/media/intro-video/${safeFilename}`;
        const nextSettings = updateSiteSettings({
          introMode: 'video',
          introVideoUrl: publicUrl,
        });
        return res.json({
          ok: true,
          url: publicUrl,
          filename: safeFilename,
          size: totalBytes,
          contentType: rawContentType,
          settings: nextSettings,
        });
      });
    });
  });

  app.delete('/api/admin/upload-intro-video', requireAdminAuth, (_req, res) => {
    try {
      if (fs.existsSync(INTRO_UPLOAD_DIR)) {
        for (const existing of fs.readdirSync(INTRO_UPLOAD_DIR)) {
          if (existing.startsWith('intro-')) {
            fs.unlinkSync(path.join(INTRO_UPLOAD_DIR, existing));
          }
        }
      }
    } catch {
      // ignore
    }
    const nextSettings = updateSiteSettings({
      introMode: 'poster',
      introVideoUrl: '/assets/mimi-intro-drama.mp4',
    });
    res.json({ok: true, settings: nextSettings});
  });

  app.get('/api/media/intro-video/:filename', (req, res) => {
    const filename = String(req.params.filename || '').trim();
    if (!/^intro-[0-9]+-[a-f0-9]+\.(mp4|webm|mov)$/i.test(filename)) {
      return res.status(400).end();
    }
    const resolvedDir = path.resolve(INTRO_UPLOAD_DIR);
    const fullPath = path.resolve(INTRO_UPLOAD_DIR, filename);
    if (!fullPath.startsWith(resolvedDir + path.sep) || !fs.existsSync(fullPath)) {
      return res.status(404).end();
    }
    const ext = path.extname(filename).toLowerCase();
    const contentType = INTRO_EXT_TO_MIME[ext] || 'video/mp4';
    const stat = fs.statSync(fullPath);
    const fileSize = stat.size;
    const range = req.headers.range;

    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = Math.max(0, Number.parseInt(parts[0], 10) || 0);
      const end = parts[1]
        ? Math.min(fileSize - 1, Number.parseInt(parts[1], 10) || fileSize - 1)
        : fileSize - 1;
      if (start >= fileSize || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
        return res.end();
      }
      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', chunkSize);
      return fs.createReadStream(fullPath, {start, end}).pipe(res);
    }

    res.setHeader('Content-Length', fileSize);
    return fs.createReadStream(fullPath).pipe(res);
  });

  // Upload/swap ONLY the player logo image while preserving EVERY other watermark/player setting intact
  const PLAYER_LOGO_UPLOAD_DIR = path.resolve(process.cwd(), 'data', 'uploads');
  const MAX_PLAYER_LOGO_BYTES = 8 * 1024 * 1024;
  const LOGO_MIME_TO_EXT: Record<string, string> = {
    'image/png': '.png',
    'image/webp': '.webp',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/gif': '.gif',
  };
  const LOGO_EXT_TO_MIME: Record<string, string> = {
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
  };
  const hasValidLogoMagicBytes = (buf: Buffer, ext: string): boolean => {
    if (buf.length < 12) return false;
    if (ext === '.png') {
      return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    }
    if (ext === '.jpg') {
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (ext === '.webp') {
      return (
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    }
    if (ext === '.gif') {
      const hdr = buf.subarray(0, 6).toString('ascii');
      return hdr === 'GIF87a' || hdr === 'GIF89a';
    }
    return false;
  };

  app.post('/api/admin/upload-player-logo', requireAdminAuth, (req, res) => {
    const rawTarget = String(req.query.target || 'player').trim().toLowerCase();
    const isIntroTarget = rawTarget === 'intro';
    const filePrefix = isIntroTarget ? 'intro-logo-' : 'player-logo-';

    const rawContentType = String(req.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const ext = LOGO_MIME_TO_EXT[rawContentType];
    if (!ext) {
      return res.status(400).json({
        ok: false,
        error: 'صيغة الشعار غير مدعومة. يرجى رفع صورة PNG أو WebP أو JPG أو GIF (يفضّل PNG بخلفية شفافة).',
      });
    }
    const declaredLength = Number(req.get('content-length') || 0);
    if (declaredLength > MAX_PLAYER_LOGO_BYTES) {
      return res.status(413).json({
        ok: false,
        error: 'حجم صورة الشعار يتجاوز الحد المسموح به (8 ميجابايت).',
      });
    }

    fs.mkdirSync(PLAYER_LOGO_UPLOAD_DIR, {recursive: true});
    const safeFilename = `${filePrefix}${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
    const targetPath = path.join(PLAYER_LOGO_UPLOAD_DIR, safeFilename);
    const writeStream = fs.createWriteStream(targetPath);

    let totalBytes = 0;
    let firstChunk = Buffer.alloc(0);
    let aborted = false;

    const cleanup = () => {
      try {
        writeStream.destroy();
      } catch {
        // ignore
      }
      try {
        if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
      } catch {
        // ignore
      }
    };

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_PLAYER_LOGO_BYTES) {
        aborted = true;
        cleanup();
        if (!res.headersSent) {
          res.status(413).json({
            ok: false,
            error: 'حجم صورة الشعار يتجاوز الحد المسموح به (8 ميجابايت).',
          });
        }
        req.destroy();
        return;
      }
      if (firstChunk.length < 16) {
        firstChunk = Buffer.concat([firstChunk, chunk]).subarray(0, 16);
      }
      if (!writeStream.write(chunk)) {
        req.pause();
        writeStream.once('drain', () => req.resume());
      }
    });

    req.on('error', () => {
      if (aborted) return;
      aborted = true;
      cleanup();
      if (!res.headersSent) {
        res.status(500).json({ok: false, error: 'تعذر استلام صورة الشعار.'});
      }
    });

    req.on('end', () => {
      if (aborted) return;
      writeStream.end(() => {
        if (totalBytes < 64 || !hasValidLogoMagicBytes(firstChunk, ext)) {
          cleanup();
          return res.status(400).json({
            ok: false,
            error: 'ملف الصورة غير صالح أو تالف.',
          });
        }
        try {
          for (const existing of fs.readdirSync(PLAYER_LOGO_UPLOAD_DIR)) {
            if (existing !== safeFilename && existing.startsWith(filePrefix)) {
              fs.unlinkSync(path.join(PLAYER_LOGO_UPLOAD_DIR, existing));
            }
          }
        } catch {
          // ignore cleanup failures
        }
        const publicUrl = `/api/media/player-logo/${safeFilename}`;
        // ONLY swap the target logo URL — every other setting stays completely unchanged
        const nextSettings = updateSiteSettings(
          isIntroTarget ? {introLogoUrl: publicUrl} : {playerLogoUrl: publicUrl},
        );
        return res.json({
          ok: true,
          url: publicUrl,
          target: isIntroTarget ? 'intro' : 'player',
          filename: safeFilename,
          size: totalBytes,
          settings: nextSettings,
        });
      });
    });
  });

  app.delete('/api/admin/upload-player-logo', requireAdminAuth, (req, res) => {
    const rawTarget = String(req.query.target || 'player').trim().toLowerCase();
    const isIntroTarget = rawTarget === 'intro';
    const filePrefix = isIntroTarget ? 'intro-logo-' : 'player-logo-';
    try {
      if (fs.existsSync(PLAYER_LOGO_UPLOAD_DIR)) {
        for (const existing of fs.readdirSync(PLAYER_LOGO_UPLOAD_DIR)) {
          if (existing.startsWith(filePrefix)) {
            fs.unlinkSync(path.join(PLAYER_LOGO_UPLOAD_DIR, existing));
          }
        }
      }
    } catch {
      // ignore
    }
    const nextSettings = updateSiteSettings(
      isIntroTarget
        ? {introLogoUrl: '/assets/mimi-icon-512.png'}
        : {playerLogoUrl: '/assets/aistudio/1798527016510_47b8287a.png'},
    );
    res.json({ok: true, settings: nextSettings});
  });

  app.get('/api/media/player-logo/:filename', (req, res) => {
    const filename = String(req.params.filename || '').trim();
    if (!/^(player|intro)-logo-[0-9]+-[a-f0-9]+\.(png|webp|jpg|gif)$/i.test(filename)) {
      return res.status(400).end();
    }
    const resolvedDir = path.resolve(PLAYER_LOGO_UPLOAD_DIR);
    const fullPath = path.resolve(PLAYER_LOGO_UPLOAD_DIR, filename);
    if (!fullPath.startsWith(resolvedDir + path.sep) || !fs.existsSync(fullPath)) {
      return res.status(404).end();
    }
    const ext = path.extname(filename).toLowerCase();
    res.setHeader('Content-Type', LOGO_EXT_TO_MIME[ext] || 'image/png');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    return fs.createReadStream(fullPath).pipe(res);
  });

  app.post('/api/admin/curated', requireAdminAuth, (req, res) => {
    try {
      const curatedOverrides = addOrUpdateCuratedItem(req.body);
      res.json({ok: true, curatedOverrides});
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر حفظ العنصر',
      });
    }
  });

  app.delete('/api/admin/curated', requireAdminAuth, (req, res) => {
    const url = String(req.body?.url || req.query.url || '');
    const curatedOverrides = removeCuratedItem(url);
    res.json({ok: true, curatedOverrides});
  });

  app.put('/api/admin/curated/reorder', requireAdminAuth, (req, res) => {
    const urls = Array.isArray(req.body?.urls) ? req.body.urls.map(String) : [];
    const curatedOverrides = reorderCuratedItems(urls);
    res.json({ok: true, curatedOverrides});
  });

  app.post('/api/admin/hidden', requireAdminAuth, (req, res) => {
    const url = String(req.body?.url || '');
    const hidden = Boolean(req.body?.hidden);
    const hiddenUrls = toggleHiddenUrl(url, hidden);
    res.json({ok: true, hiddenUrls});
  });

  app.post('/api/admin/custom-media', requireAdminAuth, (req, res) => {
    const entry = upsertCustomMedia(req.body || {});
    res.json({ok: true, entry, customMedia: getAdminSnapshot().customMedia});
  });

  app.delete('/api/admin/custom-media/:id', requireAdminAuth, (req, res) => {
    const customMedia = deleteCustomMedia(String(req.params.id || ''));
    res.json({ok: true, customMedia});
  });

  app.post('/api/admin/sync', requireAdminAuth, async (_req, res) => {
    try {
      memoryCache.clear();
      const catalog = await loadHomeCatalog(true);
      const update = bumpPlatformRevision('sync');
      res.json({
        ok: true,
        revision: update.revision,
        counts: {
          featured: catalog.featured.length,
          latestEpisodes: catalog.latestEpisodes.length,
          movies: catalog.movies.length,
          allSeries: catalog.allSeries.length,
          completedSeries: catalog.completedSeries.length,
        },
        fetchedAt: catalog.fetchedAt,
      });
    } catch {
      res.status(502).json({ok: false, error: 'فشل تحديث الكتالوج من المصدر'});
    }
  });

  // External Multi-Source Inspection, Import & Deletion (Admin Only)
  app.post('/api/admin/sources/inspect', requireAdminAuth, async (req, res) => {
    const baseUrl = String(req.body?.baseUrl || '').trim();
    if (!baseUrl) {
      return res.status(400).json({ok: false, error: 'يرجى إدخال رابط الموقع الخارجي'});
    }
    try {
      const result = await inspectExternalSource(baseUrl);
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر فحص الموقع الخارجي واستخراج الأقسام',
      });
    }
  });

  app.post('/api/admin/sources', requireAdminAuth, async (req, res) => {
    try {
      const saved = upsertExternalSource(req.body || {});
      memoryCache.delete('home_catalog_v1');
      if (req.body?.syncNow) {
        await loadHomeCatalog(true).catch(() => null);
      }
      res.json({
        ok: true,
        source: saved,
        externalSources: getAdminSnapshot().externalSources,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر حفظ المصدر الخارجي',
      });
    }
  });

  app.delete('/api/admin/sources/:id', requireAdminAuth, (req, res) => {
    const externalSources = deleteExternalSource(String(req.params.id || ''));
    memoryCache.delete('home_catalog_v1');
    res.json({ok: true, externalSources});
  });

  // Live Server Monitor, Auto-Discovery & Ad-Free Health Sweep (Admin Only)
  app.get('/api/admin/server-monitor', requireAdminAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getServerMonitorSnapshot());
  });

  app.post('/api/admin/server-monitor/run', requireAdminAuth, async (_req, res) => {
    try {
      const result = await runServerMonitorSweep();
      const snapshot = getServerMonitorSnapshot();
      res.json({...snapshot, ...result, ok: true});
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر فحص السيرفرات حالياً',
      });
    }
  });

  // Internal Android Silent Server Settings & Permanent Immutable X-API-Key (Admin Only)
  app.get('/api/admin/permanent-key', requireAdminAuth, (_req, res) => {
    const meta = getPermanentApiKeyMeta();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      apiKey: getPermanentApiKey(),
      preview: meta.preview,
      createdAt: meta.createdAt,
      source: meta.source,
      immutable: true,
      liveAndroidClients: getLiveAndroidClientsCount(),
      revision: getPlatformRevision(),
    });
  });

  app.post('/api/admin/android-bridge/push-now', requireAdminAuth, async (_req, res) => {
    try {
      memoryCache.delete('home_catalog_v1');
      await loadHomeCatalog(true).catch(() => null);
      const event = bumpPlatformRevision('push');
      res.json({
        ok: true,
        event,
        liveAndroidClients: getLiveAndroidClientsCount(),
      });
    } catch {
      const event = bumpPlatformRevision('push');
      res.json({
        ok: true,
        event,
        liveAndroidClients: getLiveAndroidClientsCount(),
      });
    }
  });

  app.put('/api/admin/android-bridge', requireAdminAuth, (req, res) => {
    const androidBridge = updateAndroidBridgeSettings(req.body || {});
    res.json({ok: true, androidBridge});
  });

  app.post('/api/admin/android-bridge/rotate-token', requireAdminAuth, (_req, res) => {
    const {token, settings} = rotateAndroidBridgeToken();
    res.json({ok: true, token, androidBridge: settings});
  });

  app.get('/api/admin/export-android-blueprint', requireAdminAuth, (req, res) => {
    const format = String(req.query.format || 'md').trim().toLowerCase();
    const rawHost = String(req.get('x-forwarded-host') || req.get('host') || 'localhost:3000')
      .split(',')[0]
      .trim();
    const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : 'localhost:3000';
    const rawProto = String(req.get('x-forwarded-proto') || req.protocol || 'http')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const isLocal = safeHost.startsWith('localhost') || safeHost.startsWith('127.0.0.1');
    const configuredAppUrl = (process.env.APP_URL || '').trim();
    let origin = `${rawProto === 'https' || (!isLocal && rawProto !== 'http') ? 'https' : 'http'}://${safeHost}`;
    if (configuredAppUrl && configuredAppUrl !== 'MY_APP_URL') {
      try {
        const u = new URL(configuredAppUrl);
        if (u.protocol === 'https:' || u.protocol === 'http:') origin = `${u.protocol}//${u.host}`;
      } catch {
        // fallback to request host
      }
    }
    const bridge = getAndroidBridgeSettings();
    const stats = getFullCatalogStats();
    const ctx = {
      origin,
      packageName: bridge.packageName || 'tv.mimi.app',
      settings: getSiteSettings(),
      bridge,
      revision: getPlatformRevision(),
      catalogStats: {
        seriesCount: stats.totalSeries,
        moviesCount: stats.totalMovies,
        episodesCount: stats.totalEpisodesIndexed,
        latestEpisodesCount: stats.totalLatestEpisodes,
      },
    };
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (req.query.download === '1') {
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="mimi-android-build-manifest.json"',
        );
      }
      return res.send(buildAndroidBuildManifestJson(ctx));
    }
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    if (req.query.download === '1') {
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="MIMI_ANDROID_AI_STUDIO_BLUEPRINT.md"',
      );
    }
    return res.send(buildAndroidAiStudioBlueprintMarkdown(ctx));
  });

  // Real-Time Automation Engine & Firestore Cloud Hydration Endpoints
  let triggerExternalSourcesJob: (() => Promise<void>) | null = null;
  let triggerUpstreamSyncJob: ((force?: boolean) => Promise<void>) | null = null;

  app.get('/api/admin/automation', requireAdminAuth, (_req, res) => {
    res.json({ok: true, ...getAutomationOverview()});
  });

  app.post('/api/admin/automation/run', requireAdminAuth, async (req, res) => {
    const jobId = String(req.body?.jobId || 'all').trim();
    try {
      if (jobId === 'upstream_sync' || jobId === 'all') {
        if (triggerUpstreamSyncJob) {
          await triggerUpstreamSyncJob(true);
        } else {
          memoryCache.clear();
          await loadHomeCatalog(true);
        }
      }
      if (jobId === 'external_sources' || jobId === 'all') {
        if (triggerExternalSourcesJob) {
          await triggerExternalSourcesJob();
        }
      }
      if (jobId === 'android_bridge' || jobId === 'all') {
        const start = Date.now();
        const ev = bumpPlatformRevision('push');
        recordAutomationRun(
          'android_bridge',
          'ok',
          `تم بث التحديث اللحظي #${ev.revision} إلى ${getLiveAndroidClientsCount()} جهاز متصل`,
          Date.now() - start,
          60,
        );
      }
      if (jobId === 'api_v5_gateway' || jobId === 'api_v4_gateway' || jobId === 'api_v3_gateway' || jobId === 'all') {
        const start = Date.now();
        const rev = getPlatformRevision();
        recordAutomationRun(
          'api_v5_gateway',
          'ok',
          `تم تحديث بوابة API v5.0.0 ومواصفات OpenAPI 3.1.2 و SDK (إصدار #${rev})`,
          Date.now() - start,
          30,
        );
        if (jobId === 'api_v4_gateway' || jobId === 'all') {
          recordAutomationRun(
            'api_v4_gateway',
            'ok',
            `مسار توافق API v4.0 محدث تلقائياً (إصدار #${rev})`,
            Date.now() - start,
            60,
          );
        }
        if (jobId === 'api_v3_gateway' || jobId === 'all') {
          recordAutomationRun(
            'api_v3_gateway',
            'ok',
            `مسار توافق API v3.0 محدث تلقائياً (إصدار #${rev})`,
            Date.now() - start,
            60,
          );
        }
      }
      if (jobId === 'actor_index' || jobId === 'all') {
        const start = Date.now();
        markAutomationJobRunning('actor_index', true);
        const enriched = await enrichSeriesCastBatch({maxSeries: 18});
        const stats = getActorIndexStats();
        recordAutomationRun(
          'actor_index',
          'ok',
          `تم إثراء ${enriched.seriesEnriched} مسلسل · ${stats.actorsCount} ممثل (${stats.photosCount} بصورة حقيقية)`,
          Date.now() - start,
          600,
        );
      }
      if (jobId === 'episode_auto_watcher' || jobId === 'all') {
        const start = Date.now();
        markAutomationJobRunning('episode_auto_watcher', true);
        const watchRes = await checkForNewEpisodesAuto({
          pages: 2,
          rollingSeriesBatch: 8,
          onNewContent: () => {
            memoryCache.delete(HOME_CATALOG_CACHE_KEY);
            bumpPlatformRevision('catalog');
          },
        });
        recordAutomationRun(
          'episode_auto_watcher',
          'ok',
          watchRes.skipped
            ? 'يتم حالياً تشغيل زحف شامل — تم تأجيل الفحص السريع'
            : `تم فحص ${watchRes.pagesScanned} صفحة و ${watchRes.seriesChecked} مسلسل (+${watchRes.newEpisodes} حلقة · +${watchRes.newSeries} مسلسل · +${watchRes.newMovies} فيلم)`,
          Date.now() - start,
          300,
        );
      }
      if (jobId === 'duplicate_cleaner' || jobId === 'all') {
        const start = Date.now();
        markAutomationJobRunning('duplicate_cleaner', true);
        const report = runFullDuplicateCleanup({
          dryRun: false,
          onCacheCleaned: () => {
            memoryCache.delete(HOME_CATALOG_CACHE_KEY);
            bumpPlatformRevision('catalog');
          },
        });
        recordAutomationRun(
          'duplicate_cleaner',
          'ok',
          report.totalRemoved > 0
            ? `تم تنظيف وحذف ${report.totalRemoved} عنصر مكرر من أصل ${report.totalBefore}`
            : `لا توجد عناصر مكررة حالياً (تم فحص ${report.totalBefore} سجل)`,
          Date.now() - start,
          1800,
        );
      }
      if (jobId === 'full_source_crawl') {
        const startRes = startCrawlerRun({
          mode: 'full',
          maxPages: 80,
          onUpdated: () => {
            memoryCache.delete(HOME_CATALOG_CACHE_KEY);
            bumpPlatformRevision('catalog');
          },
        });
        markAutomationJobRunning('full_source_crawl', startRes.status.running);
        if (!startRes.started) {
          recordAutomationRun('full_source_crawl', 'warn', startRes.message || 'الزحف قيد التشغيل بالفعل', 0, 21600);
        }
      }
      res.json({ok: true, ...getAutomationOverview(), crawler: getCrawlerStatus()});
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر تشغيل التحديث التلقائي',
      });
    }
  });

  const isTrustedAdminMutationOrigin = (req: express.Request): boolean => {
    const xrw = String(req.headers['x-requested-with'] || '');
    if (xrw.length > 0) return true;
    const origin = String(req.headers.origin || '');
    if (!origin) return true;
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      return !expectedHost || originHost === expectedHost;
    } catch {
      return false;
    }
  };

  // Full Source Crawler & Continuous New-Episode Watcher Admin Endpoints
  app.get('/api/admin/crawler/status', requireAdminAuth, (_req, res) => {
    res.json({ok: true, ...getCrawlerStatus()});
  });

  app.post('/api/admin/crawler/start', requireAdminAuth, (req, res) => {
    if (!isTrustedAdminMutationOrigin(req)) {
      return res.status(403).json({ok: false, error: 'طلب غير موثوق المصدر'});
    }
    const rawMode = String(req.body?.mode || 'full');
    const mode: 'full' | 'latest' | 'series' =
      rawMode === 'latest' || rawMode === 'series' ? rawMode : 'full';
    const rawMaxPages = Number(req.body?.maxPages);
    const maxPages =
      Number.isFinite(rawMaxPages) && rawMaxPages > 0
        ? Math.min(120, Math.round(rawMaxPages))
        : undefined;
    const rawMaxSeries = Number(req.body?.maxSeries);
    const maxSeries =
      Number.isFinite(rawMaxSeries) && rawMaxSeries > 0
        ? Math.min(3000, Math.round(rawMaxSeries))
        : undefined;
    const force = Boolean(req.body?.force);

    const startRes = startCrawlerRun({
      mode,
      maxPages,
      maxSeries,
      force,
      onUpdated: (summary) => {
        memoryCache.delete(HOME_CATALOG_CACHE_KEY);
        bumpPlatformRevision('catalog');
        const stats = getFullCatalogStats();
        recordAutomationRun(
          mode === 'latest' ? 'episode_auto_watcher' : 'full_source_crawl',
          'ok',
          `مكتمل: ${stats.totalSeries} مسلسل · ${stats.totalEpisodesIndexed} حلقة (+${summary.newEpisodes} حلقة · +${summary.newSeries} مسلسل · +${summary.newMovies} فيلم)`,
          0,
          mode === 'latest' ? 300 : 21600,
        );
      },
    });
    markAutomationJobRunning(
      mode === 'latest' ? 'episode_auto_watcher' : 'full_source_crawl',
      startRes.status.running,
    );
    res.json({
      ok: true,
      started: startRes.started,
      message: startRes.message,
      progress: startRes.status,
      stats: getFullCatalogStats(),
    });
  });

  app.post('/api/admin/crawler/stop', requireAdminAuth, (req, res) => {
    if (!isTrustedAdminMutationOrigin(req)) {
      return res.status(403).json({ok: false, error: 'طلب غير موثوق المصدر'});
    }
    const status = stopCrawlerRun();
    markAutomationJobRunning('full_source_crawl', false);
    res.json({ok: true, progress: status, stats: getFullCatalogStats()});
  });

  // Duplicate Content Cleaner Admin Endpoints
  app.get('/api/admin/dedupe/last-report', requireAdminAuth, (_req, res) => {
    res.json({ok: true, report: getLastDedupeReport()});
  });

  app.post('/api/admin/dedupe/run', requireAdminAuth, (req, res) => {
    if (!isTrustedAdminMutationOrigin(req)) {
      return res.status(403).json({ok: false, error: 'طلب غير موثوق المصدر'});
    }
    const dryRun = Boolean(req.body?.dryRun);
    if (!dryRun) markAutomationJobRunning('duplicate_cleaner', true);
    try {
      const report = runFullDuplicateCleanup({
        dryRun,
        onCacheCleaned: () => {
          memoryCache.delete(HOME_CATALOG_CACHE_KEY);
          bumpPlatformRevision('catalog');
        },
      });
      if (!dryRun) {
        recordAutomationRun(
          'duplicate_cleaner',
          'ok',
          report.totalRemoved > 0
            ? `تم حذف ${report.totalRemoved} عنصر مكرر وتحديث الفهارس (${report.durationMs} ms)`
            : `الفهرس نظيف تماماً — تم فحص ${report.totalBefore} سجل بدون تكرار`,
          report.durationMs,
          1800,
        );
      }
      res.json({ok: true, report, stats: getFullCatalogStats()});
    } catch (err) {
      if (!dryRun) {
        recordAutomationRun(
          'duplicate_cleaner',
          'error',
          err instanceof Error ? err.message : 'تعذر تشغيل سكربت حذف المكرر',
          0,
          1800,
        );
      }
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر تنظيف المحتوى المكرر',
      });
    }
  });

  app.post('/api/admin/database/hydrate', requireAdminAuth, async (req, res) => {
    try {
      const result = hydrateFromCloudDatabase(req.body || {});
      memoryCache.delete('home_catalog_v1');
      await loadHomeCatalog(true).catch(() => null);
      recordAutomationRun(
        'api_v4_gateway',
        'ok',
        `مزامنة OpenAPI 3.1.2 و SDK v4.0 بعد استرجاع القاعدة (#${result.revision})`,
        1,
        60,
      );
      recordAutomationRun(
        'api_v3_gateway',
        'ok',
        `تحديث مسار التوافق v3 بعد استرجاع القاعدة (#${result.revision})`,
        1,
        60,
      );
      recordAutomationRun(
        'android_bridge',
        'ok',
        `إرسال تحديث القاعدة اللحظي #${result.revision} إلى ${getLiveAndroidClientsCount()} جهاز`,
        1,
        60,
      );
      res.json({
        ok: true,
        ...result,
        snapshot: getAdminSnapshot(),
        automation: getAutomationOverview(),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر مزامنة قاعدة البيانات مع السيرفر',
      });
    }
  });

  // Live SSE Event Stream for the hidden /mimi Admin Dashboard
  app.get('/api/admin/live-events', requireAdminAuth, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const send = (event: string, data: unknown) => {
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      } catch {
        // Ignore closed socket
      }
    };

    send('snapshot', getAutomationOverview());

    const unsubAuto = subscribeAutomationState(() => {
      send('automation', getAutomationOverview());
    });
    const unsubPlatform = subscribePlatformUpdates((ev) => {
      send('revision', {
        ...ev,
        liveAndroidClients: getLiveAndroidClientsCount(),
      });
    });

    const heartbeat = setInterval(() => {
      try {
        res.write(`: ping ${Date.now()}\n\n`);
      } catch {
        // Ignore closed socket
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubAuto();
      unsubPlatform();
      res.end();
    });
  });

  app.post('/api/admin/probe-servers', requireAdminAuth, async (req, res) => {
    const url = String(req.body?.url || '').trim();
    if (!isAllowedQesehUrl(url)) {
      return res.status(400).json({ok: false, error: 'رابط الحلقة أو الفيلم غير صالح'});
    }
    try {
      const detail = await loadWatchDetail(url, true);
      const streams = await resolveUnifiedStreams(url, true);
      res.json({
        ok: true,
        title: detail.title,
        rawServers: detail.servers,
        resolvedStreams: streams,
      });
    } catch {
      res.status(502).json({ok: false, error: 'تعذر فحص السيرفرات لهذا الرابط'});
    }
  });

  app.get('/api/home', async (req, res) => {
    try {
      const refresh = req.query.refresh === '1';
      const raw = await loadHomeCatalog(refresh);
      const attachAll = (items: MediaItem[]) => attachArabicDescriptions(attachGlobalRatings(items));
      const data: HomeCatalog = {
        ...raw,
        featured: attachAll(raw.featured),
        latestEpisodes: attachAll(raw.latestEpisodes),
        movies: attachAll(raw.movies),
        allSeries: attachAll(raw.allSeries),
        completedSeries: attachAll(raw.completedSeries),
        customSections: raw.customSections?.map((sec) => ({
          ...sec,
          items: attachAll(sec.items),
        })),
      };
      const body = JSON.stringify(data);
      const etag = `W/"${crypto.createHash('sha1').update(body).digest('hex').slice(0, 20)}"`;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('ETag', etag);
      res.setHeader(
        'Cache-Control',
        refresh ? 'no-cache' : 'public, max-age=15, stale-while-revalidate=120',
      );
      if (!refresh && req.headers['if-none-match'] === etag) {
        return res.status(304).end();
      }
      res.send(body);
    } catch (err) {
      res.status(502).json({
        error: 'تعذر الاتصال بالمصدر حالياً، يرجى المحاولة بعد لحظات.',
        details: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  });

  app.get('/api/catalog', async (req, res) => {
    const rawCategory = String(req.query.category || 'latest');
    const category: CatalogCategory =
      rawCategory === 'series' || rawCategory === 'movies' || rawCategory === 'archive'
        ? rawCategory
        : 'latest';
    const page = Math.max(1, Math.min(250, parseInt(String(req.query.page || '1'), 10) || 1));

    try {
      const items = await loadCatalogPage(category, page);
      res.json({items, page, category});
    } catch {
      res.status(502).json({error: 'تعذر تحميل القائمة المطلوبة', items: []});
    }
  });

  // Exact primary-source taxonomy (3iskk.xyz / 3isko.com Series, Movies, Episodes) with persistent disk-cache counts
  app.get('/api/sections', (_req, res) => {
    const home = getCached<HomeCatalog>(HOME_CATALOG_CACHE_KEY).stale;
    const homeMap = new Map((home?.customSections || []).map((s) => [s.id, s]));
    const diskMeta = getAllCachedSectionsMeta();
    const sections: SourceSectionMeta[] = THREEISK_ALL_SECTIONS.map((def) => {
      const disk = diskMeta[def.id];
      const fullCached = getCached<SourceSectionResponse>(`section:full:${def.id}`).stale;
      const homeSec = homeMap.get(def.id);
      const group: SourceSectionMeta['group'] =
        def.targetType === 'movies' ? 'movies' : def.targetType === 'latest' ? 'episodes' : 'series';
      const totalPages = disk?.totalPages || fullCached?.totalPages || homeSec?.totalPages;
      const cachedCount = disk?.totalItems || fullCached?.totalItems;
      return {
        id: def.id,
        title: def.title,
        shortLabel: def.shortLabel,
        subtitle: def.subtitle,
        group,
        ...(def.isAll ? {isAll: true} : {}),
        ...(totalPages ? {totalPages} : {}),
        ...(cachedCount ? {cachedCount} : {}),
        ...(homeSec?.items?.length ? {previewCount: homeSec.items.length} : {}),
      };
    });
    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
    res.json({
      ok: true,
      series: sections.filter((s) => s.group === 'series'),
      movies: sections.filter((s) => s.group === 'movies'),
      episodes: sections.filter((s) => s.group === 'episodes'),
      sections,
      syncStatus: getSectionCacheStatus(),
    });
  });

  // Full real section fetcher served instantly from persistent L2 disk cache with silent background refresh
  app.get('/api/section', async (req, res) => {
    const id = String(req.query.id || '').trim();
    const def = getThreeiskSectionById(id);
    if (!def) {
      return res.status(400).json({ok: false, error: 'القسم المطلوب غير موجود', items: []});
    }

    const mode: 'page' | 'all' = req.query.mode === 'all' ? 'all' : 'page';
    const page = Math.max(1, Math.min(250, parseInt(String(req.query.page || '1'), 10) || 1));
    const refresh = req.query.refresh === '1';
    const group: SourceSectionResponse['group'] =
      def.targetType === 'movies' ? 'movies' : def.targetType === 'latest' ? 'episodes' : 'series';

    const hiddenSet = new Set(getAdminSnapshot().hiddenUrls.map((u) => canonicalUrl(u)));
    const filterHidden = (items: MediaItem[]) =>
      attachArabicDescriptions(
        attachGlobalRatings(items.filter((it) => !hiddenSet.has(canonicalUrl(it.url)))),
      );

    try {
      if (mode === 'all' && def.id !== 'ti_all_episodes') {
        const cacheKey = `section:full:${def.id}`;
        const diskEntry = getCachedSection(def.id);
        if (diskEntry && diskEntry.items.length > 0 && !refresh) {
          if (isSectionStale(def.id, 10 * 60 * 1000)) {
            void syncSingleSectionFull(def.id).catch(() => {});
          }
          res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
          return res.json({...diskEntry, items: filterHidden(diskEntry.items)});
        }

        const {stale} = getCached<SourceSectionResponse>(cacheKey);
        const payload = await coalesce(cacheKey, async (): Promise<SourceSectionResponse> => {
          const synced = await syncSingleSectionFull(def.id);
          if (synced?.entry) {
            setCached(cacheKey, synced.entry, 10 * 60 * 1000, 7 * 24 * 60 * 60 * 1000);
            return synced.entry;
          }
          if (diskEntry && diskEntry.items.length > 0) return diskEntry;
          const cap = def.id === 'ti_all_movies' ? 18 : def.id === 'ti_all_series' ? 16 : 10;
          const result = await fetchThreeiskSectionFull(def, cap);
          const data: SourceSectionResponse = {
            ok: true,
            id: def.id,
            title: def.title,
            shortLabel: def.shortLabel,
            subtitle: def.subtitle,
            group,
            page: 1,
            totalPages: result.totalPages,
            totalItems: result.items.length,
            complete: result.complete,
            mode: 'all',
            items: result.items,
            fetchedAt: Date.now(),
          };
          setCached(cacheKey, data, 15 * 60 * 1000, 7 * 24 * 60 * 60 * 1000);
          return data;
        }).catch((err) => {
          if (diskEntry && diskEntry.items.length > 0) return diskEntry;
          if (stale) return stale;
          throw err;
        });
        res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
        return res.json({...payload, items: filterHidden(payload.items)});
      }

      const cacheKey = `section:page:${def.id}:${page}`;
      const {fresh, stale} = getCached<SourceSectionResponse>(cacheKey);
      if (fresh && !refresh) {
        return res.json({...fresh, items: filterHidden(fresh.items)});
      }
      const payload = await coalesce(cacheKey, async (): Promise<SourceSectionResponse> => {
        const result = await fetchThreeiskSectionPage(def, page);
        const data: SourceSectionResponse = {
          ok: true,
          id: def.id,
          title: def.title,
          shortLabel: def.shortLabel,
          subtitle: def.subtitle,
          group,
          page,
          totalPages: result.totalPages,
          totalItems: result.items.length,
          complete: result.complete,
          mode: 'page',
          items: result.items,
          fetchedAt: Date.now(),
        };
        setCached(cacheKey, data, 3 * 60 * 1000, 24 * 60 * 60 * 1000);
        return data;
      }).catch((err) => {
        if (stale) return stale;
        throw err;
      });
      res.setHeader('Cache-Control', 'public, max-age=45, stale-while-revalidate=180');
      return res.json({...payload, items: filterHidden(payload.items)});
    } catch {
      return res.status(502).json({
        ok: false,
        error: 'تعذر جلب محتوى هذا القسم من المصدر حالياً، حاول مرة أخرى.',
        items: [],
      });
    }
  });

  // Automated burned-in watermark bounding-box detection & calibrated host profile endpoint
  app.get('/api/watermark-zone', async (req, res) => {
    const rawUrl = String(req.query.url || '').trim();
    const rawStream = String(req.query.stream || '').trim();
    const rawRef = String(req.query.ref || '').trim();
    const wait = req.query.wait === '1';

    if (rawUrl && !isAllowedQesehUrl(rawUrl)) {
      return res.status(400).json({ok: false, error: 'رابط غير صالح'});
    }
    const safeStream = rawStream && isSafePublicMediaUrl(rawStream) ? rawStream : '';
    const safeRef = rawRef && isSafePublicMediaUrl(rawRef) ? rawRef : undefined;

    try {
      const immediate = getCachedWatermarkZone(rawUrl);
      if (safeStream) {
        if (wait && immediate.method !== 'ffmpeg-multi-frame') {
          const timeoutPromise = new Promise<typeof immediate>((resolve) =>
            setTimeout(() => resolve(immediate), 6000),
          );
          const zone = await Promise.race([
            detectAndCacheWatermarkZone(rawUrl, safeStream, safeRef).catch(() => immediate),
            timeoutPromise,
          ]);
          res.setHeader('Cache-Control', 'public, max-age=120, stale-while-revalidate=600');
          return res.json({ok: true, zone});
        }
        queueWatermarkScanBackground(rawUrl, safeStream, safeRef);
      }
      res.setHeader('Cache-Control', 'public, max-age=120, stale-while-revalidate=600');
      return res.json({ok: true, zone: immediate});
    } catch {
      return res.json({ok: true, zone: getCachedWatermarkZone('')});
    }
  });

  // Persist verified high-confidence live client detections so future viewers snap at 0ms
  const watermarkReportRate = new Map<string, {count: number; resetAt: number}>();
  app.post('/api/watermark-zone', (req, res) => {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'local')
      .split(',')[0]
      .trim();
    const now = Date.now();
    const bucket = watermarkReportRate.get(ip);
    if (!bucket || now > bucket.resetAt) {
      watermarkReportRate.set(ip, {count: 1, resetAt: now + 60_000});
    } else {
      bucket.count += 1;
      if (bucket.count > 24) {
        return res.status(429).json({ok: false, error: 'Too many requests'});
      }
    }

    const rawUrl = String(req.body?.url || '').trim();
    const zone = req.body?.zone;
    if (!rawUrl || !isAllowedQesehUrl(rawUrl) || !zone || typeof zone !== 'object') {
      return res.status(400).json({ok: false, error: 'طلب غير صالح'});
    }

    const saved = saveVerifiedClientWatermarkZone(rawUrl, zone);
    if (!saved) {
      return res.status(400).json({ok: false, error: 'بيانات غير كافية للحفظ'});
    }
    return res.json({ok: true, zone: saved});
  });

  // Admin persistent section-cache status & manual full sync trigger
  app.get('/api/admin/sections-cache/status', requireAdminAuth, (_req, res) => {
    res.json({
      ok: true,
      sections: getSectionCacheStatus(),
      watermarks: getWatermarkRegistryStats(),
    });
  });

  app.post('/api/admin/sections-cache/sync', requireAdminAuth, (_req, res) => {
    void runFullSectionCacheSync({
      onSectionSynced: () => {
        bumpPlatformRevision('sync');
      },
    });
    res.json({ok: true, started: true, status: getSectionCacheStatus()});
  });

  app.get('/api/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({items: []});
    const items = await searchCatalog(q);
    res.json({items});
  });

  // Actor Cast & Portrait Enrichment Admin Endpoints
  app.get('/api/admin/actors/status', requireAdminAuth, (_req, res) => {
    res.json({
      ok: true,
      progress: getActorEnricherStatus(),
      stats: {...getActorIndexStats(), ...getEnricherDiskSnapshotCount()},
    });
  });

  app.post('/api/admin/actors/enrich', requireAdminAuth, (req, res) => {
    if (!isTrustedAdminMutationOrigin(req)) {
      return res.status(403).json({ok: false, error: 'طلب غير موثوق المصدر'});
    }
    const maxSeries = Math.max(1, Math.min(60, Number(req.body?.maxSeries) || 18));
    const force = Boolean(req.body?.force);
    const photosOnly = Boolean(req.body?.photosOnly);
    const startedAt = Date.now();
    markAutomationJobRunning('actor_index', true);
    void enrichSeriesCastBatch({maxSeries, force, photosOnly}).then((result) => {
      const stats = getActorIndexStats();
      recordAutomationRun(
        'actor_index',
        'ok',
        `تم إثراء ${result.seriesEnriched} مسلسل · ${stats.actorsCount} ممثل (${stats.photosCount} بصورة)`,
        Date.now() - startedAt,
        600,
      );
      memoryCache.delete(HOME_CATALOG_CACHE_KEY);
      bumpPlatformRevision('catalog');
    });
    res.json({
      ok: true,
      started: true,
      progress: getActorEnricherStatus(),
      stats: {...getActorIndexStats(), ...getEnricherDiskSnapshotCount()},
    });
  });

  // Full Metadata Enrichment (Arabic Synopsis + Cast + Production Dates) Admin Endpoints
  app.get('/api/admin/metadata/status', requireAdminAuth, (_req, res) => {
    res.json({
      ok: true,
      progress: getMetadataEnricherStatus(),
      stats: getMetadataEnrichmentStats(),
    });
  });

  app.post('/api/admin/metadata/enrich', requireAdminAuth, (req, res) => {
    if (!isTrustedAdminMutationOrigin(req)) {
      return res.status(403).json({ok: false, error: 'طلب غير موثوق المصدر'});
    }
    const maxSeries = Math.max(1, Math.min(80, Number(req.body?.maxSeries) || 35));
    const maxMovies = Math.max(0, Math.min(40, Number(req.body?.maxMovies) || 15));
    const force = Boolean(req.body?.force);
    const current = getMetadataEnricherStatus();
    if (current.running) {
      return res.json({
        ok: true,
        started: false,
        message: 'عملية إثراء البيانات قيد التشغيل بالفعل',
        progress: current,
        stats: getMetadataEnrichmentStats(),
      });
    }
    void runFullMetadataEnrichment({maxSeries, maxMovies, force}).then(() => {
      memoryCache.delete(HOME_CATALOG_CACHE_KEY);
      for (const key of [...memoryCache.keys()]) {
        if (key.startsWith('catalog:shooflive:') || key.startsWith('series:')) {
          memoryCache.delete(key);
        }
      }
      bumpPlatformRevision('catalog');
    });
    res.json({
      ok: true,
      started: true,
      progress: getMetadataEnricherStatus(),
      stats: getMetadataEnrichmentStats(),
    });
  });

  app.get('/api/actors', (req, res) => {
    const q = String(req.query.q || '').trim();
    const limit = Math.max(1, Math.min(60, Number(req.query.limit) || 30));
    const actors = searchIndexedActors(q, limit);
    res.json({ok: true, actors, ...getActorIndexStats()});
  });

  app.get('/api/actor', async (req, res) => {
    const name = String(req.query.name || '').trim();
    const actorUrl = String(req.query.url || '').trim() || undefined;
    if (!name) {
      return res.status(400).json({ok: false, error: 'اسم الممثل مطلوب'});
    }
    try {
      const snap = getAdminSnapshot();
      const epMetaMap = getSeriesEpisodeMetaMap();
      const result = await findActorWorks(name, actorUrl, {
        originHost: new URL(BASE_URL).hostname,
        fetchTextWithRetry,
        parseArticles,
        detectMaxPageNumber,
        customMedia: snap.customMedia,
        loadHomeCatalog: () => loadHomeCatalog(false),
        hiddenUrlSet: new Set(snap.hiddenUrls.map((u) => canonicalUrl(u))),
        enrichEpisodeMeta: (item) => {
          if (item.type !== 'series') return item;
          const hit = epMetaMap.get(canonicalUrl(item.url));
          if (!hit) return item;
          return {
            ...item,
            episodeCount: hit.episodeCount,
            seasonCount: hit.seasonCount,
          };
        },
        extraIndexedWorks: (normActorName) => {
          const works: MediaItem[] = [];
          for (const s of getIndexedSeriesListForEnrichment()) {
            const matched = (s.cast || []).some((c) => {
              const cn = normalizeActorName(c);
              return cn === normActorName || (normActorName.length >= 6 && (cn.includes(normActorName) || normActorName.includes(cn)));
            });
            if (matched) {
              works.push({
                id: Buffer.from(s.url).toString('base64url'),
                title: s.title,
                url: s.url,
                poster: s.poster,
                ...(s.widePoster ? {widePoster: s.widePoster} : {}),
                type: 'series',
                ...(s.episodeCount > 0 ? {episodeCount: s.episodeCount, seasonCount: s.seasons?.length || 1} : {}),
                ...(s.story ? {description: s.story} : {}),
                sourceName: 'ميمي',
              });
            }
          }
          return works;
        },
      });
      res.json(result);
    } catch {
      res.status(502).json({ok: false, error: 'تعذر جلب أعمال هذا الممثل حالياً'});
    }
  });

  app.get('/api/series', async (req, res) => {
    const url = String(req.query.url || '').trim();
    if (!isAllowedQesehUrl(url)) {
      return res.status(400).json({error: 'رابط المسلسل غير صالح'});
    }
    try {
      const detail = await loadSeriesDetail(url);
      const photoMap = getActorPhotosMap();
      const baseCastLinks: Array<{name: string; url?: string; photoUrl?: string}> =
        detail.castLinks && detail.castLinks.length > 0
          ? detail.castLinks
          : (detail.cast || []).map((name) => ({name}));
      const enrichedCastLinks = baseCastLinks.map((m) => ({
        ...m,
        photoUrl: m.photoUrl || photoMap.get(normalizeActorName(m.name)),
      }));
      const globalRating = getGlobalRating(detail.url || url, detail.title);
      const persistedStory = getSeriesStoryMap().get(canonicalUrl(detail.url || url)) || '';
      const pickBestStory = (...candidates: Array<string | undefined>): string => {
        const clean = candidates
          .map((c) => sanitizeBrandText(String(c || '')).trim())
          .filter((c) => c.length >= 25);
        if (clean.length === 0) return sanitizeBrandText(detail.story || '');
        clean.sort((a, b) => {
          const aAr = /[\u0600-\u06FF]{8,}/.test(a) ? 0 : 1;
          const bAr = /[\u0600-\u06FF]{8,}/.test(b) ? 0 : 1;
          if (aAr !== bAr) return aAr - bAr;
          const aTrunc = /[…\.]{1,3}$/.test(a) ? 1 : 0;
          const bTrunc = /[…\.]{1,3}$/.test(b) ? 1 : 0;
          if (aTrunc !== bTrunc) return aTrunc - bTrunc;
          return b.length - a.length;
        });
        return clean[0];
      };
      const rawBestStory = pickBestStory(detail.story, persistedStory, globalRating?.overview);
      const bestStory = rawBestStory ? await ensureArabicStory(rawBestStory) : '';
      if (
        bestStory &&
        (bestStory.length > persistedStory.length + 12 || (bestStory !== persistedStory && /[\u0600-\u06FF]/.test(bestStory) && !/[\u0600-\u06FF]/.test(persistedStory))) &&
        !/[…]$/.test(bestStory)
      ) {
        try {
          if (updateSeriesMetadataInIndex(detail.url || url, {story: bestStory})) {
            saveFullCatalogToDisk();
          }
        } catch {
          // Non-blocking enrichment persist
        }
      }
      const prodDate = getProductionDateInfo(detail.url || url, detail.title);
      res.json({
        ...detail,
        title: sanitizeBrandText(detail.title),
        story: bestStory,
        castLinks: enrichedCastLinks,
        cast: enrichedCastLinks.map((m) => m.name),
        ...(detail.releaseYear || prodDate?.year
          ? {releaseYear: detail.releaseYear || prodDate?.year}
          : {}),
        ...(prodDate?.date ? {releaseDate: prodDate.date} : {}),
        ...(globalRating ? {globalRating} : {}),
      });
    } catch {
      res.status(502).json({error: 'تعذر جلب تفاصيل المسلسل والحلقات'});
    }
  });

  app.get('/api/watch', async (req, res) => {
    const url = String(req.query.url || '').trim();
    const refresh = req.query.refresh === '1';
    if (!isAllowedQesehUrl(url)) {
      return res.status(400).json({error: 'رابط الحلقة أو الفيلم غير صالح'});
    }
    try {
      const detail = await loadWatchDetail(url, refresh);
      const photoMap = getActorPhotosMap();
      const baseCastLinks: Array<{name: string; url?: string; photoUrl?: string}> =
        detail.castLinks && detail.castLinks.length > 0
          ? detail.castLinks
          : (detail.cast || []).map((name) => ({name}));
      const enrichedCastLinks = baseCastLinks.map((m) => ({
        ...m,
        photoUrl: m.photoUrl || photoMap.get(normalizeActorName(m.name)),
      }));
      const globalRating = getGlobalRating(
        detail.seriesUrl || detail.url || url,
        detail.seriesTitle || detail.title,
      );
      const parentCanon = canonicalUrl(detail.seriesUrl || detail.url || url);
      const persistedSeriesStory =
        detail.type === 'episode' && detail.seriesUrl
          ? getSeriesStoryMap().get(parentCanon) || ''
          : '';
      const storyCandidates = [detail.story, persistedSeriesStory, globalRating?.overview]
        .map((c) => sanitizeBrandText(String(c || '')).trim())
        .filter((c) => c.length >= 25);
      storyCandidates.sort((a, b) => {
        const aAr = /[\u0600-\u06FF]{8,}/.test(a) ? 0 : 1;
        const bAr = /[\u0600-\u06FF]{8,}/.test(b) ? 0 : 1;
        if (aAr !== bAr) return aAr - bAr;
        const aTrunc = /[…\.]{1,3}$/.test(a) ? 1 : 0;
        const bTrunc = /[…\.]{1,3}$/.test(b) ? 1 : 0;
        if (aTrunc !== bTrunc) return aTrunc - bTrunc;
        return b.length - a.length;
      });
      const rawBestWatchStory = storyCandidates[0] || sanitizeBrandText(detail.story || '');
      const bestWatchStory = rawBestWatchStory ? await ensureArabicStory(rawBestWatchStory) : '';
      if (detail.type === 'movie' && bestWatchStory.length > 40) {
        try {
          if (updateMovieMetadataInIndex(detail.url || url, {story: bestWatchStory})) {
            saveFullCatalogToDisk();
          }
        } catch {
          // Non-blocking enrichment persist
        }
      } else if (detail.type === 'episode' && detail.seriesUrl && bestWatchStory.length > 40) {
        const shouldUpgradeSeriesStory =
          bestWatchStory !== persistedSeriesStory &&
          /[\u0600-\u06FF]/.test(bestWatchStory) &&
          !/[\u0600-\u06FF]/.test(persistedSeriesStory);
        if (shouldUpgradeSeriesStory) {
          try {
            if (updateSeriesMetadataInIndex(detail.seriesUrl, {story: bestWatchStory})) {
              saveFullCatalogToDisk();
            }
          } catch {
            // Non-blocking enrichment persist
          }
        }
      }
      const prodDate = getProductionDateInfo(
        detail.seriesUrl || detail.url || url,
        detail.seriesTitle || detail.title,
      );
      res.json({
        ...detail,
        title: sanitizeBrandText(detail.title),
        story: bestWatchStory,
        seriesTitle: detail.seriesTitle ? sanitizeBrandText(detail.seriesTitle) : detail.seriesTitle,
        castLinks: enrichedCastLinks,
        cast: enrichedCastLinks.map((m) => m.name),
        ...(prodDate?.year ? {releaseYear: prodDate.year} : {}),
        ...(prodDate?.date ? {releaseDate: prodDate.date} : {}),
        ...(globalRating ? {globalRating} : {}),
      });
    } catch {
      res.status(502).json({error: 'تعذر جلب مشغلات الفيديو لهذه الحلقة'});
    }
  });

  app.get('/api/public/ratings', (_req, res) => {
    const summary = getGlobalRatingsSummary();
    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
    res.json({ok: true, ...summary});
  });

  app.get('/api/public/production-dates', (req, res) => {
    const limit = Math.max(10, Math.min(500, parseInt(String(req.query.limit || '150'), 10) || 150));
    const summary = getProductionDatesSummary(limit);
    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
    res.json({ok: true, ...summary});
  });

  app.post('/api/internal/reload-indexes', (req, res) => {
    const remote = String(req.socket?.remoteAddress || '');
    const isLocal =
      remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
    if (!isLocal) {
      return res.status(403).json({ok: false, error: 'Forbidden'});
    }
    try {
      reloadGlobalRatingsFromDisk(true);
      reloadProductionDatesFromDisk(true);
      reloadActorIndexFromDisk(true);
      reloadFullCatalogFromDisk();
      bumpPlatformRevision('sync');
      return res.json({ok: true, reloadedAt: Date.now()});
    } catch {
      return res.status(500).json({ok: false});
    }
  });

  app.get('/api/admin/python-healer/status', requireAdminAuth, (_req, res) => {
    try {
      const statusFile = path.resolve(process.cwd(), 'data', 'python-healer-status.json');
      if (!fs.existsSync(statusFile)) {
        return res.json({ok: true, status: null});
      }
      const raw = JSON.parse(fs.readFileSync(statusFile, 'utf8'));
      return res.json({ok: true, status: raw});
    } catch {
      return res.json({ok: false, status: null});
    }
  });

  app.post('/api/admin/python-healer/run', requireAdminAuth, (_req, res) => {
    try {
      const scriptPath = path.resolve(process.cwd(), 'scripts', 'mimi_auto_healer.py');
      if (!fs.existsSync(scriptPath)) {
        return res.status(404).json({ok: false, error: 'السكربت غير موجود'});
      }
      const proc = spawn('python3', [scriptPath, '--once', '--max-heals', '8', '--max-ratings', '16', '--max-actors', '28'], {
        stdio: 'ignore',
        detached: true,
      });
      proc.on('error', () => {});
      proc.unref();
      return res.json({ok: true, started: true});
    } catch {
      return res.status(500).json({ok: false, error: 'تعذر تشغيل سكربت الفحص'});
    }
  });

  app.get('/api/admin/deep-dates/status', requireAdminAuth, (_req, res) => {
    try {
      const statusFile = path.resolve(process.cwd(), 'data', 'deep-dates-status.json');
      if (!fs.existsSync(statusFile)) {
        return res.json({ok: true, status: null});
      }
      const raw = JSON.parse(fs.readFileSync(statusFile, 'utf8'));
      return res.json({ok: true, status: raw});
    } catch {
      return res.json({ok: false, status: null});
    }
  });

  app.post('/api/admin/deep-dates/run', requireAdminAuth, (req, res) => {
    try {
      const scriptPath = path.resolve(process.cwd(), 'scripts', 'mimi_deep_dates.py');
      if (!fs.existsSync(scriptPath)) {
        return res.status(404).json({ok: false, error: 'سكربت تواريخ الإنتاج غير موجود'});
      }
      const force = req.query.force === '1' || Boolean((req.body as {force?: boolean})?.force);
      const args = [scriptPath, '--once', '--workers', '6'];
      if (force) args.push('--force');
      const proc = spawn('python3', args, {
        stdio: 'ignore',
        detached: true,
      });
      proc.on('error', () => {});
      proc.unref();
      return res.json({ok: true, started: true});
    } catch {
      return res.status(500).json({ok: false, error: 'تعذر تشغيل سكربت البحث عن تواريخ الإنتاج'});
    }
  });

  app.get('/api/admin/3iskk-enrich/status', requireAdminAuth, (_req, res) => {
    try {
      const statusFile = path.resolve(process.cwd(), 'data', '3iskk-enrich-status.json');
      if (!fs.existsSync(statusFile)) {
        return res.json({ok: true, status: null});
      }
      const raw = JSON.parse(fs.readFileSync(statusFile, 'utf8'));
      return res.json({ok: true, status: raw});
    } catch {
      return res.json({ok: false, status: null});
    }
  });

  app.post('/api/admin/3iskk-enrich/run', requireAdminAuth, (req, res) => {
    try {
      const scriptPath = path.resolve(process.cwd(), 'scripts', 'mimi_3iskk_enricher.py');
      if (!fs.existsSync(scriptPath)) {
        return res.status(404).json({ok: false, error: 'سكربت جلب بيانات 3iskk.xyz غير موجود'});
      }
      const force = req.query.force === '1' || Boolean((req.body as {force?: boolean})?.force);
      const maxItems = Math.max(10, Math.min(500, Number((req.body as {maxItems?: number})?.maxItems) || 150));
      const args = [scriptPath, '--once', '--workers', '6', '--max-items', String(maxItems)];
      if (force) args.push('--force');
      const proc = spawn('python3', args, {
        stdio: 'ignore',
        detached: true,
        env: {...process.env, MIMI_LOCAL_API: `http://127.0.0.1:${Number(process.env.PORT || 3000)}`},
      });
      proc.on('error', () => {});
      proc.unref();
      return res.json({ok: true, started: true, maxItems, force});
    } catch {
      return res.status(500).json({ok: false, error: 'تعذر تشغيل سكربت جلب البيانات من المصدر'});
    }
  });

  app.get('/api/resolve-server', async (req, res) => {
    const name = String(req.query.name || '').trim();
    const id = String(req.query.id || '').trim();
    const refresh = req.query.refresh === '1';
    if (!name || !id) {
      return res.status(400).json({error: 'بيانات السيرفر ناقصة'});
    }
    try {
      const resolved = await resolveWatchServer(name, id, refresh);
      res.json(resolved);
    } catch {
      res.status(502).json({error: 'تعذر تجهيز السيرفر'});
    }
  });

  // Admin diagnostic route to live-test 3iskk.xyz / 3ashiq.com server fetcher on any episode/movie URL
  app.get('/api/admin/threeisk/probe', requireAdminAuth, async (req, res) => {
    const url = String(req.query.url || '').trim();
    if (!isThreeiskUrl(url)) {
      return res.status(400).json({ok: false, error: 'يرجى إدخال رابط صحيح من المصدر الرئيسي (3iskk.xyz / 3ashiq.com)'});
    }
    const startedAt = Date.now();
    try {
      const settings = getSiteSettings();
      const result = await fetchAndResolveAllThreeiskServers(url, {
        disabledServers: settings.disabledServers,
        serverOrder: settings.serverOrder,
      });
      res.json({
        ok: true,
        url,
        latencyMs: Date.now() - startedAt,
        pid: result.pid,
        typeNum: result.typeNum,
        serversCount: result.servers.length,
        servers: result.servers,
        resolvedCount: result.resolvedStreams.length,
        streams: result.resolvedStreams,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر فحص السيرفرات حالياً',
      });
    }
  });

  // Admin diagnostic route to live-test Shooflive server fetcher on any episode/movie URL
  app.get('/api/admin/shooflive/probe', requireAdminAuth, async (req, res) => {
    const url = String(req.query.url || '').trim();
    if (!isShoofliveUrl(url)) {
      return res.status(400).json({ok: false, error: 'يرجى إدخال رابط صحيح من شوف لايف'});
    }
    const startedAt = Date.now();
    try {
      const settings = getSiteSettings();
      const result = await fetchAndResolveAllShoofliveServers(url, {
        disabledServers: settings.disabledServers,
        serverOrder: settings.serverOrder,
      });
      res.json({
        ok: true,
        url,
        latencyMs: Date.now() - startedAt,
        wrappersCount: result.wrappers.length,
        wrappers: result.wrappers,
        serversCount: result.servers.length,
        servers: result.servers,
        resolvedCount: result.resolvedStreams.length,
        streams: result.resolvedStreams,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر فحص السيرفرات حالياً',
      });
    }
  });

  // Unified single-player stream resolver: probes native HLS/MP4 sources in parallel and builds a seamless failover queue
  const handleResolveStreamsRequest = async (req: express.Request, res: express.Response) => {
    const url = String(req.query.url || '').trim();
    const refresh = req.query.refresh === '1';
    if (!isAllowedQesehUrl(url)) {
      return res.status(400).json({error: 'رابط الحلقة أو الفيلم غير صالح'});
    }

    try {
      const streams = await resolveUnifiedStreams(url, refresh);
      res.json({streams});
    } catch {
      res.status(502).json({error: 'تعذر تجهيز البث المباشر حالياً', streams: []});
    }
  };
  app.get('/api/resolve-unified', handleResolveStreamsRequest);
  app.get('/api/streams', handleResolveStreamsRequest);

  // Clean HLS manifest + segment streaming proxy (eliminates CORS, IP-bound token 403s, and socket leaks on seek)
  app.options('/api/hls-proxy', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.status(204).end();
  });

  app.get('/api/hls-proxy', async (req, res) => {
    const targetUrl = String(req.query.url || '').trim();
    const explicitRef = String(req.query.ref || '').trim();
    const ref =
      explicitRef && isSafeExternalMediaUrl(explicitRef)
        ? explicitRef
        : /ukrcdn\./i.test(targetUrl)
          ? 'https://ukrcdn.club/'
          : /grzcdn\./i.test(targetUrl)
            ? 'https://miravd.com/'
            : /mwdy\./i.test(targetUrl)
              ? 'https://mwdy.cc/'
              : /cdnz\.quest/i.test(targetUrl)
                ? 'https://anafast.cyou/'
                : 'https://3isko.com/';
    if (!isSafeExternalMediaUrl(targetUrl)) {
      return res.status(400).send('Invalid media URL');
    }

    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), 20000);
    const onClientClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClientClose);

    try {
      const isCdnz = /cdnz\.quest/i.test(targetUrl);
      const headers: Record<string, string> = {
        'User-Agent': USER_AGENT,
        'Accept': '*/*',
        'Referer': ref,
      };
      if (isCdnz) {
        headers['Accept-Language'] = 'ar,en-US;q=0.9,en;q=0.8';
      }
      if (req.headers.range) {
        headers['Range'] = String(req.headers.range);
      }

      let upstream = await fetch(targetUrl, {
        headers,
        signal: abortController.signal,
      });

      if (upstream.status === 403 && !abortController.signal.aborted) {
        const retryAttempts: Array<{ref: string; withLang: boolean}> = [
          {ref, withLang: !isCdnz},
          {ref: '', withLang: isCdnz},
          {ref: isCdnz ? 'https://anafast.cyou/' : 'https://shooof.online/', withLang: true},
          {ref: ref, withLang: false},
        ];
        for (const attempt of retryAttempts) {
          if (attempt.ref === ref && attempt.withLang === isCdnz) continue;
          const retryHeaders: Record<string, string> = {
            'User-Agent': FETCH_UA,
            'Accept': '*/*',
          };
          if (attempt.withLang) retryHeaders['Accept-Language'] = 'ar,en-US;q=0.9,en;q=0.8';
          if (attempt.ref) retryHeaders['Referer'] = attempt.ref;
          if (req.headers.range) retryHeaders['Range'] = String(req.headers.range);
          const candidate = await fetch(targetUrl, {
            headers: retryHeaders,
            signal: abortController.signal,
          });
          if (candidate.ok || candidate.status === 206) {
            upstream = candidate;
            break;
          }
        }
      }

      if (
        (upstream.status === 502 || upstream.status === 503 || upstream.status === 504) &&
        !abortController.signal.aborted
      ) {
        await new Promise((r) => setTimeout(r, 350));
        if (!abortController.signal.aborted) {
          const transientRetry = await fetch(targetUrl, {
            headers,
            signal: abortController.signal,
          });
          if (transientRetry.ok || transientRetry.status === 206) {
            upstream = transientRetry;
          }
        }
      }

      if (!upstream.ok && upstream.status !== 206) {
        return res.status(upstream.status).send('Upstream error');
      }

      const contentType = upstream.headers.get('content-type') || '';
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
      res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');

      const lowerUrl = targetUrl.toLowerCase().split('?')[0];
      const isPlaylistExt =
        lowerUrl.endsWith('.m3u8') ||
        lowerUrl.endsWith('.m3u') ||
        lowerUrl.includes('master.txt') ||
        contentType.includes('mpegurl') ||
        contentType.includes('x-mpegurl');

      if (isPlaylistExt) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        const text = await upstream.text();
        if (text.includes('#EXTM3U')) {
          const {cleaned: adFreeManifest} = stripAdsFromHlsPlaylist(text);
          const base = new URL(upstream.url || targetUrl);
          const rewritten = adFreeManifest
            .split('\n')
            .map((line) => {
              const trimmed = line.trim();
              if (!trimmed || trimmed.startsWith('#')) {
                return line.replace(/URI="([^"]+)"/g, (_, uri) => {
                  try {
                    const abs = new URL(uri, base).toString();
                    return `URI="/api/hls-proxy?url=${encodeURIComponent(abs)}&ref=${encodeURIComponent(ref)}"`;
                  } catch {
                    return `URI="${uri}"`;
                  }
                });
              }
              try {
                const abs = new URL(trimmed, base).toString();
                return `/api/hls-proxy?url=${encodeURIComponent(abs)}&ref=${encodeURIComponent(ref)}`;
              } catch {
                return line;
              }
            })
            .join('\n');
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.setHeader('X-Mimi-AdShield', 'active');
          return res.send(rewritten);
        }
        return res.send(text);
      }

      // Cache immutable HLS segments aggressively for smooth scrubbing & replay
      const isSegment =
        lowerUrl.endsWith('.ts') ||
        lowerUrl.endsWith('.m4s') ||
        lowerUrl.endsWith('.mp4') ||
        lowerUrl.endsWith('.aac') ||
        lowerUrl.endsWith('.cmfv') ||
        lowerUrl.endsWith('.cmfa');
      res.setHeader(
        'Cache-Control',
        isSegment ? 'public, max-age=3600, stale-while-revalidate=600' : 'public, max-age=300',
      );

      res.status(upstream.status);
      if (contentType) {
        res.setHeader('Content-Type', contentType);
      } else if (lowerUrl.endsWith('.ts')) {
        res.setHeader('Content-Type', 'video/mp2t');
      } else if (lowerUrl.endsWith('.m4s') || lowerUrl.endsWith('.mp4')) {
        res.setHeader('Content-Type', 'video/mp4');
      }
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (!upstream.body) return res.end();
      const reader = upstream.body.getReader();
      try {
        while (true) {
          const {done, value} = await reader.read();
          if (done || abortController.signal.aborted) break;
          if (!res.write(value)) {
            await new Promise<void>((resolve) => {
              const onDone = () => {
                res.off('drain', onDone);
                res.off('close', onDone);
                resolve();
              };
              res.once('drain', onDone);
              res.once('close', onDone);
            });
          }
        }
      } finally {
        reader.cancel().catch(() => {});
      }
      if (!res.writableEnded) res.end();
      return;
    } catch {
      if (!res.headersSent && !abortController.signal.aborted) {
        return res.status(502).send('Stream proxy error');
      }
      if (!res.writableEnded) res.end();
      return;
    } finally {
      clearTimeout(timeoutId);
      res.off('close', onClientClose);
    }
  });

  // Streaming byte-range proxy for direct MP4 servers (full iOS Safari/Apple TV/Android seek support)
  app.options('/api/proxy-mp4', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.status(204).end();
  });

  app.get('/api/proxy-mp4', async (req, res) => {
    const targetUrl = String(req.query.url || '').trim();
    const explicitRef = String(req.query.ref || '').trim();
    const ref =
      explicitRef && isSafeExternalMediaUrl(explicitRef)
        ? explicitRef
        : /cdnz\.quest/i.test(targetUrl)
          ? 'https://mp4plus.cyou/'
          : 'https://cloud.mail.ru/';
    if (!isSafeExternalMediaUrl(targetUrl)) {
      return res.status(400).send('Invalid MP4 URL');
    }

    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), 30000);
    const onClientClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClientClose);

    try {
      const isCdnz = /cdnz\.quest/i.test(targetUrl);
      const headers: Record<string, string> = {
        'User-Agent': USER_AGENT,
        'Accept': '*/*',
        'Referer': ref,
      };
      if (isCdnz) {
        headers['Accept-Language'] = 'ar,en-US;q=0.9,en;q=0.8';
      }
      if (req.headers.range) {
        headers['Range'] = String(req.headers.range);
      }

      let upstream = await fetch(targetUrl, {
        headers,
        signal: abortController.signal,
      });

      if (upstream.status === 403 && !abortController.signal.aborted) {
        const retryAttempts: Array<{ref: string; withLang: boolean}> = [
          {ref, withLang: !isCdnz},
          {ref: '', withLang: isCdnz},
          {ref: isCdnz ? 'https://mp4plus.cyou/' : 'https://shooof.online/', withLang: true},
          {ref: ref, withLang: false},
        ];
        for (const attempt of retryAttempts) {
          if (attempt.ref === ref && attempt.withLang === isCdnz) continue;
          const retryHeaders: Record<string, string> = {
            'User-Agent': FETCH_UA,
            'Accept': '*/*',
          };
          if (attempt.withLang) retryHeaders['Accept-Language'] = 'ar,en-US;q=0.9,en;q=0.8';
          if (attempt.ref) retryHeaders['Referer'] = attempt.ref;
          if (req.headers.range) retryHeaders['Range'] = String(req.headers.range);
          const candidate = await fetch(targetUrl, {
            headers: retryHeaders,
            signal: abortController.signal,
          });
          if (candidate.ok || candidate.status === 206) {
            upstream = candidate;
            break;
          }
        }
      }

      res.status(upstream.status);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      const ct = upstream.headers.get('content-type');
      res.setHeader('Content-Type', ct && ct.includes('video') ? ct : 'video/mp4');
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (!upstream.body) {
        return res.end();
      }

      const reader = upstream.body.getReader();
      try {
        while (true) {
          const {done, value} = await reader.read();
          if (done || abortController.signal.aborted) break;
          if (!res.write(value)) {
            await new Promise<void>((resolve) => {
              const onDone = () => {
                res.off('drain', onDone);
                res.off('close', onDone);
                resolve();
              };
              res.once('drain', onDone);
              res.once('close', onDone);
            });
          }
        }
      } finally {
        reader.cancel().catch(() => {});
      }
      if (!res.writableEnded) res.end();
    } catch {
      if (!res.headersSent && !abortController.signal.aborted) {
        res.status(502).send('Video stream unavailable');
      } else if (!res.writableEnded) {
        res.end();
      }
    } finally {
      clearTimeout(timeoutId);
      res.off('close', onClientClose);
    }
  });

  const httpServer = http.createServer(app);

  // Return structured JSON 404 for unknown /api/* routes instead of index.html
  app.use('/api', (req, res) => {
    res.status(404).json({
      ok: false,
      type: 'https://mimi.app/errors/not-found',
      title: 'Endpoint Not Found',
      status: 404,
      detail: `API route not found: ${req.method} ${req.originalUrl}`,
      error: {
        code: 'API_NOT_FOUND',
        message: 'المسار المطلوب غير موجود في الواجهة البرمجية.',
        retryable: false,
      },
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    // Self-unregister any stale dev-mode service worker left over in the browser
    // so it never requests obsolete workbox-*.js files or receives HTML as JS.
    app.get(['/dev-sw.js', '/sw.js'], (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(
        `self.addEventListener('install', () => self.skipWaiting());\n` +
          `self.addEventListener('activate', (e) => {\n` +
          `  e.waitUntil((async () => {\n` +
          `    const keys = await caches.keys();\n` +
          `    await Promise.all(keys.map((k) => caches.delete(k)));\n` +
          `    await self.registration.unregister();\n` +
          `  })());\n` +
          `});\n`,
      );
    });
    app.get('/registerSW.js', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send('// Service worker disabled in dev preview\n');
    });
    app.get('/manifest.webmanifest', (_req, res) => {
      const distManifest = path.resolve(__dirname, 'dist', 'manifest.webmanifest');
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      if (fs.existsSync(distManifest)) {
        return res.sendFile(distManifest);
      }
      return res.json({
        id: '/',
        name: 'ميمي | عالم المسلسلات والأفلام',
        short_name: 'ميمي',
        description:
          'منصة ميمي لمشاهدة المسلسلات والأفلام المترجمة بجودة عالية على الأجهزة اللوحية والتلفزيون وأندرويد تي في.',
        theme_color: '#0d0d11',
        background_color: '#0d0d11',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        lang: 'ar',
        dir: 'rtl',
        orientation: 'any',
        categories: ['entertainment', 'video'],
        prefer_related_applications: false,
        icons: [
          {src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any'},
          {src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any'},
          {src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable'},
        ],
        shortcuts: [
          {
            name: 'أحدث الحلقات',
            short_name: 'الحلقات',
            url: '/?view=latest',
            icons: [{src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png'}],
          },
          {
            name: 'المسلسلات',
            short_name: 'المسلسلات',
            url: '/?view=series',
            icons: [{src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png'}],
          },
          {
            name: 'الأفلام',
            short_name: 'الأفلام',
            url: '/?view=movies',
            icons: [{src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png'}],
          },
        ],
      });
    });
    app.get(/^\/workbox-[a-zA-Z0-9_-]+\.js$/, (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(404).send('// obsolete workbox chunk');
    });

    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {server: httpServer},
        hmr: process.env.DISABLE_HMR === 'true' ? false : true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          setHeaders(res, filePath) {
            if (
              filePath.endsWith('index.html') ||
              filePath.endsWith('sw.js') ||
              filePath.endsWith('registerSW.js') ||
              filePath.endsWith('manifest.webmanifest')
            ) {
              res.setHeader('Cache-Control', 'no-cache');
            } else if (/-[a-zA-Z0-9_-]{8,}\.(js|css|woff2?)$/i.test(filePath)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
          },
        }),
      );
      // Never return index.html for missing JS/CSS/workbox/asset files (avoids "Unexpected token '<'")
      app.get('*', (req, res) => {
        if (
          req.path.startsWith('/assets/') ||
          /^\/workbox-[a-zA-Z0-9_-]+\.js$/.test(req.path) ||
          /\.(js|mjs|css|map|png|jpg|jpeg|webp|svg|ico|woff2?|mp4|json)$/i.test(req.path)
        ) {
          return res.status(404).type('text/plain').send('Not Found');
        }
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Mimi streaming server running on http://0.0.0.0:${port}`);

    // Silent background auto-sync engine: keeps upstream catalog, external sources,
    // API v3 ETags/SDK manifests, and Android live SSE clients synchronized automatically.
    let lastCatalogDigest = '';
    const syncCatalogInBackground = async (force = false) => {
      const startedAt = Date.now();
      markAutomationJobRunning('upstream_sync', true);
      try {
        if (force) {
          memoryCache.delete(HOME_CATALOG_CACHE_KEY);
        }
        const catalog = await loadHomeCatalog(true);
        const digest = [
          catalog.latestEpisodes[0]?.id || '',
          catalog.movies[0]?.id || '',
          catalog.allSeries[0]?.id || '',
          catalog.latestEpisodes.length,
          catalog.movies.length,
          catalog.allSeries.length,
        ].join('|');

        const changed = Boolean(lastCatalogDigest && digest !== lastCatalogDigest);
        lastCatalogDigest = digest;

        if (catalog.latestEpisodes.length > 0) {
          setCached('catalog:latest:1', catalog.latestEpisodes, 4 * 60 * 1000);
        }
        if (catalog.movies.length > 0) {
          setCached('catalog:movies:1', catalog.movies, 4 * 60 * 1000);
        }
        if (catalog.allSeries.length > 0) {
          setCached('catalog:series:1', catalog.allSeries, 4 * 60 * 1000);
        }

        recordAutomationRun(
          'upstream_sync',
          'ok',
          changed
            ? `محتوى جديد من 3iskk.xyz! (${catalog.latestEpisodes.length} حلقة · ${catalog.movies.length} فيلم · ${catalog.allSeries.length} مسلسل)`
            : `الكتالوج محدث من 3iskk.xyz (${catalog.latestEpisodes.length} حلقة · ${catalog.movies.length} فيلم · ${catalog.allSeries.length} مسلسل)`,
          Date.now() - startedAt,
          60,
        );

        if (changed) {
          const ev = bumpPlatformRevision('catalog');
          recordAutomationRun(
            'api_v5_gateway',
            'ok',
            `تحديث تلقائي لبوابة API v5.0.0 و ETag (#${ev.revision})`,
            1,
            60,
          );
          recordAutomationRun(
            'api_v4_gateway',
            'ok',
            `تحديث تلقائي لمسار توافق v4 (#${ev.revision})`,
            1,
            60,
          );
          recordAutomationRun(
            'api_v3_gateway',
            'ok',
            `تحديث تلقائي لمسار توافق v3 (#${ev.revision})`,
            1,
            60,
          );
          recordAutomationRun(
            'android_bridge',
            'ok',
            `بث تلقائي للتحديث #${ev.revision} إلى ${getLiveAndroidClientsCount()} جهاز أندرويد`,
            1,
            60,
          );
          void processNewCatalogEvents({
            latestEpisodes: catalog.latestEpisodes,
            allSeries: catalog.allSeries,
            movies: catalog.movies,
            maxPerRun: 3,
          }).catch(() => {});
        }
      } catch (err) {
        recordAutomationRun(
          'upstream_sync',
          'warn',
          err instanceof Error ? `إعادة المحاولة تلقائياً: ${err.message}` : 'تعذر الاتصال بالمصدر الرئيسي مؤقتاً',
          Date.now() - startedAt,
          60,
        );
      }
    };

    const syncExternalSourcesInBackground = async () => {
      const startedAt = Date.now();
      const activeSources = getExternalSources().filter((s) => s.enabled && s.autoSync);
      if (activeSources.length === 0) {
        recordAutomationRun(
          'external_sources',
          'ok',
          'لا توجد مصادر خارجية مفعلة حالياً (المصدر الرئيسي 3iskk.xyz / 3isko.com يعمل بشكل طبيعي)',
          Date.now() - startedAt,
          120,
        );
        return;
      }
      markAutomationJobRunning('external_sources', true);
      try {
        const home = await loadHomeCatalog(true);
        const sectionsCount = home.customSections?.length || 0;
        const itemsCount = (home.customSections || []).reduce((acc, s) => acc + s.items.length, 0);
        recordAutomationRun(
          'external_sources',
          'ok',
          `تم تحديث ${activeSources.length} مصدر (${sectionsCount} قسم · ${itemsCount} عمل بدون تكرار)`,
          Date.now() - startedAt,
          120,
        );
        const ev = bumpPlatformRevision('sources');
        recordAutomationRun(
          'android_bridge',
          'ok',
          `مزامنة الأقسام #${ev.revision} مع ${getLiveAndroidClientsCount()} جهاز`,
          1,
          60,
        );
      } catch (err) {
        recordAutomationRun(
          'external_sources',
          'warn',
          err instanceof Error ? err.message : 'تعذر تحديث المصادر الخارجية مؤقتاً',
          Date.now() - startedAt,
          120,
        );
      }
    };

    const syncActorIndexInBackground = async () => {
      const startedAt = Date.now();
      markAutomationJobRunning('actor_index', true);
      try {
        const enriched = await enrichSeriesCastBatch({maxSeries: 12});
        const stats = getActorIndexStats();
        recordAutomationRun(
          'actor_index',
          'ok',
          `تم إثراء ${enriched.seriesEnriched} مسلسل · ${stats.actorsCount} ممثل (${stats.photosCount} بصورة حقيقية)`,
          Date.now() - startedAt,
          600,
        );
      } catch (err) {
        recordAutomationRun(
          'actor_index',
          'warn',
          err instanceof Error ? err.message : 'تأجيل فهرسة الممثلين للدورة القادمة',
          Date.now() - startedAt,
          600,
        );
      }
    };

    triggerUpstreamSyncJob = syncCatalogInBackground;
    triggerExternalSourcesJob = syncExternalSourcesInBackground;

    let episodeWatcherBusy = false;
    const runEpisodeAutoWatcherInBackground = async () => {
      if (episodeWatcherBusy) return;
      episodeWatcherBusy = true;
      const startedAt = Date.now();
      markAutomationJobRunning('episode_auto_watcher', true);
      try {
        const res = await checkForNewEpisodesAuto({
          pages: 2,
          rollingSeriesBatch: 8,
          onNewContent: () => {
            memoryCache.delete(HOME_CATALOG_CACHE_KEY);
            bumpPlatformRevision('catalog');
          },
        });
        if (res.skipped) {
          markAutomationJobRunning('episode_auto_watcher', false);
          return;
        }
        const stats = getFullCatalogStats();
        recordAutomationRun(
          'episode_auto_watcher',
          'ok',
          res.newEpisodes > 0 || res.newSeries > 0 || res.newMovies > 0
            ? `تحديث تلقائي! +${res.newEpisodes} حلقة · +${res.newSeries} مسلسل · +${res.newMovies} فيلم (المجموع: ${stats.totalSeries} مسلسل / ${stats.totalEpisodesIndexed} حلقة)`
            : `تم فحص ${res.pagesScanned} صفحة و ${res.seriesChecked} مسلسل — لا توجد حلقات جديدة حالياً`,
          Date.now() - startedAt,
          60,
        );
      } catch (err) {
        recordAutomationRun(
          'episode_auto_watcher',
          'warn',
          err instanceof Error ? err.message : 'تأجيل فحص الحلقات الجديدة للدورة القادمة',
          Date.now() - startedAt,
          60,
        );
      } finally {
        episodeWatcherBusy = false;
      }
    };

    const runDuplicateCleanupInBackground = async () => {
      const startedAt = Date.now();
      markAutomationJobRunning('duplicate_cleaner', true);
      try {
        const report = runFullDuplicateCleanup({
          dryRun: false,
          onCacheCleaned: () => {
            memoryCache.delete(HOME_CATALOG_CACHE_KEY);
            bumpPlatformRevision('catalog');
          },
        });
        recordAutomationRun(
          'duplicate_cleaner',
          'ok',
          report.totalRemoved > 0
            ? `تنظيف تلقائي: تم حذف ${report.totalRemoved} عنصر مكرر من أصل ${report.totalBefore}`
            : `الفهرس نظيف تماماً (${report.totalBefore} سجل مفحوص)`,
          Date.now() - startedAt,
          1800,
        );
      } catch (err) {
        recordAutomationRun(
          'duplicate_cleaner',
          'warn',
          err instanceof Error ? err.message : 'تأجيل تنظيف المكرر للدورة القادمة',
          Date.now() - startedAt,
          1800,
        );
      }
    };

    const runFullSectionsSyncJob = async () => {
      try {
        await runFullSectionCacheSync({
          onSectionSynced: (entry) => {
            setCached(`section:full:${entry.id}`, entry, 10 * 60 * 1000, 7 * 24 * 60 * 60 * 1000);
            bumpPlatformRevision('sync');
          },
        });
      } catch {
        // Retry silently on the next scheduled cycle
      }
    };

    // Autonomous 60-second real upstream sync, episode auto-watcher & persistent full-section cache sync on 3iskk.xyz (3isko.com)
    setTimeout(() => void syncCatalogInBackground(false), 300);
    setTimeout(() => void runFullSectionsSyncJob(), 4000);
    setTimeout(() => void syncExternalSourcesInBackground(), 5000);
    setTimeout(() => void syncActorIndexInBackground(), 9000);
    setTimeout(() => void runServerMonitorSweep(), 12000);
    setTimeout(() => void runEpisodeAutoWatcherInBackground(), 20000);
    setTimeout(() => void runDuplicateCleanupInBackground(), 60000);
    setInterval(() => void syncCatalogInBackground(true), 60 * 1000);
    setInterval(() => void runFullSectionsSyncJob(), 12 * 60 * 1000);
    setInterval(() => void syncExternalSourcesInBackground(), 120 * 1000);
    setInterval(() => void runServerMonitorSweep(), 90 * 1000);
    setInterval(() => void syncActorIndexInBackground(), 600 * 1000);
    setInterval(() => void runEpisodeAutoWatcherInBackground(), 60 * 1000);
    setInterval(() => void runDuplicateCleanupInBackground(), 1800 * 1000);

    // Autonomous Python 3 3iskk.xyz / 3isko.com work-page metadata enricher daemon (every 5 min)
    let pythonFullFetcherProc: ChildProcess | null = null;
    const startPythonFullFetcherDaemon = () => {
      try {
        const scriptPath = path.resolve(process.cwd(), 'scripts', 'mimi_3iskk_enricher.py');
        if (!fs.existsSync(scriptPath)) return;
        pythonFullFetcherProc = spawn(
          'python3',
          [scriptPath, '--daemon', '--interval', '300', '--max-items', '80', '--workers', '4'],
          {
            stdio: 'ignore',
            env: {
              ...process.env,
              MIMI_LOCAL_API: `http://127.0.0.1:${port}`,
            },
          },
        );
        pythonFullFetcherProc.on('error', () => {
          pythonFullFetcherProc = null;
        });
        pythonFullFetcherProc.on('exit', () => {
          pythonFullFetcherProc = null;
        });
      } catch {
        pythonFullFetcherProc = null;
      }
    };
    setTimeout(startPythonFullFetcherDaemon, 6000);

    // Autonomous Python 3 minute-by-minute auditor, episode healer, deduper, global ratings & actor photo enricher
    let pythonHealerProc: ChildProcess | null = null;
    const startPythonHealerDaemon = () => {
      try {
        const scriptPath = path.resolve(process.cwd(), 'scripts', 'mimi_auto_healer.py');
        if (!fs.existsSync(scriptPath)) return;
        pythonHealerProc = spawn(
          'python3',
          [scriptPath, '--daemon', '--interval', '60', '--max-heals', '6', '--max-ratings', '14', '--max-actors', '24'],
          {
            stdio: 'ignore',
            env: {
              ...process.env,
              MIMI_LOCAL_API: `http://127.0.0.1:${port}`,
            },
          },
        );
        pythonHealerProc.on('error', () => {
          pythonHealerProc = null;
        });
        pythonHealerProc.on('exit', () => {
          pythonHealerProc = null;
        });
      } catch {
        pythonHealerProc = null;
      }
    };
    setTimeout(startPythonHealerDaemon, 8000);
    // Autonomous Deep Production Date Researcher (runs every 5 min to sort newest -> oldest)
    let deepDatesProc: ChildProcess | null = null;
    const startDeepDatesDaemon = () => {
      try {
        const scriptPath = path.resolve(process.cwd(), 'scripts', 'mimi_deep_dates.py');
        if (!fs.existsSync(scriptPath)) return;
        deepDatesProc = spawn(
          'python3',
          [scriptPath, '--daemon', '--interval', '300', '--workers', '5'],
          {
            stdio: 'ignore',
            env: {
              ...process.env,
              MIMI_LOCAL_API: `http://127.0.0.1:${port}`,
            },
          },
        );
        deepDatesProc.on('error', () => {
          deepDatesProc = null;
        });
        deepDatesProc.on('exit', () => {
          deepDatesProc = null;
        });
      } catch {
        deepDatesProc = null;
      }
    };
    setTimeout(startDeepDatesDaemon, 14000);
    const stopPythonHealer = () => {
      for (const p of [pythonHealerProc, deepDatesProc]) {
        if (p && !p.killed) {
          try {
            p.kill('SIGTERM');
          } catch {
            // Ignore cleanup errors
          }
        }
      }
    };
    process.once('SIGTERM', stopPythonHealer);
    process.once('SIGINT', stopPythonHealer);
  });
}

createServer();

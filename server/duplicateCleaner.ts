import fs from 'fs';
import path from 'path';
import type {
  DuplicateBucketStats,
  DuplicateCleanupReport,
  DuplicateSampleEntry,
  HomeCatalog,
  MediaItem,
} from '../src/types.ts';
import {cleanActorIndexDuplicates} from './actorIndex.ts';
import {cleanAdminStoreDuplicates} from './adminStore.ts';
import {normalizeArabicTurkishTitle} from './externalSources.ts';
import {
  type IndexedSeriesRecord,
  getFullCatalogRef,
  saveFullCatalogToDisk,
} from './fullCatalogCrawler.ts';
import {groupEpisodesBySeason} from './seasonHelper.ts';
import {
  canonicalShoofliveUrl,
  extractEpisodeNumberFromAny,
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
const LAST_REPORT_PATH = path.join(DATA_DIR, 'last-dedupe-report.json');
const CATALOG_CACHE_PATH = path.join(DATA_DIR, 'catalog-cache-v4-shooflive.json');

function toWesternDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function extractSeasonToken(text: string): string {
  const norm = toWesternDigits(text).toLowerCase();
  const m = norm.match(/(?:season[-_\s]*|الموسم\s*|موسم\s*|\bs)(\d{1,2})\b/i);
  if (m) return `s${Number(m[1])}`;
  if (/الموسم\s*الثاني|الجزء\s*الثاني/.test(norm)) return 's2';
  if (/الموسم\s*الثالث|الجزء\s*الثالث/.test(norm)) return 's3';
  if (/الموسم\s*الرابع|الجزء\s*الرابع/.test(norm)) return 's4';
  if (/الموسم\s*الخامس|الجزء\s*الخامس/.test(norm)) return 's5';
  if (/الموسم\s*السادس|الجزء\s*السادس/.test(norm)) return 's6';
  return 's1';
}

function isDubbedContent(title: string, url: string): boolean {
  return /مدبلج|mudablij|mudblij|dubbed/i.test(`${title} ${url}`);
}

export function normalizeCanonicalUrlStrict(rawUrl: string): string {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('eilin://')) return rawUrl.trim().toLowerCase().replace(/\/+$/, '');
  try {
    const base = canonicalShoofliveUrl(rawUrl);
    const u = new URL(base);
    u.hash = '';
    for (const p of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'fbclid', 'gclid', 'ref']) {
      u.searchParams.delete(p);
    }
    return `https://${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/(?:servers|see)\/?$/i, '').replace(/\/+$/, '')}${u.search}`.toLowerCase();
  } catch {
    return rawUrl.trim().toLowerCase().replace(/\/(?:servers|see)\/?$/i, '').replace(/\/+$/, '');
  }
}

export function buildStrictDedupeKeys(item: MediaItem): Array<{key: string; reason: string}> {
  const keys: Array<{key: string; reason: string}> = [];
  const canonUrl = normalizeCanonicalUrlStrict(item.url || '');
  if (canonUrl) {
    keys.push({key: `url:${canonUrl}`, reason: 'تطابق الرابط الأساسي'});
  }

  const dubTag = isDubbedContent(item.title || '', item.url || '') ? 'dub' : 'sub';

  if (item.type === 'episode') {
    const slug = extractSeriesSlugFromEpisodeUrl(item.url || '');
    const epNum =
      item.episodeNumber?.replace(/\D+/g, '') ||
      extractEpisodeNumberFromAny(`${item.title || ''} ${item.url || ''}`);
    const seasonTok = extractSeasonToken(`${item.title || ''} ${item.url || ''}`);
    if (slug && epNum) {
      keys.push({
        key: `epstruct:${slug}#${seasonTok}#e${Number(epNum)}`,
        reason: 'تطابق المسلسل والموسم ورقم الحلقة',
      });
    } else {
      const normTitle = normalizeArabicTurkishTitle(item.title || '');
      if (normTitle.length >= 3 && epNum) {
        keys.push({
          key: `eptitle:${normTitle}#${dubTag}#${seasonTok}#e${Number(epNum)}`,
          reason: 'تطابق عنوان الحلقة ورقمها',
        });
      }
    }
  } else {
    const normTitle = normalizeArabicTurkishTitle(item.title || '');
    if (normTitle.length >= 3) {
      keys.push({
        key: `work:${item.type}:${dubTag}:${normTitle}`,
        reason: 'تطابق العنوان والنوع',
      });
    }
  }

  return keys;
}

function scoreMediaRichness(item: MediaItem): number {
  let score = 0;
  if (item.poster) score += 20;
  if (item.widePoster) score += 8;
  if (item.description && item.description.length > 20) score += 10;
  if (item.badge) score += 4;
  if (item.episodeNumber) score += 5;
  if (item.isCustom) score += 30;
  if (/^https:\/\/shooflive\.vip\//i.test(item.url || '')) score += 15;
  if ((item.title || '').length > 5 && (item.title || '').length < 120) score += 3;
  return score;
}

function mergeMediaItem(survivor: MediaItem, dup: MediaItem): MediaItem {
  return {
    ...survivor,
    poster: survivor.poster || dup.poster,
    widePoster: survivor.widePoster || dup.widePoster,
    description:
      (survivor.description && survivor.description.length >= (dup.description?.length || 0)
        ? survivor.description
        : dup.description) || survivor.description,
    badge: survivor.badge || dup.badge,
    episodeNumber: survivor.episodeNumber || dup.episodeNumber,
  };
}

export function dedupeMediaListWithMerge(
  items: MediaItem[],
  bucket: string,
  samples: DuplicateSampleEntry[],
  maxSamples = 25,
): {unique: MediaItem[]; removed: number} {
  const keyToIndex = new Map<string, number>();
  const kept: MediaItem[] = [];
  let removed = 0;

  for (const item of items) {
    if (!item || !item.url) {
      removed += 1;
      continue;
    }
    const keys = buildStrictDedupeKeys(item);
    let matchedIdx = -1;
    let matchedReason = 'تطابق معرف';
    for (const k of keys) {
      const idx = keyToIndex.get(k.key);
      if (idx !== undefined) {
        matchedIdx = idx;
        matchedReason = k.reason;
        break;
      }
    }

    if (matchedIdx === -1) {
      const newIdx = kept.length;
      kept.push(item);
      for (const k of keys) {
        keyToIndex.set(k.key, newIdx);
      }
    } else {
      removed += 1;
      const current = kept[matchedIdx];
      const keepNew = scoreMediaRichness(item) > scoreMediaRichness(current);
      const winner = keepNew ? mergeMediaItem(item, current) : mergeMediaItem(current, item);
      const loser = keepNew ? current : item;
      kept[matchedIdx] = winner;
      for (const k of keys) {
        if (!keyToIndex.has(k.key)) keyToIndex.set(k.key, matchedIdx);
      }
      if (samples.length < maxSamples) {
        samples.push({
          bucket,
          removedTitle: loser.title || loser.url,
          removedUrl: loser.url,
          keptTitle: winner.title || winner.url,
          keptUrl: winner.url,
          reason: matchedReason,
        });
      }
    }
  }

  return {unique: kept, removed};
}

function scoreSeriesRichness(s: IndexedSeriesRecord): number {
  let score = 0;
  score += Math.min(200, (s.episodes?.length || s.episodeCount || 0) * 3);
  if (s.poster) score += 20;
  if (s.widePoster) score += 8;
  if (s.story && s.story.length > 20) score += 15;
  if (s.cast && s.cast.length > 0) score += 10;
  if (/^https:\/\/shooflive\.vip\//i.test(s.url)) score += 15;
  return score;
}

function mergeSeriesRecords(
  winner: IndexedSeriesRecord,
  loser: IndexedSeriesRecord,
  samples: DuplicateSampleEntry[],
): IndexedSeriesRecord {
  const combinedCats = [...new Set([...(winner.categoryIds || []), ...(loser.categoryIds || [])])];
  const epRes = dedupeMediaListWithMerge(
    [...(winner.episodes || []), ...(loser.episodes || [])],
    'series_episodes',
    samples,
    25,
  );
  const grouped = groupEpisodesBySeason(epRes.unique, winner.title || loser.title);
  return {
    ...winner,
    title: winner.title || loser.title,
    poster: winner.poster || loser.poster,
    widePoster: winner.widePoster || loser.widePoster,
    badge: winner.badge || loser.badge,
    story:
      (winner.story && winner.story.length >= (loser.story?.length || 0)
        ? winner.story
        : loser.story) || winner.story,
    cast: winner.cast && winner.cast.length >= (loser.cast?.length || 0) ? winner.cast : loser.cast,
    castLinks:
      winner.castLinks && winner.castLinks.length >= (loser.castLinks?.length || 0)
        ? winner.castLinks
        : loser.castLinks,
    episodes: grouped.orderedEpisodes,
    seasons: grouped.seasons,
    episodeCount: grouped.orderedEpisodes.length,
    categoryIds: combinedCats,
    discoveredAt: Math.min(winner.discoveredAt || Date.now(), loser.discoveredAt || Date.now()),
    episodesFetchedAt: Math.max(winner.episodesFetchedAt || 0, loser.episodesFetchedAt || 0),
    lastCheckedAt: Math.max(winner.lastCheckedAt || 0, loser.lastCheckedAt || 0),
  };
}

export function getLastDedupeReport(): DuplicateCleanupReport | null {
  try {
    if (!fs.existsSync(LAST_REPORT_PATH)) return null;
    const raw = fs.readFileSync(LAST_REPORT_PATH, 'utf8');
    return JSON.parse(raw) as DuplicateCleanupReport;
  } catch {
    return null;
  }
}

function saveLastDedupeReport(report: DuplicateCleanupReport) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, {recursive: true, mode: 0o700});
    const tmp = `${LAST_REPORT_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(report, null, 2), {encoding: 'utf8', mode: 0o600});
    fs.renameSync(tmp, LAST_REPORT_PATH);
  } catch {
    // Non-fatal report persistence
  }
}

export function runFullDuplicateCleanup(options?: {
  dryRun?: boolean;
  onCacheCleaned?: () => void;
}): DuplicateCleanupReport {
  const dryRun = Boolean(options?.dryRun);
  const startedAt = Date.now();
  const samples: DuplicateSampleEntry[] = [];
  const buckets: DuplicateBucketStats[] = [];

  const fullStore = getFullCatalogRef();

  // 1. Clean full-catalog series (merges episodes & selects richest survivor)
  const seriesEntries = Object.entries(fullStore.series);
  const seriesBefore = seriesEntries.length;
  const seriesKeyMap = new Map<string, string>();
  const nextSeries: Record<string, IndexedSeriesRecord> = {};
  const seriesCanonicalRemap = new Map<string, string>();
  let seriesEpisodesBefore = 0;
  let seriesEpisodesAfter = 0;

  for (const [rawKey, rec] of seriesEntries) {
    seriesEpisodesBefore += rec.episodes?.length || 0;
    const asItem: MediaItem = {
      id: rawKey,
      title: rec.title,
      url: rec.url,
      poster: rec.poster,
      widePoster: rec.widePoster,
      type: 'series',
      badge: rec.badge,
      description: rec.story,
    };
    const keys = buildStrictDedupeKeys(asItem);
    let existingCanonKey: string | undefined;
    let reason = 'تطابق المسلسل';
    for (const k of keys) {
      const hit = seriesKeyMap.get(k.key);
      if (hit) {
        existingCanonKey = hit;
        reason = k.reason;
        break;
      }
    }

    if (!existingCanonKey) {
      const canon = normalizeCanonicalUrlStrict(rec.url) || rawKey;
      // Also dedupe episodes inside this series right now
      const epRes = dedupeMediaListWithMerge(rec.episodes || [], 'series_episodes', samples, 25);
      const grouped = groupEpisodesBySeason(epRes.unique, rec.title);
      nextSeries[canon] = {
        ...rec,
        episodes: grouped.orderedEpisodes,
        seasons: grouped.seasons,
        episodeCount: grouped.orderedEpisodes.length,
      };
      seriesCanonicalRemap.set(rawKey, canon);
      for (const k of keys) seriesKeyMap.set(k.key, canon);
    } else {
      const existing = nextSeries[existingCanonKey];
      const newWins = scoreSeriesRichness(rec) > scoreSeriesRichness(existing);
      const merged = newWins
        ? mergeSeriesRecords(rec, existing, samples)
        : mergeSeriesRecords(existing, rec, samples);
      const winnerKey = newWins ? normalizeCanonicalUrlStrict(rec.url) || existingCanonKey : existingCanonKey;
      if (winnerKey !== existingCanonKey) {
        delete nextSeries[existingCanonKey];
        for (const [k, v] of seriesKeyMap.entries()) {
          if (v === existingCanonKey) seriesKeyMap.set(k, winnerKey);
        }
        for (const [rk, rv] of seriesCanonicalRemap.entries()) {
          if (rv === existingCanonKey) seriesCanonicalRemap.set(rk, winnerKey);
        }
      }
      nextSeries[winnerKey] = merged;
      seriesCanonicalRemap.set(rawKey, winnerKey);
      for (const k of keys) seriesKeyMap.set(k.key, winnerKey);
      if (samples.length < 25) {
        const loser = newWins ? existing : rec;
        samples.push({
          bucket: 'full_series',
          removedTitle: loser.title,
          removedUrl: loser.url,
          keptTitle: merged.title,
          keptUrl: merged.url,
          reason,
        });
      }
    }
  }

  for (const s of Object.values(nextSeries)) {
    seriesEpisodesAfter += s.episodes?.length || 0;
  }
  const seriesAfter = Object.keys(nextSeries).length;
  buckets.push({
    bucket: 'full_series',
    label: 'المسلسلات (الفهرس الكامل)',
    before: seriesBefore,
    after: seriesAfter,
    removed: Math.max(0, seriesBefore - seriesAfter),
  });
  buckets.push({
    bucket: 'series_episodes',
    label: 'الحلقات داخل المسلسلات',
    before: seriesEpisodesBefore,
    after: seriesEpisodesAfter,
    removed: Math.max(0, seriesEpisodesBefore - seriesEpisodesAfter),
  });

  // 2. Clean full-catalog movies
  const movieItems = Object.values(fullStore.movies);
  const moviesRes = dedupeMediaListWithMerge(movieItems, 'full_movies', samples, 25);
  const nextMovies: Record<string, MediaItem> = {};
  for (const m of moviesRes.unique) {
    nextMovies[normalizeCanonicalUrlStrict(m.url)] = m;
  }
  buckets.push({
    bucket: 'full_movies',
    label: 'الأفلام (الفهرس الكامل)',
    before: movieItems.length,
    after: moviesRes.unique.length,
    removed: moviesRes.removed,
  });

  // 3. Clean full-catalog latestEpisodes
  const latestBefore = fullStore.latestEpisodes.length;
  const latestRes = dedupeMediaListWithMerge(fullStore.latestEpisodes, 'full_latest', samples, 25);
  buckets.push({
    bucket: 'full_latest',
    label: 'أحدث الحلقات (الفهرس الكامل)',
    before: latestBefore,
    after: latestRes.unique.length,
    removed: latestRes.removed,
  });

  // 4. Clean category key references
  let catBefore = 0;
  let catAfter = 0;
  const nextCategories: Record<string, string[]> = {};
  for (const [catId, list] of Object.entries(fullStore.categories)) {
    catBefore += list.length;
    const seen = new Set<string>();
    const deduped: string[] = [];
    for (const key of list) {
      const remapped = seriesCanonicalRemap.get(key) || normalizeCanonicalUrlStrict(key);
      if (!remapped || seen.has(remapped)) continue;
      if (!nextSeries[remapped] && !nextMovies[remapped]) continue;
      seen.add(remapped);
      deduped.push(remapped);
    }
    nextCategories[catId] = deduped;
    catAfter += deduped.length;
  }

  if (!dryRun) {
    fullStore.series = nextSeries;
    fullStore.movies = nextMovies;
    fullStore.latestEpisodes = latestRes.unique;
    fullStore.categories = nextCategories;
    saveFullCatalogToDisk();
  }

  // 5. Clean data/catalog-cache-v3.json
  let cacheBefore = 0;
  let cacheAfter = 0;
  try {
    if (fs.existsSync(CATALOG_CACHE_PATH)) {
      const raw = fs.readFileSync(CATALOG_CACHE_PATH, 'utf8');
      const cache = JSON.parse(raw) as HomeCatalog;
      const featR = dedupeMediaListWithMerge(cache.featured || [], 'cache_featured', samples, 25);
      const latR = dedupeMediaListWithMerge(cache.latestEpisodes || [], 'cache_latest', samples, 25);
      const movR = dedupeMediaListWithMerge(cache.movies || [], 'cache_movies', samples, 25);
      const serR = dedupeMediaListWithMerge(cache.allSeries || [], 'cache_series', samples, 25);
      const compR = dedupeMediaListWithMerge(cache.completedSeries || [], 'cache_completed', samples, 25);
      const nextSections = (cache.customSections || []).map((sec) => {
        const sr = dedupeMediaListWithMerge(sec.items || [], 'cache_sections', samples, 25);
        cacheBefore += (sec.items || []).length;
        cacheAfter += sr.unique.length;
        return {...sec, items: sr.unique};
      });
      cacheBefore +=
        (cache.featured?.length || 0) +
        (cache.latestEpisodes?.length || 0) +
        (cache.movies?.length || 0) +
        (cache.allSeries?.length || 0) +
        (cache.completedSeries?.length || 0);
      cacheAfter +=
        featR.unique.length +
        latR.unique.length +
        movR.unique.length +
        serR.unique.length +
        compR.unique.length;

      if (!dryRun && cacheAfter !== cacheBefore) {
        const nextCache: HomeCatalog = {
          ...cache,
          featured: featR.unique,
          latestEpisodes: latR.unique,
          movies: movR.unique,
          allSeries: serR.unique,
          completedSeries: compR.unique,
          customSections: nextSections,
        };
        const tmp = `${CATALOG_CACHE_PATH}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(nextCache), 'utf8');
        fs.renameSync(tmp, CATALOG_CACHE_PATH);
        options?.onCacheCleaned?.();
      }
    }
  } catch {
    // Non-fatal cache cleanup
  }
  buckets.push({
    bucket: 'home_cache',
    label: 'الذاكرة المؤقتة للصفحة الرئيسية',
    before: cacheBefore,
    after: cacheAfter,
    removed: Math.max(0, cacheBefore - cacheAfter),
  });

  // 6. Clean admin-store.json (curated, customMedia, hiddenUrls)
  const adminRes = cleanAdminStoreDuplicates(
    (items) => dedupeMediaListWithMerge(items, 'admin_curated', samples, 25),
    normalizeCanonicalUrlStrict,
    normalizeArabicTurkishTitle,
    dryRun,
  );
  const adminBefore = adminRes.curated.before + adminRes.customMedia.before + adminRes.hiddenUrls.before;
  const adminAfter = adminRes.curated.after + adminRes.customMedia.after + adminRes.hiddenUrls.after;
  buckets.push({
    bucket: 'admin_store',
    label: 'المختارات والأعمال المخصصة',
    before: adminBefore,
    after: adminAfter,
    removed: Math.max(0, adminBefore - adminAfter),
  });

  // 7. Clean actor-index.json
  const actorRes = cleanActorIndexDuplicates(dryRun);
  buckets.push({
    bucket: 'actor_index',
    label: 'أعمال الممثلين المفهرسة',
    before: actorRes.before,
    after: actorRes.after,
    removed: actorRes.removed,
  });

  // 8. Category cross-index stats
  buckets.push({
    bucket: 'categories',
    label: 'فهارس التصنيفات',
    before: catBefore,
    after: catAfter,
    removed: Math.max(0, catBefore - catAfter),
  });

  const totalBefore = buckets.reduce((acc, b) => acc + b.before, 0);
  const totalAfter = buckets.reduce((acc, b) => acc + b.after, 0);
  const totalRemoved = buckets.reduce((acc, b) => acc + b.removed, 0);
  const completedAt = Date.now();

  const report: DuplicateCleanupReport = {
    dryRun,
    startedAt,
    completedAt,
    durationMs: Math.max(1, completedAt - startedAt),
    totalBefore,
    totalAfter,
    totalRemoved,
    buckets,
    samples: samples.slice(0, 25),
  };

  if (!dryRun) {
    saveLastDedupeReport(report);
  }
  return report;
}

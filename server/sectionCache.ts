import fs from 'fs';
import path from 'path';
import type {MediaItem, SourceSectionResponse} from '../src/types.ts';
import {
  THREEISK_ALL_SECTIONS,
  canonicalThreeiskUrl,
  fetchThreeiskSectionFull,
  getThreeiskSectionById,
  type ThreeiskCategoryDef,
} from './threeiskEngine.ts';

/**
 * Persistent L2 Disk Cache for ALL primary-source Series & Movie sections.
 * Guarantees non-destructive merges: new works are added/updated while
 * existing cached works are NEVER dropped during refreshes or upstream outages.
 */

const DATA_DIR = path.resolve(process.cwd(), 'data');
const SECTIONS_CACHE_FILE = path.join(DATA_DIR, 'sections-cache-3iskk.json');

export interface CachedSectionEntry extends SourceSectionResponse {
  lastSyncedAt: number;
  pagesFetched: number;
  itemCountHistory?: number;
}

interface SectionsDiskStore {
  version: number;
  updatedAt: number;
  lastFullSyncAt: number | null;
  sections: Record<string, CachedSectionEntry>;
}

const DEFAULT_STORE: SectionsDiskStore = {
  version: 1,
  updatedAt: 0,
  lastFullSyncAt: null,
  sections: {},
};

function loadStore(): SectionsDiskStore {
  try {
    if (!fs.existsSync(SECTIONS_CACHE_FILE)) return {...DEFAULT_STORE, sections: {}};
    const raw = fs.readFileSync(SECTIONS_CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<SectionsDiskStore>;
    return {
      version: 1,
      updatedAt: Number(parsed.updatedAt) || 0,
      lastFullSyncAt: typeof parsed.lastFullSyncAt === 'number' ? parsed.lastFullSyncAt : null,
      sections: parsed.sections && typeof parsed.sections === 'object' ? parsed.sections : {},
    };
  } catch {
    return {...DEFAULT_STORE, sections: {}};
  }
}

let store: SectionsDiskStore = loadStore();
let syncInProgress = false;
let currentSyncSection = '';

export function saveSectionsCacheToDisk(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, {recursive: true, mode: 0o700});
    }
    store.updatedAt = Date.now();
    const tmp = `${SECTIONS_CACHE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store), {encoding: 'utf8', mode: 0o600});
    fs.renameSync(tmp, SECTIONS_CACHE_FILE);
  } catch {
    // Keep serving from in-memory store on transient FS errors
  }
}

/**
 * Non-destructive merge: fresh upstream items come first (preserving newest source order),
 * while any previously cached item missing from the latest snapshot is safely retained.
 * Richer metadata (episodeCount, seasonCount, widePoster, description, badge) is preserved.
 */
export function mergeMediaItemsNonDestructive(
  existing: MediaItem[],
  incoming: MediaItem[],
): {merged: MediaItem[]; addedCount: number} {
  const existingMap = new Map<string, MediaItem>();
  for (const item of existing) {
    if (!item?.url) continue;
    existingMap.set(canonicalThreeiskUrl(item.url), item);
  }

  const out: MediaItem[] = [];
  const seen = new Set<string>();
  let addedCount = 0;

  for (const item of incoming) {
    if (!item?.url) continue;
    const key = canonicalThreeiskUrl(item.url);
    if (seen.has(key)) continue;
    seen.add(key);

    const prev = existingMap.get(key);
    if (!prev) {
      addedCount += 1;
      out.push(item);
    } else {
      out.push({
        ...prev,
        ...item,
        poster: item.poster || prev.poster,
        widePoster: item.widePoster || prev.widePoster,
        description:
          item.description && item.description.length >= (prev.description?.length || 0)
            ? item.description
            : prev.description,
        episodeCount: Math.max(item.episodeCount || 0, prev.episodeCount || 0) || undefined,
        seasonCount: Math.max(item.seasonCount || 0, prev.seasonCount || 0) || undefined,
        badge: item.badge || prev.badge,
      });
    }
  }

  // Retain older cached works that were not returned in the latest refresh
  for (const [key, prev] of existingMap.entries()) {
    if (!seen.has(key)) {
      seen.add(key);
      out.push(prev);
    }
  }

  return {merged: out, addedCount};
}

export function getCachedSection(sectionId: string): CachedSectionEntry | null {
  return store.sections[sectionId] || null;
}

export function getAllCachedSectionsMeta(): Record<string, {totalPages: number; totalItems: number; lastSyncedAt: number; complete: boolean}> {
  const out: Record<string, {totalPages: number; totalItems: number; lastSyncedAt: number; complete: boolean}> = {};
  for (const [id, entry] of Object.entries(store.sections)) {
    out[id] = {
      totalPages: entry.totalPages,
      totalItems: entry.items.length,
      lastSyncedAt: entry.lastSyncedAt,
      complete: entry.complete,
    };
  }
  return out;
}

export function getSectionCacheStatus(): {
  syncing: boolean;
  currentSection: string;
  lastFullSyncAt: number | null;
  sectionsCached: number;
  totalUniqueSeries: number;
  totalUniqueMovies: number;
} {
  const seriesSet = new Set<string>();
  const movieSet = new Set<string>();
  for (const entry of Object.values(store.sections)) {
    for (const it of entry.items) {
      const k = canonicalThreeiskUrl(it.url);
      if (entry.group === 'movies') {
        movieSet.add(k);
      } else if (entry.group === 'series') {
        seriesSet.add(k);
      }
    }
  }
  return {
    syncing: syncInProgress,
    currentSection: currentSyncSection,
    lastFullSyncAt: store.lastFullSyncAt,
    sectionsCached: Object.keys(store.sections).length,
    totalUniqueSeries: seriesSet.size,
    totalUniqueMovies: movieSet.size,
  };
}

function getPageCapForSection(def: ThreeiskCategoryDef): number {
  if (def.id === 'ti_all_movies') return 18;
  if (def.id === 'ti_all_series') return 16;
  if (def.id === 'ti_dubbed_series') return 12;
  return 10;
}

export function upsertSectionFromLive(
  def: ThreeiskCategoryDef,
  liveItems: MediaItem[],
  totalPages: number,
  pagesFetched: number,
  complete: boolean,
): {entry: CachedSectionEntry; addedCount: number} {
  const prev = store.sections[def.id];
  const {merged, addedCount} = mergeMediaItemsNonDestructive(prev?.items || [], liveItems);
  const group: CachedSectionEntry['group'] =
    def.targetType === 'movies' ? 'movies' : def.targetType === 'latest' ? 'episodes' : 'series';
  const now = Date.now();
  const entry: CachedSectionEntry = {
    ok: true,
    id: def.id,
    title: def.title,
    shortLabel: def.shortLabel,
    subtitle: def.subtitle,
    group,
    page: 1,
    totalPages: Math.max(totalPages, prev?.totalPages || 1),
    totalItems: merged.length,
    complete: complete || Boolean(prev?.complete),
    mode: 'all',
    items: merged,
    fetchedAt: now,
    lastSyncedAt: now,
    pagesFetched: Math.max(pagesFetched, prev?.pagesFetched || 1),
    itemCountHistory: prev?.items?.length || 0,
  };
  store.sections[def.id] = entry;
  return {entry, addedCount};
}

export async function syncSingleSectionFull(
  sectionId: string,
  options: {save?: boolean} = {},
): Promise<{entry: CachedSectionEntry; addedCount: number} | null> {
  const def = getThreeiskSectionById(sectionId);
  if (!def || def.id === 'ti_all_episodes') return null;

  const cap = getPageCapForSection(def);
  const res = await fetchThreeiskSectionFull(def, cap);
  if (res.items.length === 0) {
    // Never overwrite a valid cache with an empty upstream glitch
    return store.sections[def.id] ? {entry: store.sections[def.id], addedCount: 0} : null;
  }
  const updated = upsertSectionFromLive(
    def,
    res.items,
    res.totalPages,
    res.pagesFetched,
    res.complete,
  );
  if (options.save !== false) {
    saveSectionsCacheToDisk();
  }
  return updated;
}

/**
 * Syncs ALL Series & Movie sections from the primary source completely and non-destructively.
 * Series sections run first so every single Turkish/Arabic/Foreign/Asian/Dubbed/Ramadan/Short
 * series is immediately cached and never disappears during updates.
 */
export async function runFullSectionCacheSync(opts?: {
  onSectionSynced?: (entry: CachedSectionEntry, addedCount: number) => void;
}): Promise<{synced: number; addedTotal: number; skipped: boolean}> {
  if (syncInProgress) {
    return {synced: 0, addedTotal: 0, skipped: true};
  }
  syncInProgress = true;
  let synced = 0;
  let addedTotal = 0;

  // Order: all specific Series sections -> All Series -> Movie sections -> All Movies
  const targets = THREEISK_ALL_SECTIONS.filter((s) => s.id !== 'ti_all_episodes').sort((a, b) => {
    const score = (s: ThreeiskCategoryDef) => {
      if (s.targetType === 'series' && !s.isAll) return 0;
      if (s.targetType === 'series' && s.isAll) return 1;
      if (s.targetType === 'movies' && !s.isAll) return 2;
      return 3;
    };
    return score(a) - score(b);
  });

  try {
    for (const def of targets) {
      currentSyncSection = def.title;
      try {
        const res = await syncSingleSectionFull(def.id, {save: true});
        if (res) {
          synced += 1;
          addedTotal += res.addedCount;
          opts?.onSectionSynced?.(res.entry, res.addedCount);
        }
      } catch {
        // Skip transient upstream failure; existing cached section remains completely intact
      }
      // Gentle pause between sections to avoid triggering rate limits
      await new Promise((r) => setTimeout(r, 350));
    }
    store.lastFullSyncAt = Date.now();
    saveSectionsCacheToDisk();
    return {synced, addedTotal, skipped: false};
  } finally {
    syncInProgress = false;
    currentSyncSection = '';
  }
}

export function isSectionStale(sectionId: string, maxAgeMs = 10 * 60 * 1000): boolean {
  const entry = store.sections[sectionId];
  if (!entry) return true;
  return Date.now() - entry.lastSyncedAt > maxAgeMs;
}

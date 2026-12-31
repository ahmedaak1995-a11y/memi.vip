import type {HomeCatalog, MediaItem, SeriesDetail, SiteSettings} from '../types.ts';
import {
  DEFAULT_APP_DOWNLOAD_URL,
  DEFAULT_INSTAGRAM_URL,
  DEFAULT_INTRO_POSTER_URL,
  DEFAULT_INTRO_VIDEO_URL,
  DEFAULT_PLAYER_LOGO_URL,
  DEFAULT_TIKTOK_URL,
  MIMI_ICON_URL,
  MIMI_INTRO_LOGO_URL,
} from './branding.ts';

const HOME_CACHE_KEY = 'mimi_home_catalog_cache_v5_3iskk';
const SITE_CONFIG_CACHE_KEY = 'mimi_site_config_cache_v8_memivip';
const CATALOG_PAGES_CACHE_KEY = 'mimi_catalog_pages_cache_v2_3iskk';
const SERIES_DETAIL_CACHE_KEY = 'mimi_series_detail_cache_v2_3iskk';
const CACHE_REVISION_KEY = 'mimi_catalog_revision_v2_3iskk';
const LEGACY_LOGO_TOKENS = [
  'file_00000000b350821096abf36b52a2a2fc_330eb1f4',
  'eileen_high_quality_under_1mb_4869af82',
  'file_00000000a114821089089d9237c36560_37d14d80',
  '1798103729648_fdf37164',
  'mimi-tv-badge',
];
const SQUARE_BRAND_TOKENS = [
  ...LEGACY_LOGO_TOKENS,
  '1798527016510_47b8287a',
  '1798103638491_12898c60',
  '1798103729648_fdf37164',
  'mimi-icon-',
  'mimi-logo-horizontal',
  'mimi-tv-badge',
];

interface CacheEnvelope<T> {
  savedAt: number;
  data: T;
}

export function extractConfigTimestampMs(cfg?: Partial<SiteSettings> | null): number {
  if (!cfg) return 0;
  if (typeof cfg.configUpdatedAt === 'number' && Number.isFinite(cfg.configUpdatedAt)) {
    return cfg.configUpdatedAt;
  }
  const maybeTs = (cfg as {updatedAt?: unknown}).updatedAt;
  if (typeof maybeTs === 'number' && Number.isFinite(maybeTs)) return maybeTs;
  if (maybeTs && typeof maybeTs === 'object') {
    const obj = maybeTs as {toMillis?: () => number; seconds?: number};
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

export function normalizeBrandLogoUrl(url?: string): string {
  const clean = (url || '').trim();
  if (!clean || LEGACY_LOGO_TOKENS.some((tok) => clean.includes(tok))) {
    return MIMI_ICON_URL;
  }
  return clean;
}

export function normalizeTransparentLogoUrl(url?: string): string {
  const clean = (url || '').trim();
  if (!clean || SQUARE_BRAND_TOKENS.some((tok) => clean.includes(tok))) {
    return DEFAULT_PLAYER_LOGO_URL;
  }
  return clean;
}

export function normalizeBrandName(name?: string): string {
  const clean = (name || '').trim();
  if (
    !clean ||
    clean === 'ايلين' ||
    clean === 'إيلين' ||
    clean === 'ايلين سينما' ||
    clean === 'أيلين سينما' ||
    clean.toLowerCase() === 'eilin' ||
    clean.toLowerCase() === 'eileen'
  ) {
    return 'ميمي';
  }
  return clean;
}

export function normalizeSiteSettings(
  incoming: Partial<SiteSettings>,
  fallback: SiteSettings,
): SiteSettings {
  const incomingTs = extractConfigTimestampMs(incoming);
  const fallbackTs = extractConfigTimestampMs(fallback);
  const resolvedLogoText = incoming.logoText
    ? {
        ...(fallback.logoText || {
          enabled: false,
          text: 'ميمي',
          effect: 'slide-left' as const,
          displayMode: 'repeat' as const,
          position: 'left' as const,
          durationSeconds: 5,
          intervalSeconds: 12,
          textColor: '#FFFFFF',
          bgStyle: 'glass' as const,
          fontSize: 'sm' as const,
        }),
        ...incoming.logoText,
        text:
          incoming.logoText.text &&
          ['ايلين', 'إيلين', 'ايلين سينما'].includes(incoming.logoText.text.trim())
            ? 'ميمي'
            : incoming.logoText.text || 'ميمي',
      }
    : fallback.logoText;

  return {
    ...fallback,
    ...incoming,
    siteName: normalizeBrandName(incoming.siteName ?? fallback.siteName),
    logoUrl: normalizeBrandLogoUrl(incoming.logoUrl ?? fallback.logoUrl),
    playerLogoUrl: normalizeTransparentLogoUrl(incoming.playerLogoUrl ?? fallback.playerLogoUrl),
    introLogoUrl: (() => {
      const candidate = (incoming.introLogoUrl ?? fallback.introLogoUrl ?? '').trim();
      if (!candidate || SQUARE_BRAND_TOKENS.some((tok) => candidate.includes(tok))) {
        return MIMI_INTRO_LOGO_URL;
      }
      return candidate;
    })(),
    introLogoEffect:
      (incoming.introLogoEffect ?? fallback.introLogoEffect ?? 'clean-fade-settle').trim() ||
      'clean-fade-settle',
    introLogoOpacity:
      typeof incoming.introLogoOpacity === 'number' && Number.isFinite(incoming.introLogoOpacity)
        ? Math.max(0.25, Math.min(1, incoming.introLogoOpacity))
        : fallback.introLogoOpacity ?? 1,
    playerLogoFrame: incoming.playerLogoFrame || fallback.playerLogoFrame || 'none',
    playerLogoFreeMode:
      typeof incoming.playerLogoFreeMode === 'boolean'
        ? incoming.playerLogoFreeMode
        : fallback.playerLogoFreeMode ?? false,
    playerLogoX:
      typeof incoming.playerLogoX === 'number' && Number.isFinite(incoming.playerLogoX)
        ? Math.max(0, Math.min(100, Number(incoming.playerLogoX.toFixed(1))))
        : fallback.playerLogoX ?? 94,
    playerLogoY:
      typeof incoming.playerLogoY === 'number' && Number.isFinite(incoming.playerLogoY)
        ? Math.max(0, Math.min(100, Number(incoming.playerLogoY.toFixed(1))))
        : fallback.playerLogoY ?? 6,
    playerLogoScalePct:
      typeof incoming.playerLogoScalePct === 'number' && Number.isFinite(incoming.playerLogoScalePct)
        ? Math.max(3, Math.min(28, Number(incoming.playerLogoScalePct.toFixed(1))))
        : fallback.playerLogoScalePct ?? 7.5,
    playerLogoRotation:
      typeof incoming.playerLogoRotation === 'number' && Number.isFinite(incoming.playerLogoRotation)
        ? Math.max(-30, Math.min(30, Math.round(incoming.playerLogoRotation)))
        : fallback.playerLogoRotation ?? 0,
    playerLogoEffect: incoming.playerLogoEffect || fallback.playerLogoEffect || 'kinetic-pulse-float',
    playerLogoCoverStyle:
      incoming.playerLogoCoverStyle || fallback.playerLogoCoverStyle || 'obsidian-gold',
    playerCoverPhrasesEnabled:
      typeof incoming.playerCoverPhrasesEnabled === 'boolean'
        ? incoming.playerCoverPhrasesEnabled
        : fallback.playerCoverPhrasesEnabled ?? false,
    playerCoverPhrases:
      Array.isArray(incoming.playerCoverPhrases) && incoming.playerCoverPhrases.length > 0
        ? incoming.playerCoverPhrases.filter((p) => typeof p === 'string' && p.trim())
        : fallback.playerCoverPhrases || [
            'مشاهدة ممتعة',
            'حصرياً على ميمي',
            'بدون إعلانات',
            'عرض سينمائي خاص',
          ],
    playerCoverCycleMs:
      typeof incoming.playerCoverCycleMs === 'number' && Number.isFinite(incoming.playerCoverCycleMs)
        ? Math.max(1800, Math.min(12000, Math.round(incoming.playerCoverCycleMs)))
        : fallback.playerCoverCycleMs ?? 3600,
    playerCoverSecondaryEnabled:
      typeof incoming.playerCoverSecondaryEnabled === 'boolean'
        ? incoming.playerCoverSecondaryEnabled
        : fallback.playerCoverSecondaryEnabled ?? false,
    playerCoverSecondaryCorner:
      incoming.playerCoverSecondaryCorner || fallback.playerCoverSecondaryCorner || 'top-left',
    introVideoUrl:
      (incoming.introVideoUrl ?? fallback.introVideoUrl ?? DEFAULT_INTRO_VIDEO_URL).trim() ||
      DEFAULT_INTRO_VIDEO_URL,
    introTitleText:
      typeof incoming.introTitleText === 'string'
        ? incoming.introTitleText
        : (fallback.introTitleText ?? ''),
    introShowTitle:
      typeof incoming.introShowTitle === 'boolean'
        ? incoming.introShowTitle
        : (fallback.introShowTitle ?? false),
    introSubtitle:
      typeof incoming.introSubtitle === 'string'
        ? incoming.introSubtitle.trim()
        : (fallback.introSubtitle ?? ''),
    introTextEffect: incoming.introTextEffect || fallback.introTextEffect || 'word-cascade',
    introTitleEffect: incoming.introTitleEffect || fallback.introTitleEffect || 'gold-shimmer',
    introGlowColor: incoming.introGlowColor || fallback.introGlowColor || '#ff1f4b',
    introTextSize: incoming.introTextSize || fallback.introTextSize || 'md',
    introShowFilmstrip:
      typeof incoming.introShowFilmstrip === 'boolean'
        ? incoming.introShowFilmstrip
        : fallback.introShowFilmstrip ?? false,
    introRibbonText:
      typeof incoming.introRibbonText === 'string'
        ? incoming.introRibbonText
        : fallback.introRibbonText ?? '',
    introShowRibbon:
      typeof incoming.introShowRibbon === 'boolean'
        ? incoming.introShowRibbon
        : fallback.introShowRibbon ?? false,
    introShowLogo:
      typeof incoming.introShowLogo === 'boolean'
        ? incoming.introShowLogo
        : fallback.introShowLogo ?? true,
    introLogoScale:
      typeof incoming.introLogoScale === 'number' && Number.isFinite(incoming.introLogoScale)
        ? Math.max(0.55, Math.min(1.65, incoming.introLogoScale))
        : fallback.introLogoScale ?? 1,
    introBgOverlayOpacity:
      typeof incoming.introBgOverlayOpacity === 'number' &&
      Number.isFinite(incoming.introBgOverlayOpacity)
        ? Math.max(0.5, Math.min(0.96, incoming.introBgOverlayOpacity))
        : fallback.introBgOverlayOpacity ?? 0.8,
    introVideoOpacity:
      typeof incoming.introVideoOpacity === 'number' && Number.isFinite(incoming.introVideoOpacity)
        ? Math.max(0.15, Math.min(1, incoming.introVideoOpacity))
        : fallback.introVideoOpacity ?? 0.72,
    introBackdropUrl:
      (incoming.introBackdropUrl ?? fallback.introBackdropUrl ?? DEFAULT_INTRO_POSTER_URL).trim() ||
      DEFAULT_INTRO_POSTER_URL,
    introShowDivider:
      typeof incoming.introShowDivider === 'boolean'
        ? incoming.introShowDivider
        : fallback.introShowDivider ?? false,
    introShowSkipButton:
      typeof incoming.introShowSkipButton === 'boolean'
        ? incoming.introShowSkipButton
        : fallback.introShowSkipButton ?? false,
    introOncePerSession:
      typeof incoming.introOncePerSession === 'boolean'
        ? incoming.introOncePerSession
        : fallback.introOncePerSession ?? false,
    introMode:
      incoming.introMode === 'video' || incoming.introMode === 'poster'
        ? incoming.introMode
        : fallback.introMode ?? 'poster',
    introTemplate:
      incoming.introTemplate === 'obsidian-iris' ||
      incoming.introTemplate === 'anamorphic-sweep' ||
      incoming.introTemplate === 'spotlight-reveal' ||
      incoming.introTemplate === 'horizon-minimal' ||
      incoming.introTemplate === 'prism-pulse'
        ? incoming.introTemplate
        : fallback.introTemplate ?? 'obsidian-iris',
    introVideoFit:
      incoming.introVideoFit === 'contain' || incoming.introVideoFit === 'cover'
        ? incoming.introVideoFit
        : fallback.introVideoFit ?? 'cover',
    introVideoMuted:
      typeof incoming.introVideoMuted === 'boolean'
        ? incoming.introVideoMuted
        : fallback.introVideoMuted ?? true,
    introVideoOverlayLogo:
      typeof incoming.introVideoOverlayLogo === 'boolean'
        ? incoming.introVideoOverlayLogo
        : fallback.introVideoOverlayLogo ?? false,
    logoText: resolvedLogoText,
    siteControls: {
      ...(fallback.siteControls || {}),
      ...(incoming.siteControls || {}),
      instagramUrl: (() => {
        const u = (incoming.siteControls?.instagramUrl ?? fallback.siteControls?.instagramUrl ?? '').trim();
        return /^https?:\/\//i.test(u) ? u : DEFAULT_INSTAGRAM_URL;
      })(),
      tiktokUrl: (() => {
        const u = (incoming.siteControls?.tiktokUrl ?? fallback.siteControls?.tiktokUrl ?? '').trim();
        return /^https?:\/\//i.test(u) ? u : DEFAULT_TIKTOK_URL;
      })(),
      footerText: (() => {
        const ft = (incoming.siteControls?.footerText ?? fallback.siteControls?.footerText ?? '').trim();
        if (!ft || ft.includes('ايلين') || ft.includes('إيلين')) {
          return 'جميع الحقوق محفوظة لمنصة ميمي 2027';
        }
        return ft;
      })(),
      sectionTitles: {
        ...(fallback.siteControls?.sectionTitles || {}),
        ...(incoming.siteControls?.sectionTitles || {}),
      },
    },
    configUpdatedAt: Math.max(incomingTs, fallbackTs) || undefined,
    appDownloadUrl: (() => {
      const candidate = (incoming.appDownloadUrl ?? fallback.appDownloadUrl ?? '').trim();
      if (!candidate || /betadrop\.app\/i\/fbzgTH/i.test(candidate)) {
        return DEFAULT_APP_DOWNLOAD_URL;
      }
      if (/^\/api\/download\/[a-zA-Z0-9_/-]+$/.test(candidate)) {
        return candidate;
      }
      return /^https?:\/\//i.test(candidate) ? candidate : DEFAULT_APP_DOWNLOAD_URL;
    })(),
  };
}

const IDB_NAME = 'mimi_cache_db_v1';
const IDB_STORE = 'entries';
const IDB_VERSION = 1;
const RUNTIME_CACHE_NAME = 'mimi-api-runtime-v1';

interface IdbEntry<T = unknown> {
  key: string;
  savedAt: number;
  revision?: number;
  data: T;
}

const memoryCache = new Map<string, CacheEnvelope<unknown>>();
let idbPromise: Promise<IDBDatabase | null> | null = null;

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, {keyPath: 'key'});
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

async function idbGet<T>(key: string): Promise<IdbEntry<T> | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as IdbEntry<T>) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet<T>(key: string, data: T, revision?: number): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const entry: IdbEntry<T> = {key, savedAt: Date.now(), revision, data};
      tx.objectStore(IDB_STORE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDeletePrefix(prefixes: string[]): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        const keys = (req.result || []) as string[];
        for (const k of keys) {
          if (typeof k === 'string' && prefixes.some((p) => k.startsWith(p))) {
            store.delete(k);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function hydrateCatalogCachesFromIDB(): Promise<{
  home: HomeCatalog | null;
  siteConfig: Partial<SiteSettings> | null;
  revision: number;
}> {
  const [homeEntry, configEntry, revEntry] = await Promise.all([
    idbGet<HomeCatalog>('home:latest'),
    idbGet<Partial<SiteSettings>>('config:site'),
    idbGet<number>('meta:revision'),
  ]);

  if (homeEntry?.data && Array.isArray(homeEntry.data.latestEpisodes)) {
    memoryCache.set(HOME_CACHE_KEY, {savedAt: homeEntry.savedAt, data: homeEntry.data});
  }
  if (configEntry?.data && typeof configEntry.data === 'object') {
    memoryCache.set(SITE_CONFIG_CACHE_KEY, {savedAt: configEntry.savedAt, data: configEntry.data});
  }
  const rev =
    typeof revEntry?.data === 'number' && Number.isFinite(revEntry.data)
      ? revEntry.data
      : readCachedRevision();

  return {
    home: homeEntry?.data || readCachedCatalog(),
    siteConfig: configEntry?.data || readCachedSiteConfig(),
    revision: rev,
  };
}

export function readCachedCatalog(maxAgeMs = 1000 * 60 * 60 * 24): HomeCatalog | null {
  const mem = memoryCache.get(HOME_CACHE_KEY) as CacheEnvelope<HomeCatalog> | undefined;
  if (mem?.data && Array.isArray(mem.data.latestEpisodes) && Date.now() - mem.savedAt <= maxAgeMs) {
    return mem.data;
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(HOME_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<HomeCatalog>;
    if (!parsed?.data || !Array.isArray(parsed.data.latestEpisodes)) return null;
    if (Date.now() - parsed.savedAt > maxAgeMs) return null;
    memoryCache.set(HOME_CACHE_KEY, parsed);
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeCachedCatalog(data: HomeCatalog): void {
  const payload: CacheEnvelope<HomeCatalog> = {
    savedAt: Date.now(),
    data,
  };
  memoryCache.set(HOME_CACHE_KEY, payload);
  void idbSet('home:latest', data, readCachedRevision());
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HOME_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // IndexedDB continues storing full snapshot even when localStorage quota is full
  }
}

export function readCachedSiteConfig(maxAgeMs = 1000 * 60 * 60 * 24 * 7): Partial<SiteSettings> | null {
  const mem = memoryCache.get(SITE_CONFIG_CACHE_KEY) as CacheEnvelope<Partial<SiteSettings>> | undefined;
  if (mem?.data && typeof mem.data === 'object' && Date.now() - mem.savedAt <= maxAgeMs) {
    return mem.data;
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SITE_CONFIG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<Partial<SiteSettings>>;
    if (!parsed?.data || typeof parsed.data !== 'object') return null;
    if (Date.now() - parsed.savedAt > maxAgeMs) return null;
    memoryCache.set(SITE_CONFIG_CACHE_KEY, parsed);
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeCachedSiteConfig(data: Partial<SiteSettings>): void {
  const payload: CacheEnvelope<Partial<SiteSettings>> = {
    savedAt: Date.now(),
    data,
  };
  memoryCache.set(SITE_CONFIG_CACHE_KEY, payload);
  void idbSet('config:site', data, readCachedRevision());
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SITE_CONFIG_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota exceptions gracefully
  }
}

type CatalogPageMap = Record<string, CacheEnvelope<MediaItem[]>>;
type SeriesDetailMap = Record<string, CacheEnvelope<SeriesDetail>>;

function readJsonMap<T>(key: string): Record<string, CacheEnvelope<T>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, CacheEnvelope<T>>) : {};
  } catch {
    return {};
  }
}

function writeJsonMapBounded<T>(
  key: string,
  map: Record<string, CacheEnvelope<T>>,
  maxEntries: number,
): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map)
      .sort((a, b) => (b[1]?.savedAt || 0) - (a[1]?.savedAt || 0))
      .slice(0, maxEntries);
    window.localStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    try {
      const entries = Object.entries(map)
        .sort((a, b) => (b[1]?.savedAt || 0) - (a[1]?.savedAt || 0))
        .slice(0, Math.max(4, Math.floor(maxEntries / 3)));
      window.localStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)));
    } catch {
      // Ignore if storage is fully unavailable
    }
  }
}

export function readCachedCatalogPage(
  category: string,
  page: number,
  maxAgeMs = 1000 * 60 * 60 * 6,
): MediaItem[] | null {
  const memKey = `page:${category}:${page}`;
  const mem = memoryCache.get(memKey) as CacheEnvelope<MediaItem[]> | undefined;
  if (mem?.data && Array.isArray(mem.data) && Date.now() - mem.savedAt <= maxAgeMs) {
    return mem.data;
  }
  const map = readJsonMap<MediaItem[]>(CATALOG_PAGES_CACHE_KEY);
  const hit = map[`${category}:${page}`];
  if (!hit || !Array.isArray(hit.data)) return null;
  if (Date.now() - hit.savedAt > maxAgeMs) return null;
  memoryCache.set(memKey, hit);
  return hit.data;
}

export function writeCachedCatalogPage(
  category: string,
  page: number,
  items: MediaItem[],
): void {
  if (!Array.isArray(items) || items.length === 0) return;
  const envelope: CacheEnvelope<MediaItem[]> = {savedAt: Date.now(), data: items};
  memoryCache.set(`page:${category}:${page}`, envelope);
  void idbSet(`page:${category}:${page}`, items, readCachedRevision());
  const map: CatalogPageMap = readJsonMap<MediaItem[]>(CATALOG_PAGES_CACHE_KEY);
  map[`${category}:${page}`] = envelope;
  writeJsonMapBounded(CATALOG_PAGES_CACHE_KEY, map, 24);
}

export function readCachedSeriesDetail(
  url: string,
  maxAgeMs = 1000 * 60 * 60 * 12,
): SeriesDetail | null {
  const memKey = `series:${url}`;
  const mem = memoryCache.get(memKey) as CacheEnvelope<SeriesDetail> | undefined;
  if (mem?.data && mem.data.title && Date.now() - mem.savedAt <= maxAgeMs) {
    return mem.data;
  }
  const map = readJsonMap<SeriesDetail>(SERIES_DETAIL_CACHE_KEY);
  const hit = map[url];
  if (!hit || !hit.data || !hit.data.title) return null;
  if (Date.now() - hit.savedAt > maxAgeMs) return null;
  memoryCache.set(memKey, hit);
  return hit.data;
}

export function writeCachedSeriesDetail(url: string, detail: SeriesDetail): void {
  if (!detail?.title) return;
  const envelope: CacheEnvelope<SeriesDetail> = {savedAt: Date.now(), data: detail};
  memoryCache.set(`series:${url}`, envelope);
  void idbSet(`series:${url}`, detail, readCachedRevision());
  const map: SeriesDetailMap = readJsonMap<SeriesDetail>(SERIES_DETAIL_CACHE_KEY);
  map[url] = envelope;
  writeJsonMapBounded(SERIES_DETAIL_CACHE_KEY, map, 24);
}

export function readCachedRevision(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const n = Number(window.localStorage.getItem(CACHE_REVISION_KEY) || 0);
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

export function writeCachedRevision(revision: number): void {
  if (typeof window === 'undefined') return;
  try {
    if (Number.isFinite(revision) && revision > 0) {
      window.localStorage.setItem(CACHE_REVISION_KEY, String(revision));
      void idbSet('meta:revision', revision, revision);
    }
  } catch {
    // Ignore
  }
}

export function clearStaleContentCaches(): void {
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith('page:') || key.startsWith('series:')) {
      memoryCache.delete(key);
    }
  }
  void idbDeletePrefix(['page:', 'series:']);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CATALOG_PAGES_CACHE_KEY);
    window.localStorage.removeItem(SERIES_DETAIL_CACHE_KEY);
  } catch {
    // Ignore
  }
  if ('caches' in window) {
    void window.caches
      .delete(RUNTIME_CACHE_NAME)
      .catch(() => {});
  }
}

export async function fetchWithSwrCache<T>(
  url: string,
  options?: {maxAgeMs?: number; onFresh?: (data: T) => void},
): Promise<T> {
  const maxAgeMs = options?.maxAgeMs ?? 1000 * 60 * 5;
  const cacheKey = `swr:${url}`;
  const existing = await idbGet<T>(cacheKey);
  const isFresh = existing && Date.now() - existing.savedAt <= maxAgeMs;

  const networkFetch = async (): Promise<T> => {
    const res = await fetch(url, {headers: {Accept: 'application/json'}});
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as T;
    await idbSet(cacheKey, data, readCachedRevision());
    if (typeof window !== 'undefined' && 'caches' in window) {
      try {
        const cache = await window.caches.open(RUNTIME_CACHE_NAME);
        await cache.put(
          url,
          new Response(JSON.stringify(data), {
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'X-Mimi-Cached-At': String(Date.now()),
            },
          }),
        );
      } catch {
        // Ignore CacheStorage quota errors
      }
    }
    return data;
  };

  if (existing?.data) {
    if (!isFresh && (typeof navigator === 'undefined' || navigator.onLine)) {
      void networkFetch()
        .then((fresh) => options?.onFresh?.(fresh))
        .catch(() => {});
    }
    return existing.data;
  }

  return networkFetch();
}


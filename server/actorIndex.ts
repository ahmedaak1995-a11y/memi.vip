import fs from 'fs';
import path from 'path';
import type {
  ActorFilmographyResponse,
  CastMember,
  CustomMediaEntry,
  HomeCatalog,
  MediaItem,
} from '../src/types.ts';

interface IndexedActorEntry {
  name: string;
  normalized: string;
  url?: string;
  photoUrl?: string;
  works: MediaItem[];
  updatedAt: number;
}

interface ActorIndexFile {
  version: number;
  updatedAt: number;
  actors: Record<string, IndexedActorEntry>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const INDEX_FILE = path.join(DATA_DIR, 'actor-index.json');
const ACTOR_RESULT_CACHE = new Map<string, {expiresAt: number; data: ActorFilmographyResponse}>();

let memoryIndex: ActorIndexFile = loadIndexFromDisk();
let lastIndexMtimeMs = getIndexMtimeMs();

function getIndexMtimeMs(): number {
  try {
    return fs.existsSync(INDEX_FILE) ? fs.statSync(INDEX_FILE).mtimeMs : 0;
  } catch {
    return 0;
  }
}

export function reloadActorIndexFromDisk(force = false): ActorIndexFile {
  const mtime = getIndexMtimeMs();
  if (!force && mtime === lastIndexMtimeMs && mtime > 0) {
    return memoryIndex;
  }
  const fresh = loadIndexFromDisk();
  if (Object.keys(fresh.actors).length > 0 || force) {
    memoryIndex = fresh;
    lastIndexMtimeMs = mtime;
    ACTOR_RESULT_CACHE.clear();
  }
  return memoryIndex;
}

function loadIndexFromDisk(): ActorIndexFile {
  try {
    if (!fs.existsSync(INDEX_FILE)) {
      return {version: 1, updatedAt: 0, actors: {}};
    }
    const raw = fs.readFileSync(INDEX_FILE, 'utf8');
    const parsed = JSON.parse(raw) as ActorIndexFile;
    if (parsed && typeof parsed.actors === 'object' && parsed.actors !== null) {
      return parsed;
    }
  } catch {
    // Start fresh if file is missing or unreadable
  }
  return {version: 1, updatedAt: 0, actors: {}};
}

function persistIndexToDisk() {
  try {
    fs.mkdirSync(DATA_DIR, {recursive: true});
    memoryIndex.updatedAt = Date.now();
    const tmp = `${INDEX_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(memoryIndex, null, 2), 'utf8');
    fs.renameSync(tmp, INDEX_FILE);
  } catch {
    // Best-effort persistence
  }
}

export function normalizeActorName(raw: string): string {
  return String(raw || '')
    .replace(/[،,.;:()\[\]{}"'«»]/g, ' ')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function buildActorSlug(name: string): string {
  return String(name || '')
    .replace(/[،,.;:()\[\]{}"'«»]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function canonicalWorkKey(url: string): string {
  return String(url || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?/, '')
    .replace(/\/(yeni-show|show)\//g, '/series/')
    .replace(/\/(yeni-movie|movie)\//g, '/movies/')
    .replace(/\/+$/, '');
}

/**
 * Records a work (series or movie) against every cast member found on its page
 * so our persistent actor index grows continuously as users browse or the sync job runs.
 */
export function recordWorkCast(item: MediaItem, cast: CastMember[]) {
  if (!item?.url || !cast || cast.length === 0) return;
  const key = canonicalWorkKey(item.url);
  let changed = false;

  for (const member of cast) {
    const cleanName = member.name.replace(/،/g, '').trim();
    const norm = normalizeActorName(cleanName);
    if (!norm || norm.length < 2) continue;

    const existing = memoryIndex.actors[norm];
    if (!existing) {
      memoryIndex.actors[norm] = {
        name: cleanName,
        normalized: norm,
        url: member.url,
        ...(member.photoUrl ? {photoUrl: member.photoUrl} : {}),
        works: [{...item}],
        updatedAt: Date.now(),
      };
      changed = true;
    } else {
      if (!existing.url && member.url) {
        existing.url = member.url;
        changed = true;
      }
      if (!existing.photoUrl && member.photoUrl) {
        existing.photoUrl = member.photoUrl;
        changed = true;
      }
      const existingWorkIdx = existing.works.findIndex((w) => canonicalWorkKey(w.url) === key);
      if (existingWorkIdx === -1) {
        existing.works.push({...item});
        existing.updatedAt = Date.now();
        changed = true;
      } else if (item.episodeCount && !existing.works[existingWorkIdx].episodeCount) {
        existing.works[existingWorkIdx] = {
          ...existing.works[existingWorkIdx],
          episodeCount: item.episodeCount,
          ...(item.seasonCount ? {seasonCount: item.seasonCount} : {}),
        };
        changed = true;
      }
    }
  }

  if (changed) {
    persistIndexToDisk();
  }
}

export function getAllIndexedActors(): Array<{name: string; normalized: string; photoUrl?: string; worksCount: number}> {
  return Object.values(memoryIndex.actors).map((a) => ({
    name: a.name,
    normalized: a.normalized,
    ...(a.photoUrl ? {photoUrl: a.photoUrl} : {}),
    worksCount: a.works.length,
  }));
}

export function setActorPhotoByName(name: string, photoUrl: string): boolean {
  const norm = normalizeActorName(name);
  const entry = memoryIndex.actors[norm];
  if (!entry || !photoUrl) return false;
  if (entry.photoUrl === photoUrl) return false;
  entry.photoUrl = photoUrl;
  entry.updatedAt = Date.now();
  persistIndexToDisk();
  return true;
}

export function getActorPhotoByName(name: string): string | undefined {
  reloadActorIndexFromDisk(false);
  const norm = normalizeActorName(name);
  if (!norm) return undefined;
  return memoryIndex.actors[norm]?.photoUrl;
}

export function getActorPhotosMap(): Map<string, string> {
  reloadActorIndexFromDisk(false);
  const map = new Map<string, string>();
  for (const a of Object.values(memoryIndex.actors)) {
    if (a.photoUrl) map.set(a.normalized, a.photoUrl);
  }
  return map;
}

export function getActorIndexStats() {
  reloadActorIndexFromDisk(false);
  const all = Object.values(memoryIndex.actors);
  return {
    actorsCount: all.length,
    photosCount: all.filter((a) => Boolean(a.photoUrl)).length,
    updatedAt: memoryIndex.updatedAt,
  };
}

export function searchIndexedActors(query: string, limit = 24): CastMember[] {
  const normQ = normalizeActorName(query);
  const all = Object.values(memoryIndex.actors);
  const filtered = normQ
    ? all.filter((a) => a.normalized.includes(normQ) || a.name.toLowerCase().includes(query.trim().toLowerCase()))
    : [...all].sort((a, b) => {
        // Prefer actors with real portrait photos first, then most works
        const photoScore = (b.photoUrl ? 1 : 0) - (a.photoUrl ? 1 : 0);
        if (photoScore !== 0) return photoScore;
        return b.works.length - a.works.length;
      });
  return filtered.slice(0, limit).map((a) => ({
    name: a.name,
    ...(a.url ? {url: a.url} : {}),
    ...(a.photoUrl ? {photoUrl: a.photoUrl} : {}),
    worksCount: a.works.length,
  }));
}

export interface FindActorWorksDeps {
  originHost: string;
  fetchTextWithRetry: (
    url: string,
    headers?: Record<string, string>,
    retries?: number,
    timeoutMs?: number,
  ) => Promise<string>;
  parseArticles: (html: string) => MediaItem[];
  detectMaxPageNumber: (html: string) => number;
  customMedia: CustomMediaEntry[];
  loadHomeCatalog: () => Promise<HomeCatalog>;
  hiddenUrlSet: Set<string>;
  enrichEpisodeMeta?: (item: MediaItem) => MediaItem;
  extraIndexedWorks?: (normActorName: string) => MediaItem[];
}

/**
 * Discovers ALL available works (series + movies) for an actor by combining:
 * 1) Direct live upstream actor page (/oyuncu/<slug>/) with pagination
 * 2) Persistent server Actor Index (data/actor-index.json)
 * 3) Custom exclusive media added from the Admin Dashboard
 */
export async function findActorWorks(
  rawName: string,
  rawActorUrl: string | undefined,
  deps: FindActorWorksDeps,
): Promise<ActorFilmographyResponse> {
  const cleanName = String(rawName || '').replace(/،/g, '').trim();
  const norm = normalizeActorName(cleanName);
  const cacheKey = `${norm}::${rawActorUrl || ''}`;
  const cached = ACTOR_RESULT_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const worksMap = new Map<string, MediaItem>();
  const addWork = (item: MediaItem) => {
    if (!item?.url || !item?.title) return;
    const canon = canonicalWorkKey(item.url);
    if (deps.hiddenUrlSet.has(canon)) return;
    if (!worksMap.has(canon)) {
      worksMap.set(canon, item);
    }
  };

  // 1) Local persistent actor index
  const indexed = memoryIndex.actors[norm];
  let resolvedPhotoUrl: string | undefined = indexed?.photoUrl;
  if (indexed) {
    for (const w of indexed.works) addWork(w);
  } else {
    // Soft partial match if Arabic spelling differs slightly (hamza/ta-marbuta)
    for (const entry of Object.values(memoryIndex.actors)) {
      if (
        entry.normalized === norm ||
        (norm.length >= 6 &&
          (entry.normalized.includes(norm) || norm.includes(entry.normalized)))
      ) {
        if (!resolvedPhotoUrl && entry.photoUrl) resolvedPhotoUrl = entry.photoUrl;
        for (const w of entry.works) addWork(w);
      }
    }
  }

  // 1b) Extra indexed works directly from full-catalog.json
  if (deps.extraIndexedWorks) {
    for (const w of deps.extraIndexedWorks(norm)) {
      addWork(w);
    }
  }

  // 2) Custom exclusive media from Admin Dashboard
  for (const entry of deps.customMedia) {
    const matched = (entry.cast || []).some((c) => {
      const cn = normalizeActorName(c);
      return cn === norm || (norm.length >= 5 && cn.includes(norm));
    });
    if (matched) {
      const url = `eilin://custom/${entry.id}`;
      addWork({
        id: Buffer.from(url).toString('base64url'),
        title: entry.title,
        url,
        poster: entry.poster,
        widePoster: entry.widePoster,
        type: entry.type,
        badge: entry.badge,
        description: entry.story,
        isCustom: true,
      });
    }
  }

  // 3) Live upstream /actor/<slug>/ (primary Shooflive) and legacy /oyuncu/<slug>/ filmography discovery (with pagination!)
  const candidateUrls: string[] = [];
  const originNoWww = deps.originHost.replace(/^www\./, '').toLowerCase();
  const isSamePrimaryFamily = (host: string) => {
    const clean = host.replace(/^www\./, '').toLowerCase();
    if (clean === originNoWww) return true;
    const isThreeisk = (h: string) => h === '3ashiq.com' || h === '3iskk.xyz';
    const isShoof = (h: string) => h === 'shooflive.vip' || h === 'shooflive.watch';
    return (isThreeisk(clean) && isThreeisk(originNoWww)) || (isShoof(clean) && isShoof(originNoWww));
  };
  if (rawActorUrl && /^https?:\/\//i.test(rawActorUrl)) {
    try {
      const u = new URL(rawActorUrl);
      if (isSamePrimaryFamily(u.hostname)) {
        candidateUrls.push(u.toString());
      }
    } catch {
      // Ignore malformed URL
    }
  }
  if (indexed?.url && !candidateUrls.includes(indexed.url)) {
    candidateUrls.push(indexed.url);
  }
  if (cleanName) {
    const slug = encodeURIComponent(buildActorSlug(cleanName));
    const actorSlugUrl = `https://${deps.originHost}/actor/${slug}/`;
    if (!candidateUrls.includes(actorSlugUrl)) {
      candidateUrls.push(actorSlugUrl);
    }
    const legacyUrl = `https://${deps.originHost}/oyuncu/${slug}/`;
    if (!candidateUrls.includes(legacyUrl) && !/shooflive\./i.test(deps.originHost)) {
      candidateUrls.push(legacyUrl);
    }
  }

  let resolvedActorUrl = candidateUrls[0];
  for (const actorPageUrl of candidateUrls) {
    try {
      const html = await deps.fetchTextWithRetry(
        actorPageUrl,
        {Referer: `https://${deps.originHost}/`},
        1,
        10000,
      );
      const parsed = deps.parseArticles(html);
      if (parsed.length > 0) {
        resolvedActorUrl = actorPageUrl;
        for (const item of parsed) {
          // Ensure proper classification between series and movie
          const classified: MediaItem = {
            ...item,
            type:
              /فيلم|movie/i.test(item.title) || /\/yeni-movie\//i.test(item.url)
                ? 'movie'
                : 'series',
          };
          addWork(classified);
        }

        // Pull extra pages if the actor has a large filmography
        const maxPage = Math.min(deps.detectMaxPageNumber(html), 4);
        if (maxPage > 1) {
          const base = actorPageUrl.endsWith('/') ? actorPageUrl : `${actorPageUrl}/`;
          const pages = await Promise.allSettled(
            Array.from({length: maxPage - 1}, (_, i) => i + 2).map((p) =>
              deps.fetchTextWithRetry(`${base}page/${p}/`, {Referer: base}, 1, 9000),
            ),
          );
          for (const pr of pages) {
            if (pr.status !== 'fulfilled') continue;
            for (const item of deps.parseArticles(pr.value)) {
              const classified: MediaItem = {
                ...item,
                type:
                  /فيلم|movie/i.test(item.title) || /\/yeni-movie\//i.test(item.url)
                    ? 'movie'
                    : 'series',
              };
              addWork(classified);
            }
          }
        }

        // Save newly discovered works into persistent Actor Index
        for (const work of worksMap.values()) {
          recordWorkCast(work, [{name: cleanName, url: resolvedActorUrl}]);
        }
        break;
      }
    } catch {
      // Try next candidate URL
    }
  }

  // Fallback check against home catalog titles/descriptions if upstream returned nothing
  if (worksMap.size === 0 && norm.length >= 4) {
    try {
      const home = await deps.loadHomeCatalog();
      const pool = [...home.allSeries, ...home.movies];
      for (const item of pool) {
        const desc = normalizeActorName(item.description || '');
        if (desc && desc.includes(norm)) addWork(item);
      }
    } catch {
      // Ignore fallback error
    }
  }

  const works = [...worksMap.values()].map((w) =>
    deps.enrichEpisodeMeta ? deps.enrichEpisodeMeta(w) : w,
  );
  const seriesCount = works.filter((w) => w.type === 'series' || w.type === 'episode').length;
  const moviesCount = works.filter((w) => w.type === 'movie').length;

  const result: ActorFilmographyResponse = {
    ok: true,
    name: indexed?.name || cleanName,
    normalizedName: norm,
    actorUrl: resolvedActorUrl,
    ...(resolvedPhotoUrl ? {photoUrl: resolvedPhotoUrl} : {}),
    total: works.length,
    seriesCount,
    moviesCount,
    works,
    indexedActorsCount: Object.keys(memoryIndex.actors).length,
    updatedAt: Date.now(),
  };

  ACTOR_RESULT_CACHE.set(cacheKey, {
    expiresAt: Date.now() + 10 * 60 * 1000,
    data: result,
  });
  return result;
}

/**
 * Incremental background indexing script that samples series/movies from the catalog
 * and maps every actor name + /oyuncu/ URL to their works inside data/actor-index.json.
 */
export async function runActorIndexScan(params: {
  loadHomeCatalog: () => Promise<HomeCatalog>;
  loadSeriesDetail: (url: string) => Promise<{
    title: string;
    url: string;
    cover: string;
    cast: string[];
    castLinks?: CastMember[];
  }>;
  maxItems?: number;
}): Promise<{scanned: number; actorsCount: number}> {
  const maxItems = Math.max(4, Math.min(40, params.maxItems ?? 18));
  const home = await params.loadHomeCatalog();
  const candidates = [...home.featured, ...home.allSeries].slice(0, 80);

  // Deduplicate URLs
  const seen = new Set<string>();
  const batch: MediaItem[] = [];
  for (const item of candidates) {
    if (item.type !== 'series') continue;
    const key = canonicalWorkKey(item.url);
    if (seen.has(key)) continue;
    seen.add(key);
    batch.push(item);
    if (batch.length >= maxItems) break;
  }

  let scanned = 0;
  for (const item of batch) {
    try {
      const detail = await params.loadSeriesDetail(item.url);
      const members: CastMember[] =
        detail.castLinks && detail.castLinks.length > 0
          ? detail.castLinks
          : (detail.cast || []).map((name) => ({name}));
      if (members.length > 0) {
        recordWorkCast(
          {
            id: item.id,
            title: detail.title || item.title,
            url: detail.url || item.url,
            poster: detail.cover || item.poster,
            type: 'series',
            badge: item.badge,
          },
          members,
        );
      }
      scanned += 1;
    } catch {
      // Continue scanning remaining series
    }
  }

  return {
    scanned,
    actorsCount: Object.keys(memoryIndex.actors).length,
  };
}

export function cleanActorIndexDuplicates(dryRun = false): {
  before: number;
  after: number;
  removed: number;
} {
  let before = 0;
  let after = 0;
  for (const entry of Object.values(memoryIndex.actors)) {
    const works = Array.isArray(entry.works) ? entry.works : [];
    before += works.length;
    const seen = new Set<string>();
    const unique: MediaItem[] = [];
    for (const w of works) {
      if (!w || !w.url) continue;
      const key = canonicalWorkKey(w.url);
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(w);
    }
    after += unique.length;
    if (!dryRun && unique.length !== works.length) {
      entry.works = unique;
    }
  }
  const removed = Math.max(0, before - after);
  if (!dryRun && removed > 0) {
    persistIndexToDisk();
  }
  return {before, after, removed};
}

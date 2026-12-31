import type {SourceSectionResponse} from '../types.ts';

const SECTION_SESSION_PREFIX = 'mimi_sec_v1:';
const memoryCache = new Map<string, SourceSectionResponse>();
const inflightMap = new Map<string, Promise<SourceSectionResponse | null>>();
const MAX_MEM_ENTRIES = 28;
const SESSION_TTL_MS = 30 * 60 * 1000;

function readSession(key: string): SourceSectionResponse | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SECTION_SESSION_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {savedAt?: number; data?: SourceSectionResponse};
    if (!parsed?.data || !Array.isArray(parsed.data.items)) return null;
    if (Date.now() - (parsed.savedAt || 0) > SESSION_TTL_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeSession(key: string, data: SourceSectionResponse): void {
  if (typeof window === 'undefined') return;
  try {
    // Only cache compact-enough lists in sessionStorage (skip huge archives > 700 items to stay well under quota)
    if (data.items.length > 700) return;
    window.sessionStorage.setItem(
      SECTION_SESSION_PREFIX + key,
      JSON.stringify({savedAt: Date.now(), data}),
    );
  } catch {
    // Quota full or storage disabled — memory cache still works at 0ms
  }
}

export function getCachedSectionClient(cacheKey: string): SourceSectionResponse | null {
  const mem = memoryCache.get(cacheKey);
  if (mem) return mem;
  const sess = readSession(cacheKey);
  if (sess) {
    memoryCache.set(cacheKey, sess);
    return sess;
  }
  return null;
}

export function setCachedSectionClient(cacheKey: string, data: SourceSectionResponse): void {
  if (memoryCache.size >= MAX_MEM_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  memoryCache.set(cacheKey, data);
  writeSession(cacheKey, data);
}

/**
 * Silently warms up a section in memory/session cache on hover, touchstart, or idle
 * so tapping into Turkish/Arabic/Foreign/Movies sections renders instantaneously (0ms).
 */
export function prefetchSectionClient(
  sectionId: string,
  mode: 'page' | 'all' = 'all',
  page = 1,
): void {
  if (!sectionId || typeof fetch === 'undefined') return;
  const cacheKey = mode === 'all' ? `full:${sectionId}` : `p:${sectionId}:${page}`;
  if (getCachedSectionClient(cacheKey) || inflightMap.has(cacheKey)) return;

  const params = new URLSearchParams({
    id: sectionId,
    mode,
    page: String(page),
  });

  const p = fetch(`/api/section?${params.toString()}`)
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as SourceSectionResponse;
      if (data?.ok && Array.isArray(data.items) && data.items.length > 0) {
        setCachedSectionClient(cacheKey, data);
        return data;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      inflightMap.delete(cacheKey);
    });

  inflightMap.set(cacheKey, p);
}

export function clearSectionClientCache(): void {
  memoryCache.clear();
  if (typeof window === 'undefined') return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(SECTION_SESSION_PREFIX)) toRemove.push(k);
    }
    for (const k of toRemove) window.sessionStorage.removeItem(k);
  } catch {
    // ignore
  }
}

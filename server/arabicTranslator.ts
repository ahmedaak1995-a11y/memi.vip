import fs from 'node:fs';
import path from 'node:path';

const CACHE_FILE = path.join(process.cwd(), 'data', 'story-translations.json');
const MAX_TRANSLATE_CHARS = 2400;

interface TranslationStore {
  version: number;
  updatedAt: number;
  items: Record<string, string>;
}

let memoryCache: TranslationStore | null = null;
const inFlight = new Map<string, Promise<string>>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function loadCache(): TranslationStore {
  if (memoryCache) return memoryCache;
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) as Partial<TranslationStore>;
      if (parsed && typeof parsed.items === 'object' && parsed.items) {
        memoryCache = {
          version: 1,
          updatedAt: Number(parsed.updatedAt) || 0,
          items: parsed.items,
        };
        return memoryCache;
      }
    }
  } catch {
    // Initialize fresh cache if file unreadable
  }
  memoryCache = {version: 1, updatedAt: 0, items: {}};
  return memoryCache;
}

function scheduleSave(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flushTranslationCache();
  }, 1200);
}

export function flushTranslationCache(): void {
  if (!memoryCache) return;
  try {
    fs.mkdirSync(path.dirname(CACHE_FILE), {recursive: true});
    const tmp = `${CACHE_FILE}.tmp.${process.pid}`;
    memoryCache.updatedAt = Date.now();
    fs.writeFileSync(tmp, JSON.stringify(memoryCache, null, 2), 'utf8');
    fs.renameSync(tmp, CACHE_FILE);
  } catch {
    // Non-blocking disk write
  }
}

export function hasArabicText(text: string): boolean {
  if (!text) return false;
  const arabicMatches = text.match(/[\u0600-\u06FF]/g) || [];
  const latinMatches = text.match(/[A-Za-z]/g) || [];
  if (arabicMatches.length >= 12 && arabicMatches.length >= latinMatches.length * 0.45) {
    return true;
  }
  return arabicMatches.length > 0 && latinMatches.length === 0;
}

export function needsArabicTranslation(text: string): boolean {
  const clean = (text || '').trim();
  if (clean.length < 18) return false;
  if (hasArabicText(clean)) return false;
  const latinMatches = clean.match(/[A-Za-z]/g) || [];
  return latinMatches.length >= 12;
}

function cleanTranslatedText(raw: string): string {
  return raw
    .replace(/\s*(موقع\s*)?(قصة\s*عشق|3iskk?\.?\w*|3ashiq\.?\w*|3isko\.?\w*|عشق\s*اون\s*لاين)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function makeKey(text: string): string {
  return text.trim().replace(/\s+/g, ' ').slice(0, 260).toLowerCase();
}

async function fetchClients5TranslateAr(text: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const endpoint =
      'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=ar&q=' +
      encodeURIComponent(text);
    const res = await fetch(endpoint, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    let joined = '';
    if (Array.isArray(data)) {
      if (typeof data[0] === 'string') {
        joined = data[0];
      } else if (Array.isArray(data[0]) && typeof data[0][0] === 'string') {
        joined = data.map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join(' ');
      }
    }
    const cleaned = cleanTranslatedText(joined);
    return cleaned.length >= 12 && hasArabicText(cleaned) ? cleaned : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGoogleTranslateAr(text: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const endpoint =
      'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ar&dt=t&q=' +
      encodeURIComponent(text);
    const res = await fetch(endpoint, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
    const joined = data[0]
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('');
    const cleaned = cleanTranslatedText(joined);
    return cleaned.length >= 12 && hasArabicText(cleaned) ? cleaned : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchMyMemoryAr(text: string): Promise<string | null> {
  const sample = text.slice(0, 480);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const endpoint =
      'https://api.mymemory.translated.net/get?langpair=en|ar&q=' + encodeURIComponent(sample);
    const res = await fetch(endpoint, {signal: controller.signal});
    if (!res.ok) return null;
    const data = (await res.json()) as {responseData?: {translatedText?: string}};
    const raw = data?.responseData?.translatedText;
    if (typeof raw !== 'string') return null;
    const cleaned = cleanTranslatedText(raw);
    return cleaned.length >= 12 && hasArabicText(cleaned) ? cleaned : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function ensureArabicStory(rawStory: string): Promise<string> {
  const original = cleanTranslatedText(rawStory || '');
  if (!needsArabicTranslation(original)) {
    return original;
  }

  const cache = loadCache();
  const key = makeKey(original);
  const cached = cache.items[key];
  if (cached && hasArabicText(cached)) {
    return cached;
  }

  const existing = inFlight.get(key);
  if (existing) return existing;

  const clipped = original.slice(0, MAX_TRANSLATE_CHARS);
  const task = (async () => {
    try {
      const translated =
        (await fetchClients5TranslateAr(clipped)) ||
        (await fetchGoogleTranslateAr(clipped)) ||
        (await fetchMyMemoryAr(clipped));
      if (translated) {
        cache.items[key] = translated;
        scheduleSave();
        return translated;
      }
      return original;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, task);
  return task;
}

export function getCachedArabicStory(rawStory: string): string {
  const original = cleanTranslatedText(rawStory || '');
  if (!needsArabicTranslation(original)) return original;
  const cache = loadCache();
  const hit = cache.items[makeKey(original)];
  return hit && hasArabicText(hit) ? hit : original;
}

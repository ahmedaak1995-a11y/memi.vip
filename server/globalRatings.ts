import fs from 'fs';
import path from 'path';
import type {GlobalRatingInfo, MediaItem} from '../src/types.ts';

interface GlobalRatingsDiskFile {
  version: number;
  updatedAt: number;
  byUrl: Record<string, GlobalRatingInfo>;
  byTitle: Record<string, GlobalRatingInfo>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const RATINGS_FILE = path.join(DATA_DIR, 'global-ratings.json');

let memoryStore: GlobalRatingsDiskFile = {
  version: 1,
  updatedAt: 0,
  byUrl: {},
  byTitle: {},
};
let lastMtimeMs = 0;

function canonicalizeUrl(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?/, '')
    .replace(/\/(yeni-show|show)\//g, '/series/')
    .replace(/\/(yeni-movie|movie)\//g, '/movies/')
    .replace(/\/+$/, '');
}

export function normalizeTitleForRating(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/^\s*(مسلسل|فيلم|انمي|أنمي|كرتون|برنامج)\s+/i, '')
    .replace(/الحلقة\s*\d+.*$/i, '')
    .replace(/حلقة\s*\d+.*$/i, '')
    .replace(/الموسم\s*[\u0600-\u06FF\d]+.*$/i, '')
    .replace(/الجزء\s*[\u0600-\u06FF\d]+.*$/i, '')
    .replace(/\b(مدبلج|مدبلجة|مترجم|مترجمة|كامل|كاملة|اون\s*لاين|أون\s*لاين|hd|4k|uhd|web-?dl|bluray)\b/gi, ' ')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function reloadGlobalRatingsFromDisk(force = false): GlobalRatingsDiskFile {
  try {
    if (!fs.existsSync(RATINGS_FILE)) {
      return memoryStore;
    }
    const stat = fs.statSync(RATINGS_FILE);
    if (!force && stat.mtimeMs === lastMtimeMs && lastMtimeMs > 0) {
      return memoryStore;
    }
    const raw = fs.readFileSync(RATINGS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<GlobalRatingsDiskFile>;
    if (parsed && typeof parsed === 'object') {
      memoryStore = {
        version: Number(parsed.version) || 1,
        updatedAt: Number(parsed.updatedAt) || Date.now(),
        byUrl: parsed.byUrl && typeof parsed.byUrl === 'object' ? parsed.byUrl : {},
        byTitle: parsed.byTitle && typeof parsed.byTitle === 'object' ? parsed.byTitle : {},
      };
      lastMtimeMs = stat.mtimeMs;
    }
  } catch {
    // Keep existing in-memory ratings if file is mid-write or invalid
  }
  return memoryStore;
}

// Initial load
reloadGlobalRatingsFromDisk(true);

export function getGlobalRating(url?: string, title?: string): GlobalRatingInfo | undefined {
  reloadGlobalRatingsFromDisk(false);
  if (url) {
    const key = canonicalizeUrl(url);
    const hit = memoryStore.byUrl[key];
    if (hit && (hit.imdbRating || hit.tvmazeRating)) return hit;
  }
  if (title) {
    const norm = normalizeTitleForRating(title);
    if (norm) {
      const hit = memoryStore.byTitle[norm];
      if (hit && (hit.imdbRating || hit.tvmazeRating)) return hit;
      // Soft prefix match for episode titles that contain the series title
      for (const [k, v] of Object.entries(memoryStore.byTitle)) {
        if (k.length >= 4 && (norm === k || norm.startsWith(`${k} `) || k.startsWith(`${norm} `))) {
          if (v && (v.imdbRating || v.tvmazeRating)) return v;
        }
      }
    }
  }
  return undefined;
}

export function attachGlobalRatingToItem<T extends MediaItem>(item: T): T {
  const info = getGlobalRating(item.url, item.title);
  if (!info) return item;
  const best = info.imdbRating || info.tvmazeRating;
  return {
    ...item,
    ...(best ? {imdbRating: best} : {}),
    globalRating: info,
  };
}

export function attachGlobalRatings<T extends MediaItem>(items: T[]): T[] {
  reloadGlobalRatingsFromDisk(false);
  if (!items || items.length === 0) return items;
  if (Object.keys(memoryStore.byUrl).length === 0 && Object.keys(memoryStore.byTitle).length === 0) {
    return items;
  }
  return items.map((item) => attachGlobalRatingToItem(item));
}

export function getGlobalRatingsSummary() {
  reloadGlobalRatingsFromDisk(false);
  return {
    updatedAt: memoryStore.updatedAt,
    totalUrls: Object.keys(memoryStore.byUrl).length,
    totalTitles: Object.keys(memoryStore.byTitle).length,
    byUrl: memoryStore.byUrl,
    byTitle: memoryStore.byTitle,
  };
}

import fs from 'fs';
import path from 'path';
import type {MediaItem} from '../src/types.ts';
import {getGlobalRating, normalizeTitleForRating} from './globalRatings.ts';

export interface ProductionDateEntry {
  url: string;
  title: string;
  type: 'series' | 'movie';
  year: number;
  date: string;
  timestamp: number;
  exact: boolean;
  confidence: number;
  source: string;
  updatedAt: number;
}

interface ProductionDatesDiskFile {
  version: number;
  updatedAt: number;
  stats?: {
    totalIndexed: number;
    exactDates: number;
    seriesTotal: number;
    seriesDated: number;
    moviesTotal: number;
    moviesDated: number;
  };
  byUrl: Record<string, ProductionDateEntry>;
  byTitle: Record<string, ProductionDateEntry>;
  newestFirst: ProductionDateEntry[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const PROD_DATES_FILE = path.join(DATA_DIR, 'production-dates.json');

let memoryStore: ProductionDatesDiskFile = {
  version: 1,
  updatedAt: 0,
  byUrl: {},
  byTitle: {},
  newestFirst: [],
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

function normalizeTitleKey(raw: string): string {
  return normalizeTitleForRating(raw)
    .replace(/\b(19|20)\d{2}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function reloadProductionDatesFromDisk(force = false): ProductionDatesDiskFile {
  try {
    if (!fs.existsSync(PROD_DATES_FILE)) {
      return memoryStore;
    }
    const stat = fs.statSync(PROD_DATES_FILE);
    if (!force && stat.mtimeMs === lastMtimeMs && lastMtimeMs > 0) {
      return memoryStore;
    }
    const raw = fs.readFileSync(PROD_DATES_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ProductionDatesDiskFile>;
    if (parsed && typeof parsed === 'object') {
      memoryStore = {
        version: Number(parsed.version) || 1,
        updatedAt: Number(parsed.updatedAt) || Date.now(),
        ...(parsed.stats ? {stats: parsed.stats} : {}),
        byUrl: parsed.byUrl && typeof parsed.byUrl === 'object' ? parsed.byUrl : {},
        byTitle: parsed.byTitle && typeof parsed.byTitle === 'object' ? parsed.byTitle : {},
        newestFirst: Array.isArray(parsed.newestFirst) ? parsed.newestFirst : [],
      };
      lastMtimeMs = stat.mtimeMs;
    }
  } catch {
    // Keep existing in-memory index if file is mid-write
  }
  return memoryStore;
}

reloadProductionDatesFromDisk(true);

function parseTimestampFromDateString(dateStr?: string): number {
  if (!dateStr) return 0;
  const m = String(dateStr).match(/\b((?:19|20)\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (!m) return 0;
  return parseInt(m[1], 10) * 10000 + parseInt(m[2], 10) * 100 + parseInt(m[3], 10);
}

export function getProductionDateInfo(
  url?: string,
  title?: string,
): {year?: number; date?: string; timestamp: number; exact?: boolean; source?: string} | undefined {
  reloadProductionDatesFromDisk(false);
  if (url) {
    const ck = canonicalizeUrl(url);
    const hit = memoryStore.byUrl[ck];
    if (hit && hit.timestamp > 0) {
      return {
        year: hit.year,
        date: hit.date,
        timestamp: hit.timestamp,
        exact: hit.exact,
        source: hit.source,
      };
    }
  }
  if (title) {
    const tk = normalizeTitleKey(title);
    if (tk) {
      const hit = memoryStore.byTitle[tk];
      if (hit && hit.timestamp > 0) {
        return {
          year: hit.year,
          date: hit.date,
          timestamp: hit.timestamp,
          exact: hit.exact,
          source: hit.source,
        };
      }
    }
  }
  // Fallback: global-ratings.json
  const rating = getGlobalRating(url, title);
  if (rating) {
    const rDate = (rating as {releaseDate?: string}).releaseDate;
    const rTs = parseTimestampFromDateString(rDate);
    if (rTs > 0) {
      return {
        year: Math.floor(rTs / 10000),
        date: rDate,
        timestamp: rTs,
        exact: true,
        source: rating.source || 'rating',
      };
    }
    if (typeof rating.year === 'number' && rating.year >= 1960 && rating.year <= 2030) {
      return {
        year: rating.year,
        date: `${rating.year}-01-01`,
        timestamp: rating.year * 10000 + 101,
        exact: false,
        source: rating.source || 'rating',
      };
    }
  }
  // Fallback: year embedded in title
  if (title) {
    const ym = title.match(/\b(20[0-2]\d|19[6-9]\d)\b/);
    if (ym) {
      const y = parseInt(ym[1], 10);
      return {
        year: y,
        date: `${y}-01-01`,
        timestamp: y * 10000 + 101,
        exact: false,
        source: 'title_year',
      };
    }
  }
  return undefined;
}

export function attachProductionDateToItem<T extends MediaItem>(item: T): T {
  const info = getProductionDateInfo(item.url, item.title);
  if (!info || !info.year) return item;
  return {
    ...item,
    releaseYear: item.releaseYear || info.year,
    ...(info.date ? {releaseDate: item.releaseDate || info.date} : {}),
    releaseTimestamp: item.releaseTimestamp || info.timestamp,
  };
}

export function sortItemsByProductionDateNewestFirst<T extends MediaItem>(items: T[]): T[] {
  if (!items || items.length === 0) return items;
  reloadProductionDatesFromDisk(false);
  const enriched = items.map((item, idx) => {
    const info = getProductionDateInfo(item.url, item.title);
    const nextItem: T =
      info && info.year
        ? {
            ...item,
            releaseYear: item.releaseYear || info.year,
            ...(info.date ? {releaseDate: item.releaseDate || info.date} : {}),
            releaseTimestamp: item.releaseTimestamp || info.timestamp,
          }
        : item;
    const score =
      nextItem.releaseTimestamp ||
      parseTimestampFromDateString(nextItem.releaseDate) ||
      (typeof nextItem.releaseYear === 'number' ? nextItem.releaseYear * 10000 + 101 : 0);
    return {item: nextItem, idx, score, exact: info?.exact ? 1 : 0};
  });

  enriched.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.exact !== a.exact) return b.exact - a.exact;
    return a.idx - b.idx;
  });

  return enriched.map((e) => e.item);
}

export function getProductionDatesSummary(limit = 120) {
  reloadProductionDatesFromDisk(false);
  return {
    updatedAt: memoryStore.updatedAt,
    stats: memoryStore.stats || {
      totalIndexed: memoryStore.newestFirst.length,
      exactDates: memoryStore.newestFirst.filter((x) => x.exact).length,
      seriesTotal: 0,
      seriesDated: 0,
      moviesTotal: 0,
      moviesDated: 0,
    },
    newestFirst: memoryStore.newestFirst.slice(0, Math.max(1, Math.min(500, limit))),
  };
}

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  MediaComment,
  MediaRatingSummary,
  SupportTicket,
  VisitorStats,
} from '../src/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const COMMUNITY_FILE = path.join(DATA_DIR, 'community.json');
const STATS_FILE = path.join(DATA_DIR, 'stats.json');
const SUPPORT_FILE = path.join(DATA_DIR, 'support.json');
const VISITOR_BASELINE = 617000;

interface CommunityStoreData {
  comments: MediaComment[];
  targetLikes: Record<string, number>;
  targetRatings: Record<string, number[]>;
}

interface StatsStoreData {
  totalVisitors: number;
  dailyCounts: Record<string, number>;
  lastUpdatedAt: number;
}

interface SupportStoreData {
  tickets: SupportTicket[];
}

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true, mode: 0o700});
  }
}

function atomicWriteJson(filePath: string, data: unknown) {
  try {
    ensureDir();
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), {encoding: 'utf8', mode: 0o600});
    fs.renameSync(tmp, filePath);
  } catch {
    // Non-fatal fallback keeps state in memory
  }
}

function readJson<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed as T;
  } catch {
    // Use fallback
  }
  return fallback;
}

function sanitizePlainText(input: unknown, maxLen: number): string {
  return String(input ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function normalizeTargetKey(raw: string): string {
  const clean = String(raw || '').trim();
  const hash = crypto.createHash('sha1').update(clean.toLowerCase()).digest('hex').slice(0, 20);
  return `t_${hash}`;
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatVisitorCount(count: number): string {
  const safe = Math.max(VISITOR_BASELINE, Math.floor(Number(count) || VISITOR_BASELINE));
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  }
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(safe % 1000 === 0 ? 0 : 1).replace(/\.0$/, '')}K`;
  }
  return String(safe);
}

// ---------- In-Memory Hydrated Stores ----------
const communityStore: CommunityStoreData = (() => {
  const loaded = readJson<Partial<CommunityStoreData>>(COMMUNITY_FILE, {});
  return {
    comments: Array.isArray(loaded.comments) ? loaded.comments : [],
    targetLikes: loaded.targetLikes && typeof loaded.targetLikes === 'object' ? loaded.targetLikes : {},
    targetRatings:
      loaded.targetRatings && typeof loaded.targetRatings === 'object' ? loaded.targetRatings : {},
  };
})();

const statsStore: StatsStoreData = (() => {
  const loaded = readJson<Partial<StatsStoreData>>(STATS_FILE, {});
  const total = Math.max(VISITOR_BASELINE, Number(loaded.totalVisitors) || VISITOR_BASELINE);
  return {
    totalVisitors: total,
    dailyCounts: loaded.dailyCounts && typeof loaded.dailyCounts === 'object' ? loaded.dailyCounts : {},
    lastUpdatedAt: Number(loaded.lastUpdatedAt) || Date.now(),
  };
})();

const supportStore: SupportStoreData = (() => {
  const loaded = readJson<Partial<SupportStoreData>>(SUPPORT_FILE, {});
  return {
    tickets: Array.isArray(loaded.tickets) ? loaded.tickets : [],
  };
})();

// Active visitor session tracker (in-memory sliding window: 5 min)
const activeSessions = new Map<string, number>();

function pruneActiveSessions() {
  const cutoff = Date.now() - 5 * 60 * 1000;
  for (const [id, ts] of activeSessions.entries()) {
    if (ts < cutoff) activeSessions.delete(id);
  }
}

// ---------- Community API Helpers ----------
export function getMediaCommunitySummary(rawTargetKey: string): MediaRatingSummary {
  const key = rawTargetKey.startsWith('t_') ? rawTargetKey : normalizeTargetKey(rawTargetKey);
  const comments = communityStore.comments
    .filter((c) => c.targetKey === key)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 120);
  const ratings = Array.isArray(communityStore.targetRatings[key])
    ? communityStore.targetRatings[key]
    : [];
  const totalRatings = ratings.length;
  const averageRating =
    totalRatings > 0
      ? Number((ratings.reduce((s, r) => s + r, 0) / totalRatings).toFixed(1))
      : 0;

  return {
    targetKey: key,
    averageRating,
    totalRatings,
    likesCount: Math.max(0, Number(communityStore.targetLikes[key]) || 0),
    commentsCount: comments.length,
    comments,
  };
}

export function addGuestComment(input: {
  targetKey: string;
  targetTitle?: string;
  targetKind?: 'episode' | 'season' | 'movie' | 'series';
  authorName?: string;
  text: string;
  rating?: number;
}): {ok: boolean; comment?: MediaComment; summary?: MediaRatingSummary; error?: string} {
  const key = input.targetKey.startsWith('t_')
    ? input.targetKey.slice(0, 64)
    : normalizeTargetKey(input.targetKey);
  const text = sanitizePlainText(input.text, 600);
  if (text.length < 2) {
    return {ok: false, error: 'يرجى كتابة تعليق لا يقل عن حرفين'};
  }
  const authorName = sanitizePlainText(input.authorName, 48) || 'مشاهد ميمي';
  const targetTitle = sanitizePlainText(input.targetTitle, 140) || undefined;
  const targetKind: MediaComment['targetKind'] =
    input.targetKind && ['episode', 'season', 'movie', 'series'].includes(input.targetKind)
      ? input.targetKind
      : 'episode';

  let cleanRating: number | undefined;
  if (typeof input.rating === 'number' && Number.isFinite(input.rating)) {
    const r = Math.round(input.rating);
    if (r >= 1 && r <= 5) {
      cleanRating = r;
      if (!Array.isArray(communityStore.targetRatings[key])) {
        communityStore.targetRatings[key] = [];
      }
      communityStore.targetRatings[key].push(r);
      if (communityStore.targetRatings[key].length > 5000) {
        communityStore.targetRatings[key] = communityStore.targetRatings[key].slice(-5000);
      }
    }
  }

  const comment: MediaComment = {
    id: `c_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    targetKey: key,
    targetTitle,
    targetKind,
    authorName,
    text,
    ...(cleanRating ? {rating: cleanRating} : {}),
    likes: 0,
    createdAt: Date.now(),
  };

  communityStore.comments.unshift(comment);
  if (communityStore.comments.length > 5000) {
    communityStore.comments.length = 5000;
  }
  atomicWriteJson(COMMUNITY_FILE, communityStore);

  return {
    ok: true,
    comment,
    summary: getMediaCommunitySummary(key),
  };
}

export function addTargetLike(rawTargetKey: string): MediaRatingSummary {
  const key = rawTargetKey.startsWith('t_')
    ? rawTargetKey.slice(0, 64)
    : normalizeTargetKey(rawTargetKey);
  communityStore.targetLikes[key] = (Number(communityStore.targetLikes[key]) || 0) + 1;
  atomicWriteJson(COMMUNITY_FILE, communityStore);
  return getMediaCommunitySummary(key);
}

export function addTargetRating(rawTargetKey: string, rating: number): {ok: boolean; summary?: MediaRatingSummary; error?: string} {
  const r = Math.round(Number(rating));
  if (!Number.isFinite(r) || r < 1 || r > 5) {
    return {ok: false, error: 'التقييم يجب أن يكون بين 1 و 5 نجوم'};
  }
  const key = rawTargetKey.startsWith('t_')
    ? rawTargetKey.slice(0, 64)
    : normalizeTargetKey(rawTargetKey);
  if (!Array.isArray(communityStore.targetRatings[key])) {
    communityStore.targetRatings[key] = [];
  }
  communityStore.targetRatings[key].push(r);
  if (communityStore.targetRatings[key].length > 5000) {
    communityStore.targetRatings[key] = communityStore.targetRatings[key].slice(-5000);
  }
  atomicWriteJson(COMMUNITY_FILE, communityStore);
  return {ok: true, summary: getMediaCommunitySummary(key)};
}

export function likeGuestComment(commentId: string): {ok: boolean; comment?: MediaComment} {
  const target = communityStore.comments.find((c) => c.id === commentId);
  if (!target) return {ok: false};
  target.likes = Math.max(0, (Number(target.likes) || 0) + 1);
  atomicWriteJson(COMMUNITY_FILE, communityStore);
  return {ok: true, comment: target};
}

export function listAllCommentsForAdmin(limit = 200): MediaComment[] {
  return communityStore.comments.slice(0, Math.min(500, Math.max(1, limit)));
}

export function deleteCommentByAdmin(commentId: string): boolean {
  const idx = communityStore.comments.findIndex((c) => c.id === commentId);
  if (idx === -1) return false;
  communityStore.comments.splice(idx, 1);
  atomicWriteJson(COMMUNITY_FILE, communityStore);
  return true;
}

// ---------- Visitor Counter (starts at 617,000 / 617K) ----------
export function recordVisitorHit(sessionId?: string): VisitorStats {
  const now = Date.now();
  const safeSession = sanitizePlainText(sessionId, 80) || crypto.randomBytes(6).toString('hex');
  const isNewSession = !activeSessions.has(safeSession);
  activeSessions.set(safeSession, now);
  pruneActiveSessions();

  if (isNewSession) {
    const day = todayKey();
    statsStore.totalVisitors = Math.max(VISITOR_BASELINE, statsStore.totalVisitors + 1);
    statsStore.dailyCounts[day] = (Number(statsStore.dailyCounts[day]) || 0) + 1;
    statsStore.lastUpdatedAt = now;

    // Keep last 30 days of daily breakdown
    const keys = Object.keys(statsStore.dailyCounts).sort();
    while (keys.length > 30) {
      const oldest = keys.shift();
      if (oldest) delete statsStore.dailyCounts[oldest];
    }
    atomicWriteJson(STATS_FILE, statsStore);
  }

  return getVisitorStats();
}

export function getVisitorStats(): VisitorStats {
  pruneActiveSessions();
  const day = todayKey();
  const dailyHistory = Object.entries(statsStore.dailyCounts)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-14)
    .map(([date, visits]) => ({date, visits}));
  if (dailyHistory.length === 0) {
    dailyHistory.push({date: day, visits: 1});
  }
  const total = Math.max(VISITOR_BASELINE, statsStore.totalVisitors);
  return {
    totalVisitors: total,
    displayCount: formatVisitorCount(total),
    todayVisitors: Math.max(1, Number(statsStore.dailyCounts[day]) || 1),
    onlineNow: Math.max(1, activeSessions.size),
    lastUpdatedAt: statsStore.lastUpdatedAt || Date.now(),
    dailyHistory,
  };
}

// ---------- 24/7 Support Tickets ----------
export function createSupportTicket(input: {
  name?: string;
  contact?: string;
  category?: 'playback' | 'request' | 'technical' | 'general';
  message: string;
}): {ok: boolean; ticket?: SupportTicket; error?: string} {
  const message = sanitizePlainText(input.message, 1000);
  if (message.length < 6) {
    return {ok: false, error: 'يرجى كتابة تفاصيل رسالتك بوضوح (6 أحرف على الأقل)'};
  }
  const ticket: SupportTicket = {
    id: `sup_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    name: sanitizePlainText(input.name, 60) || 'مشاهد ميمي',
    contact: sanitizePlainText(input.contact, 120) || 'غير محدد',
    category:
      input.category && ['playback', 'request', 'technical', 'general'].includes(input.category)
        ? input.category
        : 'general',
    message,
    status: 'open',
    createdAt: Date.now(),
  };
  supportStore.tickets.unshift(ticket);
  if (supportStore.tickets.length > 500) {
    supportStore.tickets.length = 500;
  }
  atomicWriteJson(SUPPORT_FILE, supportStore);
  return {ok: true, ticket};
}

export function listSupportTickets(): SupportTicket[] {
  return supportStore.tickets.slice(0, 200);
}

export function updateSupportTicketStatus(ticketId: string, status: 'open' | 'resolved'): boolean {
  const t = supportStore.tickets.find((item) => item.id === ticketId);
  if (!t) return false;
  t.status = status;
  atomicWriteJson(SUPPORT_FILE, supportStore);
  return true;
}

export function deleteSupportTicket(ticketId: string): boolean {
  const idx = supportStore.tickets.findIndex((item) => item.id === ticketId);
  if (idx === -1) return false;
  supportStore.tickets.splice(idx, 1);
  atomicWriteJson(SUPPORT_FILE, supportStore);
  return true;
}

// ---------- App Download Counter (starts above 518,000) ----------
export type AppDownloadPlatform = 'mobile' | 'tablet' | 'tv';

export interface AppDownloadStats {
  totalDownloads: number;
  displayCount: string;
  byPlatform: Record<AppDownloadPlatform, number>;
  lastUpdatedAt: number;
}

const DOWNLOAD_STATS_FILE = path.join(DATA_DIR, 'download-stats.json');
const DOWNLOAD_BASELINE_PLATFORM: Record<AppDownloadPlatform, number> = {
  mobile: 328400,
  tablet: 94120,
  tv: 95900,
};
const DOWNLOAD_BASELINE =
  DOWNLOAD_BASELINE_PLATFORM.mobile +
  DOWNLOAD_BASELINE_PLATFORM.tablet +
  DOWNLOAD_BASELINE_PLATFORM.tv; // 518,420

interface DownloadStatsStoreData {
  totalDownloads: number;
  byPlatform: Record<AppDownloadPlatform, number>;
  lastUpdatedAt: number;
}

const downloadStatsStore: DownloadStatsStoreData = (() => {
  const loaded = readJson<Partial<DownloadStatsStoreData>>(DOWNLOAD_STATS_FILE, {});
  const mobile = Math.max(
    DOWNLOAD_BASELINE_PLATFORM.mobile,
    Math.floor(Number(loaded.byPlatform?.mobile) || DOWNLOAD_BASELINE_PLATFORM.mobile),
  );
  const tablet = Math.max(
    DOWNLOAD_BASELINE_PLATFORM.tablet,
    Math.floor(Number(loaded.byPlatform?.tablet) || DOWNLOAD_BASELINE_PLATFORM.tablet),
  );
  const tv = Math.max(
    DOWNLOAD_BASELINE_PLATFORM.tv,
    Math.floor(Number(loaded.byPlatform?.tv) || DOWNLOAD_BASELINE_PLATFORM.tv),
  );
  const computedTotal = mobile + tablet + tv;
  const totalDownloads = Math.max(
    DOWNLOAD_BASELINE,
    computedTotal,
    Math.floor(Number(loaded.totalDownloads) || DOWNLOAD_BASELINE),
  );
  return {
    totalDownloads,
    byPlatform: {mobile, tablet, tv},
    lastUpdatedAt: Number(loaded.lastUpdatedAt) || Date.now(),
  };
})();

export function getAppDownloadStats(): AppDownloadStats {
  const total = Math.max(DOWNLOAD_BASELINE, downloadStatsStore.totalDownloads);
  return {
    totalDownloads: total,
    displayCount: total.toLocaleString('en-US'),
    byPlatform: {...downloadStatsStore.byPlatform},
    lastUpdatedAt: downloadStatsStore.lastUpdatedAt || Date.now(),
  };
}

export function recordAppDownload(platform: AppDownloadPlatform): AppDownloadStats {
  const safePlatform: AppDownloadPlatform =
    platform === 'tablet' || platform === 'tv' ? platform : 'mobile';
  downloadStatsStore.byPlatform[safePlatform] =
    Math.max(DOWNLOAD_BASELINE_PLATFORM[safePlatform], downloadStatsStore.byPlatform[safePlatform]) + 1;
  downloadStatsStore.totalDownloads =
    downloadStatsStore.byPlatform.mobile +
    downloadStatsStore.byPlatform.tablet +
    downloadStatsStore.byPlatform.tv;
  downloadStatsStore.lastUpdatedAt = Date.now();
  atomicWriteJson(DOWNLOAD_STATS_FILE, downloadStatsStore);
  return getAppDownloadStats();
}


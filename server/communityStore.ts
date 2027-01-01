import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  MediaComment,
  MediaRatingSummary,
  SupportTicket,
  VisitorStats,
} from '../src/types.ts';
import {
  DEFAULT_DOWNLOAD_PAGE_CONFIG,
  cloneDefaultDownloadPageConfig,
  type DownloadDeviceConfig,
  type DownloadHighlightItem,
  type DownloadPageConfig,
} from '../src/lib/downloadPageConfig.ts';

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
  const readCount = (val: unknown, fallback: number) => {
    const n = Math.floor(Number(val));
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const hasSaved = Boolean(loaded && loaded.byPlatform && typeof loaded.byPlatform === 'object');
  const mobile = hasSaved
    ? readCount(loaded.byPlatform?.mobile, DOWNLOAD_BASELINE_PLATFORM.mobile)
    : DOWNLOAD_BASELINE_PLATFORM.mobile;
  const tablet = hasSaved
    ? readCount(loaded.byPlatform?.tablet, DOWNLOAD_BASELINE_PLATFORM.tablet)
    : DOWNLOAD_BASELINE_PLATFORM.tablet;
  const tv = hasSaved
    ? readCount(loaded.byPlatform?.tv, DOWNLOAD_BASELINE_PLATFORM.tv)
    : DOWNLOAD_BASELINE_PLATFORM.tv;
  const totalDownloads = hasSaved ? mobile + tablet + tv : DOWNLOAD_BASELINE;
  return {
    totalDownloads,
    byPlatform: {mobile, tablet, tv},
    lastUpdatedAt: Number(loaded.lastUpdatedAt) || Date.now(),
  };
})();

export function getAppDownloadStats(): AppDownloadStats {
  const total = Math.max(
    0,
    downloadStatsStore.byPlatform.mobile +
      downloadStatsStore.byPlatform.tablet +
      downloadStatsStore.byPlatform.tv,
  );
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
    Math.max(0, downloadStatsStore.byPlatform[safePlatform]) + 1;
  downloadStatsStore.totalDownloads =
    downloadStatsStore.byPlatform.mobile +
    downloadStatsStore.byPlatform.tablet +
    downloadStatsStore.byPlatform.tv;
  downloadStatsStore.lastUpdatedAt = Date.now();
  atomicWriteJson(DOWNLOAD_STATS_FILE, downloadStatsStore);
  return getAppDownloadStats();
}

// ---------- Hidden APK Download Target Config (Server-Only, Never Exposed Publicly) ----------
export const DEFAULT_HIDDEN_APK_URL = 'https://api.betadrop.app/api/guest/download/QsghJE';
const DOWNLOAD_CONFIG_FILE = path.join(DATA_DIR, 'download-config.json');

interface DownloadConfigStoreData {
  targetUrl: string;
  pageConfig?: DownloadPageConfig;
  updatedAt: number;
}

function sanitizeImageUrl(raw: unknown): string {
  const s = String(raw ?? '').trim().slice(0, 800);
  if (!s) return '';
  if (/^\/(?!\/)[a-zA-Z0-9_./-]+$/.test(s)) return s;
  if (isSafePublicHttpsUrl(s)) return s;
  return '';
}

function sanitizeDeviceConfig(
  raw: Partial<DownloadDeviceConfig> | undefined,
  fallback: DownloadDeviceConfig,
): DownloadDeviceConfig {
  const steps = Array.isArray(raw?.steps) && raw.steps.length > 0
    ? raw.steps.slice(0, 4).map((st, idx) => ({
        num: sanitizePlainText(st?.num, 6) || String(idx + 1).padStart(2, '0'),
        title: sanitizePlainText(st?.title, 120) || fallback.steps[idx]?.title || '',
        detail: sanitizePlainText(st?.detail, 320) || fallback.steps[idx]?.detail || '',
      }))
    : fallback.steps.map((s) => ({...s}));

  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : fallback.enabled,
    title: sanitizePlainText(raw?.title, 80) || fallback.title,
    shortLabel: sanitizePlainText(raw?.shortLabel, 40) || fallback.shortLabel,
    subtitle: sanitizePlainText(raw?.subtitle, 260) || fallback.subtitle,
    actionLabel: sanitizePlainText(raw?.actionLabel, 50) || fallback.actionLabel,
    compatibility: sanitizePlainText(raw?.compatibility, 80) || fallback.compatibility,
    steps,
  };
}

function sanitizeDownloadPageConfig(raw: Partial<DownloadPageConfig> | undefined): DownloadPageConfig {
  const def = cloneDefaultDownloadPageConfig();
  if (!raw || typeof raw !== 'object') return def;

  const highlights: DownloadHighlightItem[] =
    Array.isArray(raw.highlights) && raw.highlights.length > 0
      ? raw.highlights.slice(0, 6).map((item, idx) => ({
          title: sanitizePlainText(item?.title, 80) || def.highlights[idx]?.title || '',
          desc: sanitizePlainText(item?.desc, 260) || def.highlights[idx]?.desc || '',
        }))
      : def.highlights;

  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : def.enabled,
    showInHeader: typeof raw.showInHeader === 'boolean' ? raw.showInHeader : def.showInHeader,
    badgeText: sanitizePlainText(raw.badgeText, 80) || def.badgeText,
    pageTitle: sanitizePlainText(raw.pageTitle, 100) || def.pageTitle,
    pageSubtitle: sanitizePlainText(raw.pageSubtitle, 200) || def.pageSubtitle,
    heroTitle: sanitizePlainText(raw.heroTitle, 120) || def.heroTitle,
    heroDescription: sanitizePlainText(raw.heroDescription, 420) || def.heroDescription,
    ctaLabel: sanitizePlainText(raw.ctaLabel, 60) || def.ctaLabel,
    secondaryCtaLabel: sanitizePlainText(raw.secondaryCtaLabel, 60) || def.secondaryCtaLabel,
    metaStrip: sanitizePlainText(raw.metaStrip, 200) || def.metaStrip,
    showCounter: typeof raw.showCounter === 'boolean' ? raw.showCounter : def.showCounter,
    counterLabel: sanitizePlainText(raw.counterLabel, 140) || def.counterLabel,
    showPlatformCounts:
      typeof raw.showPlatformCounts === 'boolean' ? raw.showPlatformCounts : def.showPlatformCounts,
    showShowcaseImage:
      typeof raw.showShowcaseImage === 'boolean' ? raw.showShowcaseImage : def.showShowcaseImage,
    showcaseImageUrl: sanitizeImageUrl(raw.showcaseImageUrl),
    showInstallGuide:
      typeof raw.showInstallGuide === 'boolean' ? raw.showInstallGuide : def.showInstallGuide,
    showHighlights: typeof raw.showHighlights === 'boolean' ? raw.showHighlights : def.showHighlights,
    showDownloadNotice:
      typeof raw.showDownloadNotice === 'boolean' ? raw.showDownloadNotice : def.showDownloadNotice,
    downloadNoticeText: sanitizePlainText(raw.downloadNoticeText, 260) || def.downloadNoticeText,
    devices: {
      mobile: sanitizeDeviceConfig(raw.devices?.mobile, def.devices.mobile),
      tablet: sanitizeDeviceConfig(raw.devices?.tablet, def.devices.tablet),
      tv: sanitizeDeviceConfig(raw.devices?.tv, def.devices.tv),
    },
    highlights,
  };
}

export function isSafePublicHttpsUrl(rawUrl: string): boolean {
  const candidate = String(rawUrl || '').trim();
  if (!candidate || candidate.length > 1000) return false;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host || (!host.includes('.') && !host.includes(':'))) return false;
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      /^127\./.test(host) ||
      /^0\./.test(host) ||
      /^10\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
      /^(fc|fd|fe80|::ffff:)/i.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

const downloadConfigStore: DownloadConfigStoreData = (() => {
  const loaded = readJson<Partial<DownloadConfigStoreData>>(DOWNLOAD_CONFIG_FILE, {});
  const loadedUrl = typeof loaded.targetUrl === 'string' ? loaded.targetUrl.trim() : '';
  const validLoaded = loadedUrl && isSafePublicHttpsUrl(loadedUrl) ? loadedUrl : '';
  return {
    targetUrl: validLoaded || '',
    pageConfig: loaded.pageConfig
      ? sanitizeDownloadPageConfig(loaded.pageConfig)
      : cloneDefaultDownloadPageConfig(),
    updatedAt: Number(loaded.updatedAt) || 0,
  };
})();

export function getHiddenDownloadConfig(): {
  targetUrl: string;
  defaultUrl: string;
  source: 'admin' | 'env' | 'default';
  updatedAt: number;
} {
  if (downloadConfigStore.targetUrl && isSafePublicHttpsUrl(downloadConfigStore.targetUrl)) {
    return {
      targetUrl: downloadConfigStore.targetUrl,
      defaultUrl: DEFAULT_HIDDEN_APK_URL,
      source: 'admin',
      updatedAt: downloadConfigStore.updatedAt || Date.now(),
    };
  }
  const envUrl = (process.env.MIMI_APK_URL || '').trim();
  if (envUrl && isSafePublicHttpsUrl(envUrl)) {
    return {
      targetUrl: envUrl,
      defaultUrl: DEFAULT_HIDDEN_APK_URL,
      source: 'env',
      updatedAt: downloadConfigStore.updatedAt || Date.now(),
    };
  }
  return {
    targetUrl: DEFAULT_HIDDEN_APK_URL,
    defaultUrl: DEFAULT_HIDDEN_APK_URL,
    source: 'default',
    updatedAt: downloadConfigStore.updatedAt || Date.now(),
  };
}

export function setHiddenDownloadUrl(rawUrl: string): {
  ok: boolean;
  error?: string;
  config?: ReturnType<typeof getHiddenDownloadConfig>;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!isSafePublicHttpsUrl(trimmed)) {
    return {
      ok: false,
      error: 'يرجى إدخال رابط HTTPS خارجي صحيح وآمن (بدون روابط محلية أو داخلية)',
    };
  }
  downloadConfigStore.targetUrl = trimmed;
  downloadConfigStore.updatedAt = Date.now();
  atomicWriteJson(DOWNLOAD_CONFIG_FILE, downloadConfigStore);
  return {ok: true, config: getHiddenDownloadConfig()};
}

export function resetHiddenDownloadUrl(): ReturnType<typeof getHiddenDownloadConfig> {
  downloadConfigStore.targetUrl = '';
  downloadConfigStore.updatedAt = Date.now();
  atomicWriteJson(DOWNLOAD_CONFIG_FILE, downloadConfigStore);
  return getHiddenDownloadConfig();
}

export function getDownloadPageConfig(): DownloadPageConfig {
  return downloadConfigStore.pageConfig || DEFAULT_DOWNLOAD_PAGE_CONFIG;
}

export function updateDownloadPageConfig(
  raw: Partial<DownloadPageConfig>,
): DownloadPageConfig {
  const current = getDownloadPageConfig();
  const merged: Partial<DownloadPageConfig> = {
    ...current,
    ...raw,
    devices: {
      mobile: {...current.devices.mobile, ...(raw.devices?.mobile || {})},
      tablet: {...current.devices.tablet, ...(raw.devices?.tablet || {})},
      tv: {...current.devices.tv, ...(raw.devices?.tv || {})},
    },
    highlights: Array.isArray(raw.highlights) ? raw.highlights : current.highlights,
  };
  downloadConfigStore.pageConfig = sanitizeDownloadPageConfig(merged);
  downloadConfigStore.updatedAt = Date.now();
  atomicWriteJson(DOWNLOAD_CONFIG_FILE, downloadConfigStore);
  return downloadConfigStore.pageConfig;
}

export function resetDownloadPageConfig(): DownloadPageConfig {
  downloadConfigStore.pageConfig = cloneDefaultDownloadPageConfig();
  downloadConfigStore.updatedAt = Date.now();
  atomicWriteJson(DOWNLOAD_CONFIG_FILE, downloadConfigStore);
  return downloadConfigStore.pageConfig;
}

export function setAppDownloadCounts(input: {
  mobile?: number;
  tablet?: number;
  tv?: number;
  reset?: boolean;
}): AppDownloadStats {
  if (input.reset) {
    downloadStatsStore.byPlatform = {...DOWNLOAD_BASELINE_PLATFORM};
  } else {
    const cleanNum = (v: unknown, fallback: number) => {
      const n = Math.floor(Number(v));
      if (!Number.isFinite(n) || n < 0) return fallback;
      return Math.min(999_999_999, n);
    };
    downloadStatsStore.byPlatform = {
      mobile: cleanNum(input.mobile, downloadStatsStore.byPlatform.mobile),
      tablet: cleanNum(input.tablet, downloadStatsStore.byPlatform.tablet),
      tv: cleanNum(input.tv, downloadStatsStore.byPlatform.tv),
    };
  }
  downloadStatsStore.totalDownloads =
    downloadStatsStore.byPlatform.mobile +
    downloadStatsStore.byPlatform.tablet +
    downloadStatsStore.byPlatform.tv;
  downloadStatsStore.lastUpdatedAt = Date.now();
  atomicWriteJson(DOWNLOAD_STATS_FILE, downloadStatsStore);
  return {
    totalDownloads: downloadStatsStore.totalDownloads,
    displayCount: downloadStatsStore.totalDownloads.toLocaleString('en-US'),
    byPlatform: {...downloadStatsStore.byPlatform},
    lastUpdatedAt: downloadStatsStore.lastUpdatedAt,
  };
}




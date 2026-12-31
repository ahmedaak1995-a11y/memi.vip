import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {Request, Response} from 'express';
import type {MediaItem} from '../src/types.ts';
import {parseCookies} from './adminAuth.ts';

export type SocialPlatform = 'tiktok' | 'instagram';
export type SocialEventKind = 'episode' | 'series' | 'movie';
export type SocialPostStatus = 'published' | 'queued' | 'failed' | 'skipped';
export type BrandCardTheme = 'crimson' | 'gold' | 'noir';
export type BrandCardRatio = '9:16' | '4:5';

export interface SocialPublisherSettings {
  enabled: boolean;
  autoPublishTikTok: boolean;
  autoPublishInstagram: boolean;
  publishEpisodes: boolean;
  publishSeries: boolean;
  publishMovies: boolean;
  captionTemplate: string;
  hashtags: string;
  brandTagline: string;
  brandFooter: string;
  defaultTheme: BrandCardTheme;
  defaultRatio: BrandCardRatio;
  publicBaseUrl: string;
}

export interface SocialPostLogEntry {
  id: string;
  eventKey: string;
  eventKind: SocialEventKind;
  title: string;
  episodeNumber?: string | number;
  posterUrl?: string;
  watchUrl: string;
  caption: string;
  platforms: SocialPlatform[];
  status: SocialPostStatus;
  theme: BrandCardTheme;
  ratio: BrandCardRatio;
  details: string;
  permalink?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SocialAccountSummary {
  platform: SocialPlatform;
  configured: boolean;
  connected: boolean;
  username?: string;
  displayName?: string;
  avatarUrl?: string;
  connectedAt?: number;
  expiresAt?: number;
  callbackUrl: string;
  missingEnvKeys: string[];
}

interface PendingSocialState {
  platform: SocialPlatform;
  nonceHash: string;
  codeVerifier?: string;
  expiresAt: number;
}

interface ConnectedTokenSession {
  platform: SocialPlatform;
  accessToken: string;
  refreshToken?: string;
  externalUserId?: string;
  username?: string;
  displayName?: string;
  avatarUrl?: string;
  connectedAt: number;
  expiresAt: number;
}

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 500;
const MAX_LOG_ENTRIES = 120;
const MAX_SEEN_EVENTS = 600;
const SOCIAL_STATE_COOKIE = 'mimi_social_oauth_nonce';

const CONFIG_FILE = path.resolve(process.cwd(), 'data', 'social-publisher-config.json');

const DEFAULT_SETTINGS: SocialPublisherSettings = {
  enabled: true,
  autoPublishTikTok: true,
  autoPublishInstagram: true,
  publishEpisodes: true,
  publishSeries: true,
  publishMovies: true,
  captionTemplate:
    '🔥 {badge}\n🎬 {title}\n{episodeLine}\n✨ جودة عالية بدون إعلانات — شاهد الآن على منصة ميمي!\n\n🔗 {url}\n\n{hashtags}',
  hashtags: '#ميمي #مسلسلات_تركية #دراما_تركية #افلام_مترجمة #MimiTV #حلقات_جديدة',
  brandTagline: 'حلقة جديدة الآن على منصة ميمي',
  brandFooter: 'شاهد بجودة 4K بدون إعلانات',
  defaultTheme: 'crimson',
  defaultRatio: '9:16',
  publicBaseUrl: '',
};

interface PersistedSocialConfig {
  settings: SocialPublisherSettings;
  seenEventKeys: string[];
  logs: SocialPostLogEntry[];
}

// Keep OAuth tokens and pending CSRF states strictly in memory (never written to disk).
const globalSocialStore = globalThis as typeof globalThis & {
  __mimiSocialPendingStates?: Map<string, PendingSocialState>;
  __mimiSocialSessions?: Map<SocialPlatform, ConnectedTokenSession>;
  __mimiSocialConfig?: PersistedSocialConfig;
};

const pendingStates = (globalSocialStore.__mimiSocialPendingStates ??= new Map());
const tokenSessions = (globalSocialStore.__mimiSocialSessions ??= new Map());

function loadPersistedConfig(): PersistedSocialConfig {
  if (globalSocialStore.__mimiSocialConfig) {
    return globalSocialStore.__mimiSocialConfig;
  }
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) as Partial<PersistedSocialConfig>;
      const merged: PersistedSocialConfig = {
        settings: {...DEFAULT_SETTINGS, ...(raw.settings || {})},
        seenEventKeys: Array.isArray(raw.seenEventKeys) ? raw.seenEventKeys.slice(-MAX_SEEN_EVENTS) : [],
        logs: Array.isArray(raw.logs) ? raw.logs.slice(0, MAX_LOG_ENTRIES) : [],
      };
      globalSocialStore.__mimiSocialConfig = merged;
      return merged;
    }
  } catch {
    // Ignore malformed config and fall back to defaults
  }
  const fresh: PersistedSocialConfig = {
    settings: {...DEFAULT_SETTINGS},
    seenEventKeys: [],
    logs: [],
  };
  globalSocialStore.__mimiSocialConfig = fresh;
  return fresh;
}

function persistConfig(cfg: PersistedSocialConfig): void {
  globalSocialStore.__mimiSocialConfig = cfg;
  try {
    const dir = path.dirname(CONFIG_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, {recursive: true});
    const tmp = `${CONFIG_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2));
    fs.renameSync(tmp, CONFIG_FILE);
  } catch {
    // Non-fatal in ephemeral containers
  }
}

export function getAppUrl(): string {
  const raw = (process.env['APP_URL'] || '').trim() || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  try {
    return new URL(getAppUrl()).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export function isAllowedSocialOrigin(req: Request): boolean {
  const originHeader = (req.get('origin') || '').trim();
  if (!originHeader) return false;
  const expected = getExpectedOrigin();
  if (originHeader === expected) return true;
  // In local dev without APP_URL configured, permit matching Host origin
  if (!process.env['APP_URL']) {
    const host = (req.get('x-forwarded-host') || req.get('host') || '').trim();
    const proto = (req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
    if (host && originHeader === `${proto}://${host}`) return true;
  }
  return false;
}

function sanitizeHttpUrl(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function sha256Base64Url(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('base64url');
}

function getCallbackPath(platform: SocialPlatform): string {
  return platform === 'tiktok' ? '/auth/tiktok/callback' : '/auth/instagram/callback';
}

export function getSocialRedirectUri(platform: SocialPlatform): string {
  return `${getAppUrl()}${getCallbackPath(platform)}`;
}

function getPlatformEnvKeys(platform: SocialPlatform): {
  clientId: string;
  clientSecret: string;
  idKey: string;
  secretKey: string;
} {
  if (platform === 'tiktok') {
    const idKey = 'TIKTOK_CLIENT_KEY';
    const secretKey = 'TIKTOK_CLIENT_SECRET';
    return {
      clientId: (process.env[idKey] || '').trim(),
      clientSecret: (process.env[secretKey] || '').trim(),
      idKey,
      secretKey,
    };
  }
  const idKey = 'INSTAGRAM_CLIENT_ID';
  const secretKey = 'INSTAGRAM_CLIENT_SECRET';
  return {
    clientId: (process.env[idKey] || '').trim(),
    clientSecret: (process.env[secretKey] || '').trim(),
    idKey,
    secretKey,
  };
}

function getActiveSession(platform: SocialPlatform): ConnectedTokenSession | null {
  const session = tokenSessions.get(platform);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    tokenSessions.delete(platform);
    return null;
  }
  return session;
}

export function getSocialAccountSummary(platform: SocialPlatform): SocialAccountSummary {
  const env = getPlatformEnvKeys(platform);
  const missingEnvKeys: string[] = [];
  if (!env.clientId) missingEnvKeys.push(env.idKey);
  if (!env.clientSecret) missingEnvKeys.push(env.secretKey);
  const session = getActiveSession(platform);
  return {
    platform,
    configured: missingEnvKeys.length === 0,
    connected: Boolean(session),
    username: session?.username,
    displayName: session?.displayName,
    avatarUrl: session?.avatarUrl,
    connectedAt: session?.connectedAt,
    expiresAt: session?.expiresAt,
    callbackUrl: getSocialRedirectUri(platform),
    missingEnvKeys,
  };
}

export function getSocialSettings(): SocialPublisherSettings {
  return {...loadPersistedConfig().settings};
}

export function updateSocialSettings(partial: Partial<SocialPublisherSettings>): SocialPublisherSettings {
  const cfg = loadPersistedConfig();
  const next: SocialPublisherSettings = {
    enabled: typeof partial.enabled === 'boolean' ? partial.enabled : cfg.settings.enabled,
    autoPublishTikTok:
      typeof partial.autoPublishTikTok === 'boolean'
        ? partial.autoPublishTikTok
        : cfg.settings.autoPublishTikTok,
    autoPublishInstagram:
      typeof partial.autoPublishInstagram === 'boolean'
        ? partial.autoPublishInstagram
        : cfg.settings.autoPublishInstagram,
    publishEpisodes:
      typeof partial.publishEpisodes === 'boolean' ? partial.publishEpisodes : cfg.settings.publishEpisodes,
    publishSeries:
      typeof partial.publishSeries === 'boolean' ? partial.publishSeries : cfg.settings.publishSeries,
    publishMovies:
      typeof partial.publishMovies === 'boolean' ? partial.publishMovies : cfg.settings.publishMovies,
    captionTemplate:
      typeof partial.captionTemplate === 'string'
        ? partial.captionTemplate.slice(0, 1200)
        : cfg.settings.captionTemplate,
    hashtags: typeof partial.hashtags === 'string' ? partial.hashtags.slice(0, 400) : cfg.settings.hashtags,
    brandTagline:
      typeof partial.brandTagline === 'string' ? partial.brandTagline.slice(0, 100) : cfg.settings.brandTagline,
    brandFooter:
      typeof partial.brandFooter === 'string' ? partial.brandFooter.slice(0, 100) : cfg.settings.brandFooter,
    defaultTheme:
      partial.defaultTheme === 'gold' || partial.defaultTheme === 'noir' || partial.defaultTheme === 'crimson'
        ? partial.defaultTheme
        : cfg.settings.defaultTheme,
    defaultRatio:
      partial.defaultRatio === '4:5' || partial.defaultRatio === '9:16'
        ? partial.defaultRatio
        : cfg.settings.defaultRatio,
    publicBaseUrl:
      typeof partial.publicBaseUrl === 'string'
        ? sanitizeHttpUrl(partial.publicBaseUrl)
        : cfg.settings.publicBaseUrl,
  };
  cfg.settings = next;
  persistConfig(cfg);
  return {...next};
}

export function getSocialStatusPayload() {
  const cfg = loadPersistedConfig();
  return {
    ok: true,
    appUrl: getAppUrl(),
    settings: {...cfg.settings},
    accounts: {
      tiktok: getSocialAccountSummary('tiktok'),
      instagram: getSocialAccountSummary('instagram'),
    },
    logs: cfg.logs.slice(0, 80),
    stats: {
      totalEvents: cfg.logs.length,
      publishedCount: cfg.logs.filter((l) => l.status === 'published').length,
      queuedCount: cfg.logs.filter((l) => l.status === 'queued').length,
      failedCount: cfg.logs.filter((l) => l.status === 'failed').length,
      seenCount: cfg.seenEventKeys.length,
    },
  };
}

function appendStateNonceCookie(res: Response, platform: SocialPlatform, nonce: string): void {
  const callbackPath = getCallbackPath(platform);
  res.append(
    'Set-Cookie',
    `${SOCIAL_STATE_COOKIE}=${encodeURIComponent(nonce)}; Path=${callbackPath}; HttpOnly; Secure; SameSite=None; Max-Age=600`,
  );
}

function clearStateNonceCookie(res: Response, platform: SocialPlatform): void {
  const callbackPath = getCallbackPath(platform);
  res.append(
    'Set-Cookie',
    `${SOCIAL_STATE_COOKIE}=; Path=${callbackPath}; HttpOnly; Secure; SameSite=None; Max-Age=0`,
  );
}

function createSocialOAuthState(platform: SocialPlatform): {
  state: string;
  nonce: string;
  codeVerifier?: string;
} {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldest = pendingStates.keys().next().value;
    if (!oldest) break;
    pendingStates.delete(oldest);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const codeVerifier = platform === 'tiktok' ? crypto.randomBytes(48).toString('base64url') : undefined;
  pendingStates.set(state, {
    platform,
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });
  return {state, nonce, codeVerifier};
}

function consumeSocialOAuthState(
  platform: SocialPlatform,
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): PendingSocialState | null {
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState); // Single-use
  if (entry.platform !== platform || entry.expiresAt <= Date.now()) return null;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (expectedBuf.length !== actualBuf.length) return null;
  if (!crypto.timingSafeEqual(expectedBuf, actualBuf)) return null;
  return entry;
}

export function buildSocialAuthUrl(
  platform: SocialPlatform,
  res: Response,
): {ok: true; url: string} | {ok: false; error: string; missingEnvKeys: string[]} {
  const env = getPlatformEnvKeys(platform);
  const missingEnvKeys: string[] = [];
  if (!env.clientId) missingEnvKeys.push(env.idKey);
  if (!env.clientSecret) missingEnvKeys.push(env.secretKey);
  if (missingEnvKeys.length > 0) {
    return {
      ok: false,
      error: `يلزم إضافة مفاتيح التطبيق (${missingEnvKeys.join(', ')}) في الإعدادات (Settings > Secrets) لتفعيل الربط المباشر.`,
      missingEnvKeys,
    };
  }

  const {state, nonce, codeVerifier} = createSocialOAuthState(platform);
  appendStateNonceCookie(res, platform, nonce);
  const redirectUri = getSocialRedirectUri(platform);

  if (platform === 'tiktok') {
    const url = new URL('https://www.tiktok.com/v2/auth/authorize/');
    url.searchParams.set('client_key', env.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'user.info.basic,video.publish,video.upload');
    url.searchParams.set('state', state);
    if (codeVerifier) {
      url.searchParams.set('code_challenge', sha256Base64Url(codeVerifier));
      url.searchParams.set('code_challenge_method', 'S256');
    }
    return {ok: true, url: url.toString()};
  }

  // Instagram Login (Graph API v21+)
  const url = new URL('https://www.instagram.com/oauth/authorize');
  url.searchParams.set('client_id', env.clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'instagram_business_basic,instagram_business_content_publish');
  url.searchParams.set('state', state);
  return {ok: true, url: url.toString()};
}

function renderCallbackHtml(platform: SocialPlatform, success: boolean, errorMessage?: string): string {
  const payload = success
    ? {type: 'OAUTH_AUTH_SUCCESS', platform}
    : {
        type: 'OAUTH_AUTH_ERROR',
        platform,
        error: errorMessage || 'تعذر إكمال الربط مع المنصة.',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const titleAr = platform === 'tiktok' ? 'تيك توك' : 'إنستغرام';
  const statusAr = success
    ? `تم ربط حساب ${titleAr} بنجاح! سيتم إغلاق هذه النافذة تلقائياً.`
    : `لم يكتمل الربط مع ${titleAr}. يمكنك إغلاق هذه النافذة والمحاولة مجدداً.`;

  return `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>ربط ${titleAr} | منصة ميمي</title>
    <style>
      body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0d0d11;color:#f4f4f6;font-family:system-ui,-apple-system,sans-serif;text-align:center;padding:24px;}
      .card{max-width:420px;padding:28px;border-radius:18px;background:#181820;border:1px solid rgba(255,255,255,0.1);}
      h1{font-size:18px;margin:0 0 10px;color:${success ? '#34d399' : '#fb7185'};}
      p{font-size:14px;line-height:1.7;color:#d4d4d8;margin:0;}
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${success ? '✓ تم الربط بنجاح' : 'تعذر إكمال الربط'}</h1>
      <p>${statusAr}</p>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          setTimeout(function () { window.close(); }, 300);
        } else {
          window.location.href = '/admin';
        }
      })();
    </script>
  </body>
</html>`;
}

export async function handleSocialOAuthCallback(
  platform: SocialPlatform,
  req: Request,
  res: Response,
): Promise<void> {
  const incomingState = typeof req.query.state === 'string' ? req.query.state : undefined;
  const incomingCode = typeof req.query.code === 'string' ? req.query.code : undefined;
  const incomingError = typeof req.query.error === 'string' ? req.query.error : undefined;
  const cookies = parseCookies(req);
  const nonceCookie = cookies[SOCIAL_STATE_COOKIE];

  clearStateNonceCookie(res, platform);

  if (incomingError) {
    res.status(400).type('html').send(renderCallbackHtml(platform, false, 'تم إلغاء التفويض من المنصة.'));
    return;
  }

  const stateEntry = consumeSocialOAuthState(platform, incomingState, nonceCookie);
  if (!stateEntry || !incomingCode) {
    res
      .status(400)
      .type('html')
      .send(renderCallbackHtml(platform, false, 'انتهت صلاحية جلسة الربط أو لم يتم التحقق من الأمان.'));
    return;
  }

  const env = getPlatformEnvKeys(platform);
  if (!env.clientId || !env.clientSecret) {
    res
      .status(500)
      .type('html')
      .send(renderCallbackHtml(platform, false, 'مفاتيح التطبيق غير مهيأة على الخادم.'));
    return;
  }

  const redirectUri = getSocialRedirectUri(platform);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    if (platform === 'tiktok') {
      const body = new URLSearchParams({
        client_key: env.clientId,
        client_secret: env.clientSecret,
        code: incomingCode,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
      });
      if (stateEntry.codeVerifier) {
        body.set('code_verifier', stateEntry.codeVerifier);
      }

      const tokenResp = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body,
        signal: controller.signal,
      });
      const tokenJson = (await tokenResp.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        open_id?: string;
        error_description?: string;
      };
      if (!tokenResp.ok || !tokenJson.access_token) {
        res
          .status(400)
          .type('html')
          .send(renderCallbackHtml(platform, false, tokenJson.error_description || 'فشل تبادل رمز تيك توك.'));
        return;
      }

      let displayName = 'حساب تيك توك مرتبط';
      let username: string | undefined;
      let avatarUrl: string | undefined;
      try {
        const userResp = await fetch(
          'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url,username',
          {
            headers: {Authorization: `Bearer ${tokenJson.access_token}`},
            signal: controller.signal,
          },
        );
        if (userResp.ok) {
          const userData = (await userResp.json()) as {
            data?: {user?: {display_name?: string; username?: string; avatar_url?: string}};
          };
          const u = userData.data?.user;
          if (u?.display_name) displayName = u.display_name;
          if (u?.username) username = u.username;
          if (u?.avatar_url) avatarUrl = sanitizeHttpUrl(u.avatar_url);
        }
      } catch {
        // Optional profile lookup failure is non-fatal
      }

      tokenSessions.set('tiktok', {
        platform: 'tiktok',
        accessToken: tokenJson.access_token,
        refreshToken: tokenJson.refresh_token,
        externalUserId: tokenJson.open_id,
        username,
        displayName,
        avatarUrl,
        connectedAt: Date.now(),
        expiresAt: Date.now() + Math.max(3600, Number(tokenJson.expires_in || 86400)) * 1000,
      });
    } else {
      const form = new URLSearchParams({
        client_id: env.clientId,
        client_secret: env.clientSecret,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
        code: incomingCode,
      });
      const tokenResp = await fetch('https://api.instagram.com/oauth/access_token', {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body: form,
        signal: controller.signal,
      });
      const tokenJson = (await tokenResp.json()) as {
        access_token?: string;
        user_id?: string | number;
        error_message?: string;
      };
      if (!tokenResp.ok || !tokenJson.access_token) {
        res
          .status(400)
          .type('html')
          .send(renderCallbackHtml(platform, false, tokenJson.error_message || 'فشل تبادل رمز إنستغرام.'));
        return;
      }

      let accessToken = tokenJson.access_token;
      let expiresInSec = 3600;
      try {
        const llUrl = new URL('https://graph.instagram.com/access_token');
        llUrl.searchParams.set('grant_type', 'ig_exchange_token');
        llUrl.searchParams.set('client_secret', env.clientSecret);
        llUrl.searchParams.set('access_token', accessToken);
        const llResp = await fetch(llUrl.toString(), {signal: controller.signal});
        if (llResp.ok) {
          const llData = (await llResp.json()) as {access_token?: string; expires_in?: number};
          if (llData.access_token) accessToken = llData.access_token;
          if (llData.expires_in) expiresInSec = llData.expires_in;
        }
      } catch {
        // Keep short-lived token if long-lived exchange fails
      }

      let username: string | undefined;
      let displayName = 'حساب إنستغرام مرتبط';
      let avatarUrl: string | undefined;
      let externalUserId = tokenJson.user_id ? String(tokenJson.user_id) : undefined;
      try {
        const meResp = await fetch(
          `https://graph.instagram.com/v21.0/me?fields=id,username,name,profile_picture_url&access_token=${encodeURIComponent(accessToken)}`,
          {signal: controller.signal},
        );
        if (meResp.ok) {
          const me = (await meResp.json()) as {
            id?: string;
            username?: string;
            name?: string;
            profile_picture_url?: string;
          };
          if (me.id) externalUserId = me.id;
          if (me.username) username = me.username;
          if (me.name) displayName = me.name;
          if (me.profile_picture_url) avatarUrl = sanitizeHttpUrl(me.profile_picture_url);
        }
      } catch {
        // Non-fatal
      }

      tokenSessions.set('instagram', {
        platform: 'instagram',
        accessToken,
        externalUserId,
        username,
        displayName,
        avatarUrl,
        connectedAt: Date.now(),
        expiresAt: Date.now() + Math.max(3600, expiresInSec) * 1000,
      });
    }

    res.status(200).type('html').send(renderCallbackHtml(platform, true));
  } catch {
    res
      .status(500)
      .type('html')
      .send(renderCallbackHtml(platform, false, 'تعذر الاتصال بخادم المنصة لإكمال الربط.'));
  } finally {
    clearTimeout(timeout);
  }
}

export function disconnectSocialAccount(platform: SocialPlatform): void {
  tokenSessions.delete(platform);
}

export function buildBrandedCaption(
  item: Pick<MediaItem, 'title' | 'episodeNumber' | 'type' | 'url'>,
  eventKind: SocialEventKind,
  settings: SocialPublisherSettings,
): string {
  const badge =
    eventKind === 'movie'
      ? 'فيلم جديد مترجم الآن!'
      : eventKind === 'series'
        ? 'مسلسل جديد على منصة ميمي!'
        : item.episodeNumber
          ? `الحلقة ${item.episodeNumber} متوفرة الآن!`
          : 'حلقة جديدة متوفرة الآن!';
  const episodeLine =
    eventKind === 'episode' && item.episodeNumber
      ? `📺 الحلقة رقم ${item.episodeNumber} بجودة عالية`
      : eventKind === 'movie'
        ? '🎞️ فيلم حصري مترجم للعربية'
        : '📺 جميع الحلقات متوفرة الآن';
  const baseUrl = sanitizeHttpUrl(settings.publicBaseUrl) || getAppUrl();
  const watchUrl = `${baseUrl}/?item=${encodeURIComponent(item.url)}`;

  return settings.captionTemplate
    .replaceAll('{badge}', badge)
    .replaceAll('{title}', item.title || 'عمل جديد على منصة ميمي')
    .replaceAll('{episode}', item.episodeNumber ? String(item.episodeNumber) : '')
    .replaceAll('{episodeLine}', episodeLine)
    .replaceAll('{url}', watchUrl)
    .replaceAll('{hashtags}', settings.hashtags || '')
    .trim();
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function renderBrandedCardSvg(params: {
  title: string;
  badge: string;
  episodeText?: string;
  tagline?: string;
  footer?: string;
  theme?: BrandCardTheme;
  ratio?: BrandCardRatio;
}): string {
  const ratio = params.ratio === '4:5' ? '4:5' : '9:16';
  const width = 1080;
  const height = ratio === '4:5' ? 1350 : 1920;
  const theme = params.theme || 'crimson';
  const accent = theme === 'gold' ? '#f5c451' : theme === 'noir' ? '#e4e4e7' : '#ff2d4b';
  const accentDark = theme === 'gold' ? '#7a520c' : theme === 'noir' ? '#27272a' : '#8a061c';
  const title = escapeXml((params.title || 'ميمي | عالم المسلسلات والأفلام').slice(0, 72));
  const badge = escapeXml((params.badge || 'حلقة جديدة').slice(0, 36));
  const episodeText = escapeXml((params.episodeText || 'شاهد الآن بجودة 4K HDR').slice(0, 40));
  const tagline = escapeXml((params.tagline || 'منصة ميمي • بدون إعلانات').slice(0, 56));
  const footer = escapeXml((params.footer || 'mimi-tv • جميع الحلقات مترجمة').slice(0, 56));

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0d0d11"/>
      <stop offset="55%" stop-color="#14141d"/>
      <stop offset="100%" stop-color="${accentDark}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="22%" r="55%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#0d0d11" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#bg)"/>
  <rect width="${width}" height="${height}" fill="url(#glow)"/>
  <rect x="48" y="48" width="${width - 96}" height="${height - 96}" rx="44" fill="none" stroke="${accent}" stroke-opacity="0.45" stroke-width="3"/>
  <rect x="86" y="110" width="290" height="72" rx="36" fill="${accent}"/>
  <text x="231" y="158" text-anchor="middle" fill="${theme === 'gold' ? '#111116' : '#ffffff'}" font-family="Tajawal, Arial, sans-serif" font-size="34" font-weight="800">${badge}</text>
  <text x="${width - 96}" y="160" text-anchor="end" fill="#ffffff" font-family="Readex Pro, Arial, sans-serif" font-size="42" font-weight="900">ميمي MIMI</text>
  <text x="${width / 2}" y="${Math.round(height * 0.62)}" text-anchor="middle" fill="#ffffff" font-family="Tajawal, Arial, sans-serif" font-size="68" font-weight="800">${title}</text>
  <text x="${width / 2}" y="${Math.round(height * 0.69)}" text-anchor="middle" fill="${accent}" font-family="Tajawal, Arial, sans-serif" font-size="40" font-weight="700">${episodeText}</text>
  <rect x="${Math.round(width / 2 - 260)}" y="${Math.round(height * 0.76)}" width="520" height="96" rx="28" fill="${accent}"/>
  <text x="${width / 2}" y="${Math.round(height * 0.76) + 62}" text-anchor="middle" fill="${theme === 'gold' ? '#111116' : '#ffffff'}" font-family="Tajawal, Arial, sans-serif" font-size="38" font-weight="800">شاهد الآن على ميمي</text>
  <text x="${width / 2}" y="${height - 150}" text-anchor="middle" fill="#e4e4e7" font-family="Tajawal, Arial, sans-serif" font-size="32" font-weight="600">${tagline}</text>
  <text x="${width / 2}" y="${height - 96}" text-anchor="middle" fill="#a1a1aa" font-family="Tajawal, Arial, sans-serif" font-size="26" font-weight="500">${footer}</text>
</svg>`;
}

async function publishToInstagram(
  session: ConnectedTokenSession,
  imageUrl: string,
  caption: string,
): Promise<{ok: boolean; detail: string; permalink?: string}> {
  if (!session.externalUserId) {
    return {ok: false, detail: 'معرّف حساب إنستغرام غير متوفر.'};
  }
  const safeImageUrl = sanitizeHttpUrl(imageUrl);
  if (!safeImageUrl) {
    return {ok: false, detail: 'يتطلب النشر المباشر على إنستغرام رابط صورة عام بصيغة HTTPS.'};
  }
  try {
    const createParams = new URLSearchParams({
      image_url: safeImageUrl,
      caption: caption.slice(0, 2200),
      access_token: session.accessToken,
    });
    const createResp = await fetch(
      `https://graph.instagram.com/v21.0/${encodeURIComponent(session.externalUserId)}/media`,
      {method: 'POST', body: createParams},
    );
    const createJson = (await createResp.json()) as {id?: string; error?: {message?: string}};
    if (!createResp.ok || !createJson.id) {
      return {ok: false, detail: createJson.error?.message || 'رفض إنستغرام إنشاء المنشور.'};
    }

    const publishParams = new URLSearchParams({
      creation_id: createJson.id,
      access_token: session.accessToken,
    });
    const pubResp = await fetch(
      `https://graph.instagram.com/v21.0/${encodeURIComponent(session.externalUserId)}/media_publish`,
      {method: 'POST', body: publishParams},
    );
    const pubJson = (await pubResp.json()) as {id?: string; error?: {message?: string}};
    if (!pubResp.ok || !pubJson.id) {
      return {ok: false, detail: pubJson.error?.message || 'فشل تأكيد نشر إنستغرام.'};
    }
    return {ok: true, detail: `تم النشر تلقائياً على إنستغرام (ID: ${pubJson.id})`};
  } catch (err) {
    return {ok: false, detail: err instanceof Error ? err.message : 'تعذر الاتصال بواجهة إنستغرام.'};
  }
}

async function publishToTikTok(
  session: ConnectedTokenSession,
  imageUrl: string,
  title: string,
  caption: string,
): Promise<{ok: boolean; detail: string; permalink?: string}> {
  const safeImageUrl = sanitizeHttpUrl(imageUrl);
  if (!safeImageUrl) {
    return {ok: false, detail: 'يتطلب النشر المباشر على تيك توك رابط صورة عام بصيغة HTTPS.'};
  }
  try {
    const resp = await fetch('https://open.tiktokapis.com/v2/post/publish/content/init/', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({
        post_info: {
          title: title.slice(0, 90),
          description: caption.slice(0, 2200),
          disable_comment: false,
          auto_add_music: true,
        },
        source_info: {
          source: 'PULL_FROM_URL',
          photo_cover_index: 0,
          photo_images: [safeImageUrl],
        },
        post_mode: 'DIRECT_POST',
        media_type: 'PHOTO',
      }),
    });
    const json = (await resp.json()) as {
      data?: {publish_id?: string};
      error?: {code?: string; message?: string};
    };
    if (!resp.ok || (json.error?.code && json.error.code !== 'ok')) {
      return {
        ok: false,
        detail: json.error?.message || 'تم تجهيز المنشور لكن تيك توك رفض النشر المباشر (تحقق من صلاحية النطاق).',
      };
    }
    return {
      ok: true,
      detail: `تم إرسال المنشور تلقائياً إلى تيك توك (${json.data?.publish_id || 'ok'})`,
    };
  } catch (err) {
    return {ok: false, detail: err instanceof Error ? err.message : 'تعذر الاتصال بواجهة تيك توك.'};
  }
}

export async function publishOrQueueSocialEvent(input: {
  item: Pick<MediaItem, 'id' | 'title' | 'url' | 'poster' | 'widePoster' | 'episodeNumber' | 'type'>;
  eventKind: SocialEventKind;
  platforms?: SocialPlatform[];
  captionOverride?: string;
  theme?: BrandCardTheme;
  ratio?: BrandCardRatio;
  force?: boolean;
}): Promise<SocialPostLogEntry> {
  const cfg = loadPersistedConfig();
  const settings = cfg.settings;
  const eventKey = `${input.eventKind}:${input.item.url || input.item.id}`;
  const targetPlatforms: SocialPlatform[] =
    input.platforms && input.platforms.length > 0
      ? input.platforms
      : [
          ...(settings.autoPublishTikTok ? (['tiktok'] as SocialPlatform[]) : []),
          ...(settings.autoPublishInstagram ? (['instagram'] as SocialPlatform[]) : []),
        ];

  const caption = (input.captionOverride || '').trim() || buildBrandedCaption(input.item, input.eventKind, settings);
  const baseUrl = sanitizeHttpUrl(settings.publicBaseUrl) || getAppUrl();
  const watchUrl = `${baseUrl}/?item=${encodeURIComponent(input.item.url)}`;
  const posterUrl = sanitizeHttpUrl(input.item.poster || input.item.widePoster);
  const theme = input.theme || settings.defaultTheme;
  const ratio = input.ratio || settings.defaultRatio;

  let status: SocialPostStatus = 'queued';
  const notes: string[] = [];
  let publishedAny = false;
  let failedAny = false;

  for (const platform of targetPlatforms) {
    const session = getActiveSession(platform);
    if (!session) {
      notes.push(
        platform === 'tiktok'
          ? 'تيك توك غير متصل — تم حفظ القالب في قائمة الانتظار الجاهزة.'
          : 'إنستغرام غير متصل — تم حفظ القالب في قائمة الانتظار الجاهزة.',
      );
      continue;
    }
    const result =
      platform === 'instagram'
        ? await publishToInstagram(session, posterUrl, caption)
        : await publishToTikTok(session, posterUrl, input.item.title, caption);
    if (result.ok) {
      publishedAny = true;
      notes.push(result.detail);
    } else {
      failedAny = true;
      notes.push(`${platform === 'tiktok' ? 'تيك توك' : 'إنستغرام'}: ${result.detail}`);
    }
  }

  if (publishedAny && !failedAny) status = 'published';
  else if (publishedAny && failedAny) status = 'published';
  else if (failedAny) status = 'failed';
  else status = 'queued';

  const entry: SocialPostLogEntry = {
    id: crypto.randomUUID(),
    eventKey,
    eventKind: input.eventKind,
    title: input.item.title || 'عمل جديد',
    episodeNumber: input.item.episodeNumber,
    posterUrl,
    watchUrl,
    caption,
    platforms: targetPlatforms.length > 0 ? targetPlatforms : ['tiktok', 'instagram'],
    status,
    theme,
    ratio,
    details: notes.join(' • ') || 'تم حفظ المنشور بالقالب البصري وجاهز للنشر.',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  cfg.logs = [entry, ...cfg.logs.filter((l) => l.id !== entry.id)].slice(0, MAX_LOG_ENTRIES);
  if (!cfg.seenEventKeys.includes(eventKey)) {
    cfg.seenEventKeys = [...cfg.seenEventKeys, eventKey].slice(-MAX_SEEN_EVENTS);
  }
  persistConfig(cfg);
  return entry;
}

export async function processNewCatalogEvents(catalog: {
  latestEpisodes?: MediaItem[];
  allSeries?: MediaItem[];
  movies?: MediaItem[];
  maxPerRun?: number;
}): Promise<{processed: number; entries: SocialPostLogEntry[]}> {
  const cfg = loadPersistedConfig();
  if (!cfg.settings.enabled) {
    return {processed: 0, entries: []};
  }
  const maxPerRun = Math.min(8, Math.max(1, catalog.maxPerRun ?? 3));
  const seen = new Set(cfg.seenEventKeys);
  const candidates: Array<{item: MediaItem; kind: SocialEventKind}> = [];

  if (cfg.settings.publishEpisodes) {
    for (const ep of (catalog.latestEpisodes || []).slice(0, 12)) {
      if (!seen.has(`episode:${ep.url || ep.id}`)) candidates.push({item: ep, kind: 'episode'});
    }
  }
  if (cfg.settings.publishSeries) {
    for (const s of (catalog.allSeries || []).slice(0, 8)) {
      if (!seen.has(`series:${s.url || s.id}`)) candidates.push({item: s, kind: 'series'});
    }
  }
  if (cfg.settings.publishMovies) {
    for (const m of (catalog.movies || []).slice(0, 6)) {
      if (!seen.has(`movie:${m.url || m.id}`)) candidates.push({item: m, kind: 'movie'});
    }
  }

  const entries: SocialPostLogEntry[] = [];
  for (const c of candidates.slice(0, maxPerRun)) {
    const entry = await publishOrQueueSocialEvent({
      item: c.item,
      eventKind: c.kind,
    });
    entries.push(entry);
  }
  return {processed: entries.length, entries};
}

export function deleteSocialLogEntry(id: string): boolean {
  const cfg = loadPersistedConfig();
  const before = cfg.logs.length;
  cfg.logs = cfg.logs.filter((l) => l.id !== id);
  if (cfg.logs.length !== before) {
    persistConfig(cfg);
    return true;
  }
  return false;
}

export function clearSocialLog(): void {
  const cfg = loadPersistedConfig();
  cfg.logs = [];
  persistConfig(cfg);
}

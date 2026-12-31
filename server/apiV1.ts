import crypto from 'crypto';
import express, {type NextFunction, type Request, type Response, type Router} from 'express';
import type {
  HomeCatalog,
  MediaItem,
  ResolvedStream,
  SeriesDetail,
  SiteSettings,
  WatchDetail,
} from '../src/types.ts';
import {renderSdkTemplate, type SdkTemplateId} from './sdkTemplates.ts';
import type {PlatformUpdateEvent} from './adminStore.ts';
import {
  buildUniversalSyncConfigJson,
  buildUniversalSyncKotlin,
  buildUniversalSyncTypeScript,
} from './universalSyncTemplates.ts';
import {
  buildDeviceUiLayouts,
  buildFullPlayerMedia3Config,
  extractUpstreamReferer,
} from './uiDesignSchema.ts';
import type {FullCatalogDiskFile} from './fullCatalogCrawler.ts';
import type {FullCatalogStats} from '../src/types.ts';

export type CatalogCategory = 'latest' | 'series' | 'movies' | 'archive';

export interface ApiV1Deps {
  isAllowedQesehUrl: (rawUrl: string) => boolean;
  loadHomeCatalog: (bypassCache?: boolean) => Promise<HomeCatalog>;
  loadCatalogPage: (category: CatalogCategory, page: number) => Promise<MediaItem[]>;
  searchCatalog: (query: string) => Promise<MediaItem[]>;
  loadSeriesDetail: (url: string) => Promise<SeriesDetail>;
  loadWatchDetail: (url: string, bypassCache?: boolean) => Promise<WatchDetail>;
  resolveUnifiedStreams: (url: string, bypassCache?: boolean) => Promise<ResolvedStream[]>;
  getSiteSettings: () => SiteSettings;
  getPlatformRevision: () => number;
  verifyPermanentApiKey?: (token: string) => boolean;
  subscribePlatformUpdates: (listener: (ev: PlatformUpdateEvent) => void) => () => void;
  getFullCatalogStats?: () => FullCatalogStats;
  getFullCatalogRef?: () => FullCatalogDiskFile;
  getSyncStatus?: () => Record<string, unknown>;
}

type ApiPrefix = '/api/v5' | '/api/v4' | '/api/v3' | '/api/v2' | '/api/v1';

const API_VERSION = '5.0.0';
const OPENAPI_VERSION = '3.1.2';
const VALID_CATEGORIES = new Set<CatalogCategory>(['latest', 'series', 'movies', 'archive']);

const CATEGORY_INFO: Record<
  CatalogCategory,
  {title: string; description: string}
> = {
  latest: {
    title: 'أحدث الحلقات',
    description: 'آخر الحلقات المترجمة المضافة حديثاً للمسلسلات التركية',
  },
  series: {
    title: 'جميع المسلسلات',
    description: 'قائمة المسلسلات التركية المستمرة والموسمية كاملة',
  },
  movies: {
    title: 'الأفلام المترجمة',
    description: 'الأفلام التركية والسينمائية المترجمة بجودة عالية',
  },
  archive: {
    title: 'المسلسلات الكاملة',
    description: 'أرشيف المسلسلات التركية المنتهية والمكتملة جميع حلقاتها',
  },
};

function sanitizeOrigin(req: Request): string {
  const configuredAppUrl = (process.env.APP_URL || '').trim();
  if (configuredAppUrl && configuredAppUrl !== 'MY_APP_URL') {
    try {
      const u = new URL(configuredAppUrl);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        return `${u.protocol}//${u.host}`;
      }
    } catch {
      // Fallback to validated request headers
    }
  }

  const rawHost = String(req.get('x-forwarded-host') || req.get('host') || 'localhost:3000')
    .split(',')[0]
    .trim();
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : 'localhost:3000';
  const rawProto = String(req.get('x-forwarded-proto') || req.protocol || 'http')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const isLocal = safeHost.startsWith('localhost') || safeHost.startsWith('127.0.0.1');
  const safeProto = rawProto === 'https' || (!isLocal && rawProto !== 'http') ? 'https' : 'http';
  return `${safeProto}://${safeHost}`;
}

function getApiPrefix(req: Request): ApiPrefix {
  if (req.baseUrl === '/api/v1') return '/api/v1';
  if (req.baseUrl === '/api/v2') return '/api/v2';
  if (req.baseUrl === '/api/v3') return '/api/v3';
  if (req.baseUrl === '/api/v4') return '/api/v4';
  return '/api/v5';
}

function sendProblem(
  res: Response,
  status: number,
  code: string,
  message: string,
  retryable: boolean,
  title?: string,
) {
  const requestId = String(res.getHeader('X-Request-Id') || '');
  return res.status(status).json({
    ok: false,
    type: `https://mimi.app/errors/${code.toLowerCase().replace(/_/g, '-')}`,
    title: title || code,
    status,
    detail: message,
    instance: res.req?.originalUrl || undefined,
    error: {
      code,
      message,
      retryable,
      ...(requestId ? {requestId} : {}),
    },
    meta: {
      apiVersion: API_VERSION,
      ...(requestId ? {requestId} : {}),
      timestamp: Date.now(),
    },
  });
}

function sha256Digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function safeEqualSecret(provided: string, expected: string): boolean {
  return crypto.timingSafeEqual(sha256Digest(provided), sha256Digest(expected));
}

async function withRetry<T>(fn: () => Promise<T>, retries = 1): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i < retries) {
        await new Promise((r) => setTimeout(r, 250 * (i + 1)));
      }
    }
  }
  throw lastErr;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const RATE_LIMIT_MAX = 180;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const rateBuckets = new Map<string, RateBucket>();

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets.entries()) {
    if (bucket.resetAt <= now) {
      rateBuckets.delete(key);
    }
  }
}, 2 * 60 * 1000).unref();

function rateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  let bucket = rateBuckets.get(clientIp);
  if (!bucket || bucket.resetAt <= now) {
    bucket = {count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS};
    rateBuckets.set(clientIp, bucket);
  }
  bucket.count += 1;

  const remaining = Math.max(0, RATE_LIMIT_MAX - bucket.count);
  const resetSeconds = Math.ceil((bucket.resetAt - now) / 1000);
  res.setHeader('X-RateLimit-Limit', String(RATE_LIMIT_MAX));
  res.setHeader('X-RateLimit-Remaining', String(remaining));
  res.setHeader('X-RateLimit-Reset', String(resetSeconds));

  if (bucket.count > RATE_LIMIT_MAX) {
    res.setHeader('Retry-After', String(resetSeconds));
    return res.status(429).json({
      ok: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'تم تجاوز الحد المسموح للطلبات، يرجى المحاولة بعد قليل.',
        retryable: true,
      },
    });
  }
  next();
}

function makeAbsUrl(origin: string, maybeRelative?: string): string | null {
  if (!maybeRelative) return null;
  if (maybeRelative.startsWith('http://') || maybeRelative.startsWith('https://')) {
    return maybeRelative;
  }
  if (maybeRelative.startsWith('/')) {
    return `${origin}${maybeRelative}`;
  }
  return `${origin}/${maybeRelative}`;
}

function buildImageProxyUrl(origin: string, absUrl: string | null): string | null {
  if (!absUrl) return null;
  if ((absUrl.startsWith('http://') || absUrl.startsWith('https://')) && !absUrl.startsWith(origin)) {
    return `${origin}/api/image-proxy?url=${encodeURIComponent(absUrl)}`;
  }
  return absUrl;
}

function formatMediaItem(item: MediaItem, origin: string, apiPrefix: ApiPrefix) {
  const detailUrl =
    item.type === 'series'
      ? `${origin}${apiPrefix}/series/${item.id}`
      : `${origin}${apiPrefix}/watch/${item.id}`;
  const streamUrl =
    item.type === 'series' ? null : `${origin}${apiPrefix}/stream/${item.id}`;
  const embedPlayerUrl =
    item.type === 'series' ? null : `${origin}/?embed=1&id=${encodeURIComponent(item.id)}`;
  const absPoster = makeAbsUrl(origin, item.poster);
  const absWidePoster = makeAbsUrl(origin, item.widePoster) || absPoster;
  const imageProxyUrl = buildImageProxyUrl(origin, absPoster);

  return {
    id: item.id,
    title: item.title,
    type: item.type,
    poster: absPoster,
    widePoster: absWidePoster,
    imageProxyUrl,
    episodeNumber: item.episodeNumber || null,
    badge: item.badge || null,
    pickReason: item.pickReason || null,
    description: item.description || null,
    isCustom: Boolean(item.isCustom),
    sourceUrl: item.url,
    embedPlayerUrl,
    endpoints: {
      detail: detailUrl,
      stream: streamUrl,
      embedPlayer: embedPlayerUrl,
    },
  };
}

function formatStream(stream: ResolvedStream, origin: string) {
  const absUrl = makeAbsUrl(origin, stream.url);
  const absProxy = makeAbsUrl(origin, stream.proxyUrl);
  const absEmbed = makeAbsUrl(origin, stream.embedUrl);
  const playbackUrl =
    stream.mode === 'hls'
      ? (stream.preferProxy && absProxy ? absProxy : absUrl) || absProxy || absEmbed
      : absUrl || absProxy || absEmbed;

  const isDirectPlayable = stream.mode === 'hls' || stream.mode === 'mp4';
  const upstreamReferer = isDirectPlayable ? extractUpstreamReferer(stream, origin) : '';

  return {
    server: stream.name,
    label: stream.label || stream.name,
    mode: stream.mode,
    quality:
      stream.quality ||
      (stream.mode === 'hls' ? 'Multi-HD HLS' : stream.mode === 'mp4' ? 'HD MP4' : 'Embed'),
    isAdFree: stream.isAdFree ?? true,
    isDirectPlayable,
    requiresWebView: stream.mode === 'iframe',
    playbackUrl,
    directUrl: stream.mode === 'hls' || stream.mode === 'iframe' ? absUrl : null,
    proxyUrl: absProxy || (stream.mode === 'mp4' ? absUrl : null),
    embedUrl: absEmbed || null,
    preferProxy: Boolean(stream.preferProxy),
    headers: isDirectPlayable
      ? {
          'User-Agent': 'Mozilla/5.0 (Linux; Android 14; TV) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
          Referer: upstreamReferer || `${origin}/`,
        }
      : null,
  };
}

function buildConfigPayload(
  origin: string,
  apiPrefix: ApiPrefix,
  settings: SiteSettings,
  revision: number,
) {
  const logoAbs =
    makeAbsUrl(origin, settings.logoUrl) ||
    `${origin}/assets/aistudio/1798103638491_12898c60.png`;
  const playerLogoAbs =
    makeAbsUrl(origin, settings.playerLogoUrl) ||
    `${origin}/assets/aistudio/1798527016510_47b8287a.png`;
  const introLogoAbs =
    makeAbsUrl(origin, settings.introLogoUrl) ||
    `${origin}/assets/aistudio/1798103638491_12898c60.png`;
  return {
    apiVersion: API_VERSION,
    openApiVersion: OPENAPI_VERSION,
    revision,
    siteName: settings.siteName,
    tagline: settings.tagline,
    banner: settings.externalAppBanner,
    syncIntervalMinutes: settings.syncIntervalMinutes,
    autoSync: {
      permanentSyncEnabled: true,
      nonDestructiveMerge: true,
      recommendedPollSeconds: 60,
      liveEventsUrl: `${origin}/api/public/live-events`,
      androidLiveSseUrl: `${origin}/api/android/live`,
    },
    heroRotateMs: settings.heroRotateMs,
    intro: {
      mode: settings.introMode === 'video' ? 'video' : 'cinema-logo',
      enabled: settings.introEnabled,
      durationMs: settings.introDurationMs || 2600,
      showLoadingBar: false,
      subtitle: settings.introSubtitle,
      ribbonText: settings.introRibbonText ?? 'عمل أصلي · جودة 4K HDR',
      showRibbon: settings.introShowRibbon ?? true,
      showLogo: settings.introShowLogo ?? true,
      logoUrl: introLogoAbs,
      logoEffect: settings.introLogoEffect || 'kinetic-pulse-float',
      logoOpacity: settings.introLogoOpacity ?? 1,
      logoScale: settings.introLogoScale ?? 1,
      bgOverlayOpacity: settings.introBgOverlayOpacity ?? 0.72,
      videoOpacity: settings.introVideoOpacity ?? 0.72,
      backdropUrl: makeAbsUrl(origin, settings.introBackdropUrl) || `${origin}/assets/splash-backdrop-4k.jpg`,
      videoUrl: makeAbsUrl(origin, settings.introVideoUrl) || null,
      videoFit: settings.introVideoFit || 'cover',
      videoMuted: settings.introVideoMuted ?? true,
      videoOverlayLogo: settings.introVideoOverlayLogo ?? false,
      effect: settings.introEffect || 'crimson-burst',
      textEffect: settings.introTextEffect || 'word-cascade',
      titleEffect: settings.introTitleEffect || 'gold-shimmer',
      glowColor: settings.introGlowColor || '#FF1E2D',
      textSize: settings.introTextSize || 'md',
      showFilmstrip: settings.introShowFilmstrip ?? true,
      showDivider: settings.introShowDivider ?? true,
      showSkipButton: settings.introShowSkipButton ?? false,
      oncePerSession: settings.introOncePerSession ?? false,
    },
    siteControls: settings.siteControls || null,
    appDownloadUrl: settings.appDownloadUrl || null,
    player: buildFullPlayerMedia3Config(origin, settings),
    uiLayouts: buildDeviceUiLayouts(origin, settings, revision),
    assets: {
      logoUrl: logoAbs,
      watermarkLogoUrl: playerLogoAbs,
      introLogoUrl: introLogoAbs,
      icon512Url: `${origin}/assets/mimi-icon-512.png`,
      icon192Url: `${origin}/assets/mimi-icon-192.png`,
      faviconUrl: `${origin}/favicon.ico`,
      splashBackdropUrl: `${origin}/assets/splash-backdrop-4k.jpg`,
    },
    theme: {
      background: '#050304',
      surface: '#12080A',
      accentCrimson: settings.siteControls?.accentColor || '#FF1E2D',
      accentGold: settings.siteControls?.goldColor || '#F5D393',
    },
    sdkFiles: {
      appConfigJson: `${origin}${apiPrefix}/sdk/mimi-app-config.json?download=1`,
      typescript: `${origin}${apiPrefix}/sdk/mimi-client.ts?download=1`,
      flutter: `${origin}${apiPrefix}/sdk/mimi_api_client.dart?download=1`,
      androidKotlin: `${origin}${apiPrefix}/sdk/MimiApiClient.kt?download=1`,
      iosSwift: `${origin}${apiPrefix}/sdk/MimiAPIClient.swift?download=1`,
      guide: `${origin}${apiPrefix}/sdk/integration-guide.md?download=1`,
    },
  };
}

function buildOpenApiSpec(
  origin: string,
  apiPrefix: ApiPrefix,
  requiresApiKey: boolean,
) {
  const securityScheme = requiresApiKey
    ? {
        ApiKeyHeader: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description: 'مفتاح X-API-Key الدائم غير القابل للتغيير من لوحة التحكم /mimi',
        },
      }
    : undefined;

  return {
    openapi: OPENAPI_VERSION,
    jsonSchemaDialect: 'https://json-schema.org/draft/2020-12/schema',
    info: {
      title: 'MIMI Content API (ميمي)',
      summary: 'أحدث واجهة برمجة تطبيقات رسمية (v5.0.0 · OpenAPI 3.1.2)',
      version: API_VERSION,
      description:
        'واجهة برمجة التطبيقات الأحدث (v5.0.0 / OpenAPI 3.1.2) لربط تطبيقات الهواتف والأجهزة اللوحية و Android TV و Google TV و iOS بمنصة ميمي، مع فصل المواسم الصارم، أعمال وصور الممثلين، التعليقات والتقييمات بدون تسجيل دخول، عداد الزوار الحي، والتحكم الكامل من لوحة التحكم.',
    },
    servers: [
      {url: `${origin}/api/v5`, description: 'Latest MIMI API v5.0.0 Server (Recommended)'},
      {url: `${origin}/api/v4`, description: 'Backwards Compatible API v4 Alias'},
      {url: `${origin}/api/v3`, description: 'Backwards Compatible API v3 Alias'},
      {url: `${origin}/api/v2`, description: 'Backwards Compatible API v2 Alias'},
      {url: `${origin}/api/v1`, description: 'Legacy Compatible API v1 Alias'},
    ],
    components: {
      ...(securityScheme ? {securitySchemes: securityScheme} : {}),
      schemas: {
        ProblemError: {
          type: 'object',
          description: 'RFC 9457 compatible structured error response',
          properties: {
            ok: {type: 'boolean', const: false},
            type: {type: 'string', format: 'uri'},
            title: {type: 'string'},
            status: {type: 'integer'},
            detail: {type: 'string'},
            instance: {type: 'string'},
            error: {
              type: 'object',
              properties: {
                code: {type: 'string'},
                message: {type: 'string'},
                retryable: {type: 'boolean'},
                requestId: {type: 'string'},
              },
            },
          },
        },
      },
    },
    ...(securityScheme ? {security: [{ApiKeyHeader: []}]} : {}),
    paths: {
      '/health': {
        get: {
          summary: 'فحص صحة وحالة الـ API',
          responses: {'200': {description: 'Healthy service metadata & current revision'}},
        },
      },
      '/bootstrap': {
        get: {
          summary: 'إقلاع التطبيق في طلب واحد',
          description: 'يجلب إعدادات المنصة والهوية البصرية ومؤثرات المشغل + محتوى الصفحة الرئيسية بالكامل.',
          responses: {'200': {description: 'Combined config & home catalog payload'}},
        },
      },
      '/config': {
        get: {
          summary: 'إعدادات وهوية التطبيق',
          description: 'إرجاع اسم المنصة، الشعار، خلفية السبلاش، وإعدادات التشغيل المحدثة من لوحة التحكم.',
          responses: {'200': {description: 'App config & branding assets'}},
        },
      },
      '/home': {
        get: {
          summary: 'الصفحة الرئيسية الكاملة',
          description: 'جلب المختارات اليومية، أحدث الحلقات، الأفلام، جميع المسلسلات، والأرشيف.',
          parameters: [
            {name: 'refresh', in: 'query', schema: {type: 'string', enum: ['0', '1']}},
          ],
          responses: {'200': {description: 'Home catalog payload'}},
        },
      },
      '/featured': {
        get: {
          summary: 'المختارات اليومية',
          description: 'قائمة الأعمال المختارة لليوم مع البوسترات العريضة.',
          responses: {'200': {description: 'Daily featured spotlight'}},
        },
      },
      '/categories': {
        get: {
          summary: 'الأقسام المتاحة',
          description: 'يعيد قائمة الأقسام المدعومة وروابطها وعدد العناصر الأولية.',
          responses: {'200': {description: 'Categories directory'}},
        },
      },
      '/catalog/{category}': {
        get: {
          summary: 'تصفح أي قسم مع ترقيم الصفحات',
          parameters: [
            {
              name: 'category',
              in: 'path',
              required: true,
              schema: {type: 'string', enum: ['latest', 'series', 'movies', 'archive']},
            },
            {name: 'page', in: 'query', schema: {type: 'integer', minimum: 1, maximum: 50, default: 1}},
          ],
          responses: {'200': {description: 'Paginated catalog list'}},
        },
      },
      '/series/{id}': {
        get: {
          summary: 'تفاصيل المسلسل وجميع الحلقات مرتبة تصاعدياً',
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Series details + ascending episode list (1 -> N)'}},
        },
      },
      '/watch/{id}': {
        get: {
          summary: 'تفاصيل الحلقة أو الفيلم + التنقل بين الحلقات',
          parameters: [
            {name: 'id', in: 'path', required: true, schema: {type: 'string'}},
            {
              name: 'includeStreams',
              in: 'query',
              schema: {type: 'string', enum: ['0', '1']},
              description: 'عند التمرير بـ 1 يتم إرجاع روابط البث المباشر في نفس الطلب',
            },
          ],
          responses: {'200': {description: 'Episode or movie details and navigation'}},
        },
      },
      '/stream/{id}': {
        get: {
          summary: 'روابط البث الموحدة الجاهزة للتشغيل (HLS / MP4)',
          parameters: [
            {name: 'id', in: 'path', required: true, schema: {type: 'string'}},
            {name: 'refresh', in: 'query', schema: {type: 'string', enum: ['0', '1']}},
          ],
          responses: {'200': {description: 'Unified ordered stream queue with playbackUrl'}},
        },
      },
      '/search': {
        get: {
          summary: 'البحث الشامل في المسلسلات والأفلام',
          parameters: [{name: 'q', in: 'query', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Search results'}},
        },
      },
      '/sync': {
        get: {
          summary: 'مزامنة سريعة للتطبيق',
          description: 'نقطة مدمجة لمزامنة كل أقسام الصفحة الرئيسية مع دعم ETag.',
          responses: {'200': {description: 'Compact sync snapshot'}},
        },
      },
    },
    'x-primary-server': `${origin}${apiPrefix}`,
  };
}

export function createApiV1Router(deps: ApiV1Deps): Router {
  const router = express.Router();

  const configuredApiKey = () =>
    (process.env.MIMI_API_KEY || process.env.EILIN_API_KEY || '').trim();
  const isKeyAuthActive = () =>
    Boolean(deps.verifyPermanentApiKey) || configuredApiKey().length > 0;

  // Strict origin-only CORS + OpenAPI 3.1.1 / RFC 9457 tracing & security headers
  router.use((req, res, next) => {
    const startNs = process.hrtime.bigint();
    const incomingReqId = String(req.get('x-request-id') || '').trim();
    const requestId =
      /^[a-zA-Z0-9._-]{6,64}$/.test(incomingReqId) ? incomingReqId : crypto.randomUUID();
    const keyRequired = isKeyAuthActive();
    const reqOrigin = req.get('origin');
    const hostOrigin = sanitizeOrigin(req);

    res.setHeader('X-API-Version', API_VERSION);
    res.setHeader('X-OpenAPI-Version', OPENAPI_VERSION);
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Mimi-API-Version', API_VERSION);
    res.setHeader('X-Mimi-Auth-Mode', 'permanent-x-api-key');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    const origWriteHead = res.writeHead.bind(res);
    res.writeHead = ((...args: Parameters<typeof res.writeHead>) => {
      if (!res.headersSent) {
        const durMs = Number(process.hrtime.bigint() - startNs) / 1e6;
        res.setHeader('Server-Timing', `mimi;dur=${durMs.toFixed(1)}`);
      }
      return origWriteHead(...args);
    }) as typeof res.writeHead;

    if (!keyRequired) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (reqOrigin && reqOrigin === hostOrigin) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    }

    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Accept, Range, X-API-Key, X-Android-Key, X-Request-Id, Authorization, If-None-Match',
    );
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader(
      'Access-Control-Expose-Headers',
      'X-API-Version, X-OpenAPI-Version, X-Request-Id, Server-Timing, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After, ETag',
    );

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendProblem(
        res,
        405,
        'METHOD_NOT_ALLOWED',
        'واجهة المحتوى للقراءة فقط (GET).',
        false,
        'Method Not Allowed',
      );
    }
    next();
  });

  router.use(rateLimitMiddleware);

  // Public health / ping checks
  function handleHealth(_req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-cache');
    res.json({
      ok: true,
      data: {
        service: 'mimi-content-api',
        version: API_VERSION,
        status: 'healthy',
        revision: deps.getPlatformRevision(),
        uptimeSeconds: Math.floor(process.uptime()),
        authRequired: isKeyAuthActive(),
        authHeader: 'X-API-Key',
        timestamp: Date.now(),
      },
      meta: {apiVersion: API_VERSION, timestamp: Date.now()},
    });
  }

  router.get('/health', handleHealth);
  router.get('/ping', handleHealth);

  // API Manifest & Endpoints Discovery
  router.get('/', (req, res) => {
    const origin = sanitizeOrigin(req);
    const apiPrefix = getApiPrefix(req);
    const requiresApiKey = isKeyAuthActive();
    res.json({
      ok: true,
      data: {
        name: 'MIMI Content API',
        version: API_VERSION,
        revision: deps.getPlatformRevision(),
        baseUrl: `${origin}${apiPrefix}`,
        recommendedBaseUrl: `${origin}/api/v5`,
        compatibleAliases: [`${origin}/api/v4`, `${origin}/api/v3`, `${origin}/api/v2`, `${origin}/api/v1`],
        openApiVersion: OPENAPI_VERSION,
        authRequired: requiresApiKey,
        authHeader: requiresApiKey ? 'X-API-Key' : null,
        openapiUrl: `${origin}${apiPrefix}/openapi.json`,
        endpoints: {
          health: `${origin}${apiPrefix}/health`,
          bootstrap: `${origin}${apiPrefix}/bootstrap`,
          config: `${origin}${apiPrefix}/config`,
          library: `${origin}${apiPrefix}/library`,
          updates: `${origin}${apiPrefix}/updates`,
          home: `${origin}${apiPrefix}/home`,
          featured: `${origin}${apiPrefix}/featured`,
          categories: `${origin}${apiPrefix}/categories`,
          catalog: `${origin}${apiPrefix}/catalog/{category}?page=1`,
          episodes: `${origin}${apiPrefix}/episodes?page=1`,
          seriesList: `${origin}${apiPrefix}/series?page=1`,
          moviesList: `${origin}${apiPrefix}/movies?page=1`,
          archiveList: `${origin}${apiPrefix}/archive?page=1`,
          seriesDetail: `${origin}${apiPrefix}/series/{id}`,
          watchDetail: `${origin}${apiPrefix}/watch/{id}?includeStreams=1`,
          stream: `${origin}${apiPrefix}/stream/{id}`,
          embedPlayer: `${origin}/?embed=1&id={id}`,
          search: `${origin}${apiPrefix}/search?q={query}`,
          sync: `${origin}${apiPrefix}/sync`,
        },
        sdkFiles: {
          appConfigJson: `${origin}${apiPrefix}/sdk/mimi-app-config.json`,
          typescript: `${origin}${apiPrefix}/sdk/mimi-client.ts`,
          flutter: `${origin}${apiPrefix}/sdk/mimi_api_client.dart`,
          androidKotlin: `${origin}${apiPrefix}/sdk/MimiApiClient.kt`,
          iosSwift: `${origin}${apiPrefix}/sdk/MimiAPIClient.swift`,
          guide: `${origin}${apiPrefix}/sdk/integration-guide.md`,
        },
      },
      meta: {apiVersion: API_VERSION, timestamp: Date.now()},
    });
  });

  router.get('/openapi.json', (req, res) => {
    const origin = sanitizeOrigin(req);
    const apiPrefix = getApiPrefix(req);
    res.json(buildOpenApiSpec(origin, apiPrefix, isKeyAuthActive()));
  });

  // Downloadable App Integration SDK files & Guide
  const VALID_SDK_FILES = new Set<SdkTemplateId>([
    'mimi-app-config.json',
    'mimi-client.ts',
    'mimi_api_client.dart',
    'MimiApiClient.kt',
    'MimiAPIClient.swift',
    'integration-guide.md',
  ]);
  const LEGACY_SDK_ALIASES: Record<string, SdkTemplateId> = {
    'eilin-app-config.json': 'mimi-app-config.json',
    'eilin-client.ts': 'mimi-client.ts',
    'eilin_api_client.dart': 'mimi_api_client.dart',
    'EilinApiClient.kt': 'MimiApiClient.kt',
    'EilinAPIClient.swift': 'MimiAPIClient.swift',
  };

  router.get('/sdk/:file', (req, res) => {
    const rawFile = String(req.params.file || '').trim();
    const origin = sanitizeOrigin(req);
    const settings = deps.getSiteSettings();
    if (
      rawFile === 'MimiUniversalSync.kt' ||
      rawFile === 'mimi-universal-sync-config.json' ||
      rawFile === 'MimiUniversalSync.ts'
    ) {
      const ctx = {
        origin,
        packageName: 'tv.mimi.app',
        siteName: settings.siteName || 'ميمي',
        silentSyncIntervalMinutes: Math.max(15, settings.syncIntervalMinutes || 15),
        introBackdropUrl: settings.introBackdropUrl
          ? settings.introBackdropUrl.startsWith('http')
            ? settings.introBackdropUrl
            : `${origin}${settings.introBackdropUrl}`
          : `${origin}/assets/splash-backdrop-4k.jpg`,
        introLogoUrl: settings.introLogoUrl
          ? settings.introLogoUrl.startsWith('http')
            ? settings.introLogoUrl
            : `${origin}${settings.introLogoUrl}`
          : `${origin}/assets/aistudio/1798103638491_12898c60.png`,
        introDurationMs: settings.introDurationMs || 2600,
        introMode: settings.introMode === 'video' ? ('video' as const) : ('poster' as const),
        introVideoUrl: makeAbsUrl(origin, settings.introVideoUrl) || '',
        introVideoFit: settings.introVideoFit || 'cover',
        introVideoMuted: settings.introVideoMuted ?? true,
        introVideoOverlayLogo: settings.introVideoOverlayLogo ?? false,
        introLogoScale: settings.introLogoScale ?? 1,
        introLogoOpacity: settings.introLogoOpacity ?? 1,
        introBgOverlayOpacity: settings.introBgOverlayOpacity ?? 0.8,
        introLogoEffect: settings.introLogoEffect || 'clean-fade-settle',
        introEnabled: settings.introEnabled ?? true,
        introShowSkipButton: settings.introShowSkipButton ?? false,
      };
      if (rawFile === 'mimi-universal-sync-config.json') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        if (req.query.download === '1') {
          res.setHeader(
            'Content-Disposition',
            'attachment; filename="mimi-universal-sync-config.json"',
          );
        }
        return res.send(buildUniversalSyncConfigJson(ctx));
      }
      if (rawFile === 'MimiUniversalSync.kt') {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        if (req.query.download === '1') {
          res.setHeader('Content-Disposition', 'attachment; filename="MimiUniversalSync.kt"');
        }
        return res.send(buildUniversalSyncKotlin(ctx));
      }
      res.setHeader('Content-Type', 'text/typescript; charset=utf-8');
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', 'attachment; filename="MimiUniversalSync.ts"');
      }
      return res.send(buildUniversalSyncTypeScript(ctx));
    }
    const file = (LEGACY_SDK_ALIASES[rawFile] || rawFile) as SdkTemplateId;
    if (!VALID_SDK_FILES.has(file)) {
      return res.status(404).json({
        ok: false,
        error: {code: 'NOT_FOUND', message: 'ملف الربط غير موجود', retryable: false},
      });
    }
    const apiPrefix = getApiPrefix(req);
    const rendered = renderSdkTemplate(file, origin, isKeyAuthActive(), apiPrefix);
    res.setHeader('Content-Type', rendered.contentType);
    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', `attachment; filename="${rendered.filename}"`);
    }
    res.send(rendered.content);
  });

  // Permanent single X-API-Key guard across all content endpoints
  router.use((req, res, next) => {
    const expectedKey = configuredApiKey();
    const hasPermanentVerifier = Boolean(deps.verifyPermanentApiKey);
    if (!expectedKey && !hasPermanentVerifier) return next();

    const headerKey = typeof req.get('x-api-key') === 'string' ? req.get('x-api-key')!.trim() : '';
    const headerAndroid =
      typeof req.get('x-android-key') === 'string' ? req.get('x-android-key')!.trim() : '';
    const authHeader =
      typeof req.get('authorization') === 'string' ? req.get('authorization')!.trim() : '';
    const bearerKey = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const queryKey =
      typeof req.query.api_key === 'string'
        ? req.query.api_key.trim()
        : typeof req.query.token === 'string'
          ? req.query.token.trim()
          : '';
    const provided = headerKey || headerAndroid || bearerKey || queryKey;

    const validEnv = Boolean(expectedKey && provided && safeEqualSecret(provided, expectedKey));
    const validPermanent = Boolean(
      hasPermanentVerifier && provided && deps.verifyPermanentApiKey!(provided),
    );

    if (!validEnv && !validPermanent) {
      return sendProblem(
        res,
        401,
        'UNAUTHORIZED',
        'مفتاح X-API-Key الدائم غير صالح أو مفقود. احصل عليه من لوحة التحكم /mimi.',
        false,
        'Unauthorized',
      );
    }
    next();
  });

  function resolveTargetUrl(req: Request, pathId?: string): string | null {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (rawUrl) {
      return deps.isAllowedQesehUrl(rawUrl) ? rawUrl : null;
    }
    const rawId = (pathId || (typeof req.query.id === 'string' ? req.query.id : '')).trim();
    if (!rawId || rawId.length > 2048) return null;
    try {
      const decoded = Buffer.from(rawId, 'base64url').toString('utf8').trim();
      return deps.isAllowedQesehUrl(decoded) ? decoded : null;
    } catch {
      return null;
    }
  }

  // 0. App Branding, Config & Asset Directory
  router.get('/config', (req, res) => {
    const origin = sanitizeOrigin(req);
    const apiPrefix = getApiPrefix(req);
    const settings = deps.getSiteSettings();
    const revision = deps.getPlatformRevision();
    res.setHeader('Cache-Control', 'no-cache');
    res.json({
      ok: true,
      data: buildConfigPayload(origin, apiPrefix, settings, revision),
      meta: {apiVersion: API_VERSION, revision, timestamp: Date.now()},
    });
  });

  // 0.5 Combined One-Shot App Startup Bootstrap (Config + Home in 1 Request)
  router.get('/bootstrap', async (req, res) => {
    try {
      const origin = sanitizeOrigin(req);
      const apiPrefix = getApiPrefix(req);
      const refresh = req.query.refresh === '1';
      const revision = deps.getPlatformRevision();
      const [settings, catalog] = await Promise.all([
        Promise.resolve(deps.getSiteSettings()),
        withRetry(() => deps.loadHomeCatalog(refresh)),
      ]);
      res.setHeader('Cache-Control', 'public, max-age=45');
      res.json({
        ok: true,
        data: {
          revision,
          config: buildConfigPayload(origin, apiPrefix, settings, revision),
          home: {
            dailyDate: catalog.dailyDate || null,
            featured: catalog.featured.map((i) => formatMediaItem(i, origin, apiPrefix)),
            latestEpisodes: catalog.latestEpisodes.map((i) => formatMediaItem(i, origin, apiPrefix)),
            movies: catalog.movies.map((i) => formatMediaItem(i, origin, apiPrefix)),
            allSeries: catalog.allSeries.map((i) => formatMediaItem(i, origin, apiPrefix)),
            completedSeries: catalog.completedSeries.map((i) => formatMediaItem(i, origin, apiPrefix)),
            customSections: (catalog.customSections || []).map((sec) => ({
              id: sec.id,
              title: sec.title,
              subtitle: sec.subtitle || '',
              sourceName: sec.sourceName || 'ميمي',
              items: sec.items.map((i) => formatMediaItem(i, origin, apiPrefix)),
            })),
          },
        },
        meta: {
          apiVersion: API_VERSION,
          revision,
          fetchedAt: catalog.fetchedAt,
          timestamp: Date.now(),
        },
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر تهيئة بيانات التطبيق حالياً', retryable: true},
      });
    }
  });

  // 0.7 Full App Library & Live SSE Auto-Update Stream
  router.get('/library', async (req, res) => {
    try {
      const origin = sanitizeOrigin(req);
      const apiPrefix = getApiPrefix(req);
      const refresh = req.query.refresh === '1';
      const revision = deps.getPlatformRevision();
      const [settings, catalog, page2Series, page2Movies] = await Promise.all([
        Promise.resolve(deps.getSiteSettings()),
        withRetry(() => deps.loadHomeCatalog(refresh)),
        withRetry(() => deps.loadCatalogPage('series', 2)).catch(() => [] as MediaItem[]),
        withRetry(() => deps.loadCatalogPage('movies', 2)).catch(() => [] as MediaItem[]),
      ]);

      const mergeUnique = (base: MediaItem[], extra: MediaItem[]) => {
        const seen = new Set(base.map((i) => i.url));
        const combined = [...base];
        for (const item of extra) {
          if (!seen.has(item.url)) {
            seen.add(item.url);
            combined.push(item);
          }
        }
        return combined.map((i) => formatMediaItem(i, origin, apiPrefix));
      };

      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json({
        ok: true,
        data: {
          revision,
          config: buildConfigPayload(origin, apiPrefix, settings, revision),
          featured: catalog.featured.map((i) => formatMediaItem(i, origin, apiPrefix)),
          latestEpisodes: catalog.latestEpisodes.map((i) => formatMediaItem(i, origin, apiPrefix)),
          movies: mergeUnique(catalog.movies, page2Movies),
          series: mergeUnique(catalog.allSeries, page2Series),
          completedSeries: catalog.completedSeries.map((i) => formatMediaItem(i, origin, apiPrefix)),
          customSections: (catalog.customSections || []).map((sec) => ({
            id: sec.id,
            title: sec.title,
            subtitle: sec.subtitle || '',
            sourceName: sec.sourceName || 'ميمي',
            items: sec.items.map((i) => formatMediaItem(i, origin, apiPrefix)),
          })),
        },
        meta: {apiVersion: API_VERSION, revision, fetchedAt: catalog.fetchedAt},
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر جلب المكتبة الكاملة حالياً', retryable: true},
      });
    }
  });

  // Real-Time Server-Sent Events stream notifying connected apps whenever new content/config is published
  router.get('/updates', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (eventName: string, payload: unknown) => {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    sendEvent('connected', {
      ok: true,
      revision: deps.getPlatformRevision(),
      timestamp: Date.now(),
    });

    const unsubscribe = deps.subscribePlatformUpdates((ev) => {
      sendEvent('update', ev);
    });

    const heartbeat = setInterval(() => {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      res.end();
    });
  });

  // 1. Full home catalog
  router.get('/home', async (req, res) => {
    try {
      const origin = sanitizeOrigin(req);
      const apiPrefix = getApiPrefix(req);
      const refresh = req.query.refresh === '1';
      const catalog = await withRetry(() => deps.loadHomeCatalog(refresh));
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json({
        ok: true,
        data: {
          dailyDate: catalog.dailyDate || null,
          featured: catalog.featured.map((i) => formatMediaItem(i, origin, apiPrefix)),
          latestEpisodes: catalog.latestEpisodes.map((i) => formatMediaItem(i, origin, apiPrefix)),
          movies: catalog.movies.map((i) => formatMediaItem(i, origin, apiPrefix)),
          allSeries: catalog.allSeries.map((i) => formatMediaItem(i, origin, apiPrefix)),
          completedSeries: catalog.completedSeries.map((i) => formatMediaItem(i, origin, apiPrefix)),
          customSections: (catalog.customSections || []).map((sec) => ({
            id: sec.id,
            title: sec.title,
            subtitle: sec.subtitle || '',
            sourceName: sec.sourceName || 'ميمي',
            items: sec.items.map((i) => formatMediaItem(i, origin, apiPrefix)),
          })),
        },
        meta: {
          apiVersion: API_VERSION,
          fetchedAt: catalog.fetchedAt,
          counts: {
            featured: catalog.featured.length,
            latestEpisodes: catalog.latestEpisodes.length,
            movies: catalog.movies.length,
            allSeries: catalog.allSeries.length,
            completedSeries: catalog.completedSeries.length,
          },
        },
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر جلب المحتوى الرئيسي حالياً', retryable: true},
      });
    }
  });

  // 2. Daily featured picks
  router.get('/featured', async (req, res) => {
    try {
      const origin = sanitizeOrigin(req);
      const apiPrefix = getApiPrefix(req);
      const catalog = await withRetry(() => deps.loadHomeCatalog(false));
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json({
        ok: true,
        data: {
          dailyDate: catalog.dailyDate || null,
          items: catalog.featured.map((i) => formatMediaItem(i, origin, apiPrefix)),
        },
        meta: {apiVersion: API_VERSION, count: catalog.featured.length, fetchedAt: catalog.fetchedAt},
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر جلب المختارات اليومية', retryable: true},
      });
    }
  });

  // 3. Categories directory
  router.get('/categories', async (req, res) => {
    try {
      const origin = sanitizeOrigin(req);
      const apiPrefix = getApiPrefix(req);
      const catalog = await withRetry(() => deps.loadHomeCatalog(false));
      const list = (Object.keys(CATEGORY_INFO) as CatalogCategory[]).map((slug) => {
        const previewItems =
          slug === 'latest'
            ? catalog.latestEpisodes
            : slug === 'series'
              ? catalog.allSeries
              : slug === 'movies'
                ? catalog.movies
                : catalog.completedSeries;
        const rawCover = previewItems.find((i) => i.poster)?.poster || '';
        const coverPoster = makeAbsUrl(origin, rawCover);
        return {
          slug,
          title: CATEGORY_INFO[slug].title,
          description: CATEGORY_INFO[slug].description,
          previewCount: previewItems.length,
          coverPoster,
          coverProxyUrl: buildImageProxyUrl(origin, coverPoster),
          endpoint: `${origin}${apiPrefix}/catalog/${slug}?page=1`,
        };
      });
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json({
        ok: true,
        data: list,
        meta: {apiVersion: API_VERSION, count: list.length},
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر جلب الأقسام', retryable: true},
      });
    }
  });

  async function handleCatalogRequest(req: Request, res: Response, categoryParam?: string) {
    const rawCategory = String(categoryParam || req.query.category || 'latest').trim() as CatalogCategory;
    if (!VALID_CATEGORIES.has(rawCategory)) {
      return res.status(400).json({
        ok: false,
        error: {
          code: 'INVALID_CATEGORY',
          message: 'القسم غير صالح. الأقسام المتاحة: latest, series, movies, archive.',
          retryable: false,
        },
      });
    }
    const page = Math.max(1, Math.min(50, parseInt(String(req.query.page || '1'), 10) || 1));
    try {
      const origin = sanitizeOrigin(req);
      const apiPrefix = getApiPrefix(req);
      const items = await withRetry(() => deps.loadCatalogPage(rawCategory, page));
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json({
        ok: true,
        data: {
          category: rawCategory,
          title: CATEGORY_INFO[rawCategory].title,
          items: items.map((i) => formatMediaItem(i, origin, apiPrefix)),
        },
        meta: {
          apiVersion: API_VERSION,
          pagination: {
            page,
            count: items.length,
            hasPrev: page > 1,
            prevPage: page > 1 ? page - 1 : null,
            hasNext: items.length >= 12 && page < 50,
            nextPage: items.length >= 12 && page < 50 ? page + 1 : null,
          },
        },
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر تحميل عناصر القسم المطلوب', retryable: true},
      });
    }
  }

  // 4. Paginated catalog routes + clean shortcut aliases
  router.get('/catalog', (req, res) => handleCatalogRequest(req, res));
  router.get('/catalog/:category', (req, res) => handleCatalogRequest(req, res, String(req.params.category)));
  router.get('/episodes', (req, res) => handleCatalogRequest(req, res, 'latest'));
  router.get('/movies', (req, res) => handleCatalogRequest(req, res, 'movies'));
  router.get('/archive', (req, res) => handleCatalogRequest(req, res, 'archive'));

  // `/series` can either list paginated series OR inspect `/series/detail?id=...`
  router.get('/series', (req, res) => {
    if (req.query.id || req.query.url) {
      return handleSeriesDetail(req, res);
    }
    return handleCatalogRequest(req, res, 'series');
  });

  async function handleSeriesDetail(req: Request, res: Response, pathId?: string) {
    const targetUrl = resolveTargetUrl(req, pathId);
    if (!targetUrl) {
      return res.status(400).json({
        ok: false,
        error: {code: 'INVALID_ID_OR_URL', message: 'معرّف المسلسل أو الرابط غير صالح', retryable: false},
      });
    }
    try {
      const origin = sanitizeOrigin(req);
      const apiPrefix = getApiPrefix(req);
      const detail = await withRetry(() => deps.loadSeriesDetail(targetUrl));
      const formattedEpisodes = detail.episodes.map((ep) => formatMediaItem(ep, origin, apiPrefix));
      const absCover = makeAbsUrl(origin, detail.cover);
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json({
        ok: true,
        data: {
          id: Buffer.from(detail.url).toString('base64url'),
          title: detail.title,
          sourceUrl: detail.url,
          cover: absCover,
          coverProxyUrl: buildImageProxyUrl(origin, absCover),
          story: detail.story || '',
          cast: detail.cast,
          episodesCount: formattedEpisodes.length,
          firstEpisode: formattedEpisodes[0] || null,
          latestEpisode: formattedEpisodes[formattedEpisodes.length - 1] || null,
          episodes: formattedEpisodes,
        },
        meta: {order: 'ascending', apiVersion: API_VERSION},
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر جلب تفاصيل المسلسل والحلقات', retryable: true},
      });
    }
  }

  router.get('/series/detail', (req, res) => handleSeriesDetail(req, res));
  router.get('/series/:id', (req, res) => handleSeriesDetail(req, res, String(req.params.id)));

  // 5. Watch detail (episode or movie) + optional embedded streams
  async function handleWatchDetail(req: Request, res: Response, pathId?: string) {
    const targetUrl = resolveTargetUrl(req, pathId);
    if (!targetUrl) {
      return res.status(400).json({
        ok: false,
        error: {code: 'INVALID_ID_OR_URL', message: 'معرّف الحلقة أو الفيلم غير صالح', retryable: false},
      });
    }
    const includeStreams = req.query.includeStreams === '1' || req.query.streams === '1';
    const refresh = req.query.refresh === '1';

    try {
      const origin = sanitizeOrigin(req);
      const apiPrefix = getApiPrefix(req);
      const detail = await withRetry(() => deps.loadWatchDetail(targetUrl, refresh));
      const resolvedStreams = includeStreams
        ? (await withRetry(() => deps.resolveUnifiedStreams(targetUrl, refresh))).map((s) =>
            formatStream(s, origin),
          )
        : null;
      const absPoster = makeAbsUrl(origin, detail.poster);
      const bestDirect = resolvedStreams?.find((s) => s.isDirectPlayable && s.playbackUrl) || null;
      const embedFallback = resolvedStreams?.find((s) => s.requiresWebView && (s.playbackUrl || s.embedUrl)) || null;

      res.setHeader('Cache-Control', includeStreams ? 'private, max-age=45' : 'public, max-age=90');
      res.json({
        ok: true,
        data: {
          id: Buffer.from(detail.url).toString('base64url'),
          title: detail.title,
          type: detail.type,
          sourceUrl: detail.url,
          poster: absPoster,
          posterProxyUrl: buildImageProxyUrl(origin, absPoster),
          story: detail.story || '',
          cast: detail.cast,
          series: detail.seriesUrl
            ? {
                id: Buffer.from(detail.seriesUrl).toString('base64url'),
                title: detail.seriesTitle || null,
                sourceUrl: detail.seriesUrl,
                endpoint: `${origin}${apiPrefix}/series/${Buffer.from(detail.seriesUrl).toString('base64url')}`,
              }
            : null,
          episodeNumber: detail.episodeNumber || null,
          prevEpisode: detail.prevEpisode ? formatMediaItem(detail.prevEpisode, origin, apiPrefix) : null,
          nextEpisode: detail.nextEpisode ? formatMediaItem(detail.nextEpisode, origin, apiPrefix) : null,
          episodes: detail.episodes.map((ep) => formatMediaItem(ep, origin, apiPrefix)),
          streamEndpoint: `${origin}${apiPrefix}/stream/${Buffer.from(detail.url).toString('base64url')}`,
          embedPlayerUrl: `${origin}/?embed=1&id=${encodeURIComponent(Buffer.from(detail.url).toString('base64url'))}`,
          playerBrand: (() => {
            const s = deps.getSiteSettings();
            return {
              watermarkLogoUrl:
                makeAbsUrl(origin, s.playerLogoUrl || s.logoUrl) ||
                `${origin}/assets/aistudio/1798527016510_47b8287a.png`,
              showWatermark: s.showPlayerWatermark,
              watermarkPosition: s.watermarkPosition,
              logoEffect: s.playerLogoEffect || 'kinetic-pulse-float',
              logoSpeed: s.playerLogoSpeed ?? 1,
              logoSize: s.playerLogoSize || 'md',
              logoOpacity: s.playerLogoOpacity ?? 0.95,
              logoFrame: s.playerLogoFrame || 'none',
              logoText: s.logoText || null,
              autoPlayNextEpisode: s.autoPlayNextEpisode,
            };
          })(),
          ...(resolvedStreams
            ? {
                stream: {
                  primary: bestDirect || resolvedStreams[0] || null,
                  bestDirectStream: bestDirect,
                  embedFallback,
                  streams: resolvedStreams,
                },
              }
            : {}),
        },
        meta: {apiVersion: API_VERSION, includesStreams: includeStreams},
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر جلب بيانات المشاهدة', retryable: true},
      });
    }
  }

  router.get('/watch', (req, res) => handleWatchDetail(req, res));
  router.get('/watch/:id', (req, res) => handleWatchDetail(req, res, String(req.params.id)));
  router.get('/episode/:id', (req, res) => handleWatchDetail(req, res, String(req.params.id)));

  // 6. Dedicated unified stream resolver for native app players
  async function handleStreamResolve(req: Request, res: Response, pathId?: string) {
    const targetUrl = resolveTargetUrl(req, pathId);
    if (!targetUrl) {
      return res.status(400).json({
        ok: false,
        error: {code: 'INVALID_ID_OR_URL', message: 'معرّف الحلقة أو الفيلم غير صالح', retryable: false},
      });
    }
    const refresh = req.query.refresh === '1';

    try {
      const origin = sanitizeOrigin(req);
      const rawStreams = await withRetry(() => deps.resolveUnifiedStreams(targetUrl, refresh));
      const formatted = rawStreams.map((s) => formatStream(s, origin));
      const bestDirect = formatted.find((s) => s.isDirectPlayable && s.playbackUrl) || null;
      const embedFallback = formatted.find((s) => s.requiresWebView && (s.playbackUrl || s.embedUrl)) || null;
      const primary = bestDirect || formatted[0] || null;

      res.setHeader('Cache-Control', 'private, max-age=45');
      res.json({
        ok: true,
        data: {
          id: Buffer.from(targetUrl).toString('base64url'),
          primary,
          bestDirectStream: bestDirect,
          embedFallback,
          streams: formatted,
        },
        meta: {count: formatted.length, apiVersion: API_VERSION},
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'STREAM_UNAVAILABLE', message: 'تعذر استخراج روابط البث حالياً', retryable: true},
      });
    }
  }

  router.get('/stream', (req, res) => handleStreamResolve(req, res));
  router.get('/stream/:id', (req, res) => handleStreamResolve(req, res, String(req.params.id)));

  // 7. Full search across library
  router.get('/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    if (!q) {
      return res.status(400).json({
        ok: false,
        error: {code: 'MISSING_QUERY', message: 'يرجى تمرير كلمة البحث في المعامل q', retryable: false},
      });
    }
    try {
      const origin = sanitizeOrigin(req);
      const apiPrefix = getApiPrefix(req);
      const items = await withRetry(() => deps.searchCatalog(q));
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json({
        ok: true,
        data: {
          query: q,
          items: items.map((i) => formatMediaItem(i, origin, apiPrefix)),
        },
        meta: {apiVersion: API_VERSION, count: items.length},
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر إتمام البحث حالياً', retryable: true},
      });
    }
  });

  // 8. Sync snapshot endpoint for mobile offline/home cache refresh
  router.get('/sync', async (req, res) => {
    try {
      const origin = sanitizeOrigin(req);
      const apiPrefix = getApiPrefix(req);
      const revision = deps.getPlatformRevision();
      const [settings, catalog] = await Promise.all([
        Promise.resolve(deps.getSiteSettings()),
        withRetry(() => deps.loadHomeCatalog(false)),
      ]);
      const payload = {
        revision,
        dailyDate: catalog.dailyDate || null,
        fetchedAt: catalog.fetchedAt,
        config: buildConfigPayload(origin, apiPrefix, settings, revision),
        featured: catalog.featured.map((i) => formatMediaItem(i, origin, apiPrefix)),
        latestEpisodes: catalog.latestEpisodes.map((i) => formatMediaItem(i, origin, apiPrefix)),
        movies: catalog.movies.map((i) => formatMediaItem(i, origin, apiPrefix)),
        allSeries: catalog.allSeries.map((i) => formatMediaItem(i, origin, apiPrefix)),
        completedSeries: catalog.completedSeries.map((i) => formatMediaItem(i, origin, apiPrefix)),
        customSections: (catalog.customSections || []).map((sec) => ({
          id: sec.id,
          title: sec.title,
          subtitle: sec.subtitle || '',
          sourceName: sec.sourceName || 'ميمي',
          items: sec.items.map((i) => formatMediaItem(i, origin, apiPrefix)),
        })),
      };
      const etag = `"mimi-v5-${crypto.createHash('sha1').update(`${revision}:${catalog.dailyDate}:${catalog.fetchedAt}:${catalog.latestEpisodes[0]?.id || ''}`).digest('hex').slice(0, 16)}"`;
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'no-cache');
      if (req.get('if-none-match') === etag) {
        return res.status(304).end();
      }
      res.json({
        ok: true,
        data: payload,
        meta: {apiVersion: API_VERSION, openApiVersion: OPENAPI_VERSION, revision, etag},
      });
    } catch {
      return sendProblem(
        res,
        502,
        'UPSTREAM_ERROR',
        'تعذر تنفيذ المزامنة حالياً',
        true,
        'Bad Gateway',
      );
    }
  });

  // 9. Multi-device UI layout & design system delivery (Mobile, Tablet, Android TV) via X-API-Key
  function handleUiLayouts(req: Request, res: Response) {
    const origin = sanitizeOrigin(req);
    const settings = deps.getSiteSettings();
    const revision = deps.getPlatformRevision();
    const layouts = buildDeviceUiLayouts(origin, settings, revision);
    const requestedDevice = String(req.query.device || '').trim().toLowerCase();
    const etag = `"mimi-ui-${crypto.createHash('sha1').update(`${revision}:${requestedDevice}:${settings.configUpdatedAt || 0}`).digest('hex').slice(0, 16)}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'no-cache');
    if (req.get('if-none-match') === etag) {
      return res.status(304).end();
    }
    if (requestedDevice === 'mobile' || requestedDevice === 'tablet' || requestedDevice === 'tv') {
      return res.json({
        ok: true,
        data: {
          ...layouts,
          activeDevice: layouts.devices[requestedDevice],
        },
        meta: {apiVersion: API_VERSION, revision, device: requestedDevice, etag},
      });
    }
    res.json({
      ok: true,
      data: layouts,
      meta: {apiVersion: API_VERSION, revision, devices: ['mobile', 'tablet', 'tv'], etag},
    });
  }

  router.get('/ui-layouts', handleUiLayouts);
  router.get('/design-system', handleUiLayouts);

  // 10. Complete persisted full-catalog endpoint (all series, episodes, movies, latestEpisodes)
  router.get('/full-catalog', (req, res) => {
    if (!deps.getFullCatalogRef) {
      return sendProblem(res, 503, 'CATALOG_UNAVAILABLE', 'الفهرس الكامل قيد التهيئة حالياً', true);
    }
    const origin = sanitizeOrigin(req);
    const apiPrefix = getApiPrefix(req);
    const revision = deps.getPlatformRevision();
    const full = deps.getFullCatalogRef();
    const stats = deps.getFullCatalogStats?.() || null;
    const kind = String(req.query.type || 'all').trim().toLowerCase();
    const includeEpisodes = req.query.includeEpisodes === '1' || req.query.includeEpisodes === 'true';
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.max(10, Math.min(500, parseInt(String(req.query.limit || '100'), 10) || 100));
    const offset = (page - 1) * limit;

    const allSeries = Object.values(full.series || {});
    const allMovies = Object.values(full.movies || {});
    const allLatest = Array.isArray(full.latestEpisodes) ? full.latestEpisodes : [];

    const etag = `"mimi-full-${crypto.createHash('sha1').update(`${revision}:${full.updatedAt || 0}:${allSeries.length}:${allMovies.length}:${allLatest.length}:${kind}:${page}:${limit}:${includeEpisodes}`).digest('hex').slice(0, 16)}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'no-cache');
    if (req.get('if-none-match') === etag) {
      return res.status(304).end();
    }

    const encodeId = (rawUrl: string) => Buffer.from(rawUrl, 'utf8').toString('base64url');
    const formatStoredSeries = (s: (typeof allSeries)[number]) => {
      const id = encodeId(s.url);
      const poster = makeAbsUrl(origin, s.poster);
      const episodesList = Array.isArray(s.episodes) ? s.episodes : [];
      return {
        id,
        title: s.title,
        type: 'series',
        poster,
        widePoster: poster,
        imageProxyUrl: buildImageProxyUrl(origin, poster),
        story: s.story || null,
        cast: Array.isArray(s.cast) ? s.cast : [],
        categories: Array.isArray(s.categoryIds) ? s.categoryIds : [],
        episodesCount: episodesList.length,
        ...(includeEpisodes
          ? {
              episodes: episodesList.map((ep) => ({
                id: encodeId(ep.url),
                title: ep.title,
                episodeNumber: ep.episodeNumber || null,
                season: ep.season || null,
                sourceUrl: ep.url,
                streamEndpoint: `${origin}${apiPrefix}/watch/${encodeId(ep.url)}?includeStreams=1`,
              })),
            }
          : {}),
        sourceUrl: s.url,
        detailEndpoint: `${origin}${apiPrefix}/series/${id}`,
        updatedAt: s.lastCheckedAt || s.episodesFetchedAt || s.discoveredAt || full.updatedAt || Date.now(),
      };
    };

    const formatStoredMovie = (m: (typeof allMovies)[number]) => {
      const id = encodeId(m.url);
      const poster = makeAbsUrl(origin, m.poster);
      return {
        id,
        title: m.title,
        type: 'movie',
        poster,
        widePoster: poster,
        imageProxyUrl: buildImageProxyUrl(origin, poster),
        badge: m.badge || null,
        sourceUrl: m.url,
        detailEndpoint: `${origin}${apiPrefix}/watch/${id}?includeStreams=1`,
        streamEndpoint: `${origin}${apiPrefix}/stream/${id}`,
      };
    };

    const payload: Record<string, unknown> = {
      revision,
      updatedAt: full.updatedAt || Date.now(),
      stats,
      pagination: {page, limit},
    };

    if (kind === 'all' || kind === 'series') {
      payload.seriesTotal = allSeries.length;
      payload.series = allSeries.slice(offset, offset + limit).map(formatStoredSeries);
    }
    if (kind === 'all' || kind === 'movies') {
      payload.moviesTotal = allMovies.length;
      payload.movies = allMovies.slice(offset, offset + limit).map(formatStoredMovie);
    }
    if (kind === 'all' || kind === 'latest' || kind === 'episodes') {
      payload.latestEpisodesTotal = allLatest.length;
      payload.latestEpisodes = allLatest.slice(offset, offset + limit).map(formatStoredMovie);
    }

    res.json({
      ok: true,
      data: payload,
      meta: {apiVersion: API_VERSION, revision, etag, includeEpisodes},
    });
  });

  // 11. Real 60-second sync & Python fetcher daemon status endpoint
  router.get('/sync/status', (_req, res) => {
    const revision = deps.getPlatformRevision();
    const stats = deps.getFullCatalogStats?.() || null;
    const syncInfo = deps.getSyncStatus?.() || {};
    res.setHeader('Cache-Control', 'no-cache');
    res.json({
      ok: true,
      data: {
        revision,
        syncIntervalSeconds: 60,
        stats,
        ...syncInfo,
        checkedAt: Date.now(),
      },
      meta: {apiVersion: API_VERSION, revision},
    });
  });

  // Clean RFC 9457 JSON 404 for unknown API paths
  router.use((_req, res) => {
    return sendProblem(
      res,
      404,
      'ENDPOINT_NOT_FOUND',
      'نقطة الـ API المطلوبة غير موجودة، راجع المسار الأساسي أو /openapi.json',
      false,
      'Endpoint Not Found',
    );
  });

  return router;
}

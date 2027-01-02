import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

export type PosterPresetKey =
  | 'portrait'
  | 'portrait_hd'
  | 'wide'
  | 'wide_hd'
  | 'hero_mobile'
  | 'hero_tv'
  | 'tablet_4x3'
  | 'square';

export interface PosterPresetSpec {
  key: PosterPresetKey;
  width: number;
  height: number;
  ratio: string;
  label: string;
  useCase: string;
  paddingRatio: number;
}

export const POSTER_PRESETS: Record<PosterPresetKey, PosterPresetSpec> = {
  portrait: {
    key: 'portrait',
    width: 600,
    height: 900,
    ratio: '2:3',
    label: 'بوستر طولي',
    useCase: 'بطاقات المسلسلات والأفلام للموبايل والتابلت والتلفزيون',
    paddingRatio: 0.0,
  },
  portrait_hd: {
    key: 'portrait_hd',
    width: 900,
    height: 1350,
    ratio: '2:3',
    label: 'بوستر طولي عالي الدقة',
    useCase: 'صفحة تفاصيل العمل والشاشات عالية الكثافة',
    paddingRatio: 0.0,
  },
  wide: {
    key: 'wide',
    width: 960,
    height: 540,
    ratio: '16:9',
    label: 'بوستر عريض',
    useCase: 'أحدث الحلقات والبطاقات العريضة',
    paddingRatio: 0.03,
  },
  wide_hd: {
    key: 'wide_hd',
    width: 1280,
    height: 720,
    ratio: '16:9',
    label: 'بوستر عريض HD',
    useCase: 'الواجهة الرئيسية للتابلت وبطاقات Android TV',
    paddingRatio: 0.025,
  },
  hero_mobile: {
    key: 'hero_mobile',
    width: 720,
    height: 900,
    ratio: '4:5',
    label: 'غلاف الموبايل',
    useCase: 'الواجهة الرئيسية على الهواتف الذكية',
    paddingRatio: 0.0,
  },
  hero_tv: {
    key: 'hero_tv',
    width: 1470,
    height: 630,
    ratio: '21:9',
    label: 'غلاف التلفزيون',
    useCase: 'الواجهة الرئيسية على Android TV وGoogle TV',
    paddingRatio: 0.035,
  },
  tablet_4x3: {
    key: 'tablet_4x3',
    width: 800,
    height: 600,
    ratio: '4:3',
    label: 'بوستر التابلت',
    useCase: 'الشبكات واللوحات المقسمة على الأجهزة اللوحية',
    paddingRatio: 0.025,
  },
  square: {
    key: 'square',
    width: 600,
    height: 600,
    ratio: '1:1',
    label: 'بوستر مربع',
    useCase: 'الإشعارات والمشغل المصغر والودجت',
    paddingRatio: 0.03,
  },
};

export const POSTER_PRESET_KEYS = Object.keys(POSTER_PRESETS) as PosterPresetKey[];

export function isValidPosterPreset(value: string): value is PosterPresetKey {
  return value in POSTER_PRESETS;
}

export interface PosterVariantSet {
  original: string | null;
  wideOriginal: string | null;
  fitMode: 'contain-ambient';
  androidScaleType: 'FIT_CENTER';
  composeContentScale: 'Fit';
  preservesFullPoster: true;
  allowCrop: false;
  variants: Record<PosterPresetKey, string | null>;
  screenTargets: {
    phone: {card: string | null; wideCard: string | null; hero: string | null; detail: string | null};
    tablet: {card: string | null; wideCard: string | null; hero: string | null; split: string | null};
    tv: {card: string | null; wideCard: string | null; hero: string | null; detail: string | null};
    googleTv: {card: string | null; wideCard: string | null; hero: string | null; recommendation: string | null};
  };
}

function normalizeAbs(origin: string, raw?: string | null): string | null {
  const clean = (raw || '').trim();
  if (!clean) return null;
  if (clean.startsWith('http://') || clean.startsWith('https://')) return clean;
  const base = origin.replace(/\/+$/, '');
  return clean.startsWith('/') ? `${base}${clean}` : `${base}/${clean}`;
}

export function buildPosterFitUrl(
  origin: string,
  sourceUrl: string | null,
  preset: PosterPresetKey,
  format: 'webp' | 'jpg' = 'webp',
): string | null {
  if (!sourceUrl) return null;
  const base = origin.replace(/\/+$/, '');
  const qs = new URLSearchParams({
    url: sourceUrl,
    preset,
    ...(format !== 'webp' ? {format} : {}),
  });
  return `${base}/api/poster-fit?${qs.toString()}`;
}

/**
 * Generates a full multi-screen, zero-crop poster contract for any media item.
 * Works across Web, Android Phone, Tablet, Android TV, and Google TV.
 */
export function buildPosterVariantSet(
  origin: string,
  rawPoster?: string | null,
  rawWidePoster?: string | null,
): PosterVariantSet {
  const original = normalizeAbs(origin, rawPoster);
  const wideOriginal = normalizeAbs(origin, rawWidePoster) || original;
  const portraitSrc = original || wideOriginal;
  const wideSrc = wideOriginal || original;

  const variants: Record<PosterPresetKey, string | null> = {
    portrait: buildPosterFitUrl(origin, portraitSrc, 'portrait'),
    portrait_hd: buildPosterFitUrl(origin, portraitSrc, 'portrait_hd'),
    wide: buildPosterFitUrl(origin, wideSrc, 'wide'),
    wide_hd: buildPosterFitUrl(origin, wideSrc, 'wide_hd'),
    hero_mobile: buildPosterFitUrl(origin, portraitSrc, 'hero_mobile'),
    hero_tv: buildPosterFitUrl(origin, wideSrc, 'hero_tv'),
    tablet_4x3: buildPosterFitUrl(origin, wideSrc, 'tablet_4x3'),
    square: buildPosterFitUrl(origin, portraitSrc, 'square'),
  };

  return {
    original,
    wideOriginal,
    fitMode: 'contain-ambient',
    androidScaleType: 'FIT_CENTER',
    composeContentScale: 'Fit',
    preservesFullPoster: true,
    allowCrop: false,
    variants,
    screenTargets: {
      phone: {
        card: variants.portrait,
        wideCard: variants.wide,
        hero: variants.hero_mobile,
        detail: variants.portrait_hd,
      },
      tablet: {
        card: variants.portrait,
        wideCard: variants.wide_hd,
        hero: variants.wide_hd,
        split: variants.tablet_4x3,
      },
      tv: {
        card: variants.portrait_hd,
        wideCard: variants.wide_hd,
        hero: variants.hero_tv,
        detail: variants.portrait_hd,
      },
      googleTv: {
        card: variants.portrait_hd,
        wideCard: variants.wide_hd,
        hero: variants.hero_tv,
        recommendation: variants.wide,
      },
    },
  };
}

interface CacheEntry {
  buffer: Buffer;
  contentType: string;
  byteLength: number;
  createdAt: number;
}

const MAX_CACHE_ENTRIES = 160;
const MAX_CACHE_BYTES = 40 * 1024 * 1024;
const formattedCache = new Map<string, CacheEntry>();
let totalCacheBytes = 0;

function evictCacheIfNeeded(incomingBytes: number) {
  while (
    (formattedCache.size >= MAX_CACHE_ENTRIES || totalCacheBytes + incomingBytes > MAX_CACHE_BYTES) &&
    formattedCache.size > 0
  ) {
    const oldestKey = formattedCache.keys().next().value;
    if (!oldestKey) break;
    const entry = formattedCache.get(oldestKey);
    if (entry) totalCacheBytes -= entry.byteLength;
    formattedCache.delete(oldestKey);
  }
}

export function getPosterCacheStats() {
  return {
    entries: formattedCache.size,
    maxEntries: MAX_CACHE_ENTRIES,
    bytes: totalCacheBytes,
    mb: Number((totalCacheBytes / (1024 * 1024)).toFixed(2)),
  };
}

/**
 * Renders an uncropped, distortion-free poster at exact target dimensions by
 * compositing the full original image (fit: 'contain') centered over a soft,
 * darkened ambient blur generated from the same poster's own colors.
 */
export async function renderFormattedPoster(
  sourceBuffer: Buffer,
  presetKey: PosterPresetKey,
  format: 'webp' | 'jpg' = 'webp',
  cacheKey?: string,
): Promise<{buffer: Buffer; contentType: string; cacheHit: boolean; width: number; height: number}> {
  const spec = POSTER_PRESETS[presetKey];
  const fullKey = cacheKey ? `${presetKey}:${format}:${cacheKey}` : '';

  if (fullKey) {
    const existing = formattedCache.get(fullKey);
    if (existing) {
      // Refresh LRU order
      formattedCache.delete(fullKey);
      formattedCache.set(fullKey, existing);
      return {
        buffer: existing.buffer,
        contentType: existing.contentType,
        cacheHit: true,
        width: spec.width,
        height: spec.height,
      };
    }
  }

  const rotatedInput = await sharp(sourceBuffer, {failOn: 'none'})
    .rotate()
    .toBuffer({resolveWithObject: true});

  const srcW = Math.max(1, rotatedInput.info.width || 1);
  const srcH = Math.max(1, rotatedInput.info.height || 1);
  const srcRatio = srcW / srcH;
  const targetRatio = spec.width / spec.height;
  const ratioDiff = Math.abs(srcRatio - targetRatio) / targetRatio;

  // Apply gentle ambient margin only when aspect ratios differ noticeably
  const padPct = ratioDiff > 0.08 ? spec.paddingRatio : 0;
  const innerW = Math.max(1, Math.round(spec.width * (1 - padPct * 2)));
  const innerH = Math.max(1, Math.round(spec.height * (1 - padPct * 2)));

  // Background layer: soft blurred ambient fill from the poster itself
  const background = await sharp(rotatedInput.data)
    .resize(spec.width, spec.height, {fit: 'cover', position: 'centre'})
    .blur(Math.max(16, Math.round(Math.min(spec.width, spec.height) * 0.038)))
    .modulate({brightness: 0.42, saturation: 1.08})
    .toBuffer();

  // Foreground layer: 100% of the original poster with ZERO cropping or distortion
  const foreground = await sharp(rotatedInput.data)
    .resize(innerW, innerH, {
      fit: 'contain',
      background: {r: 0, g: 0, b: 0, alpha: 0},
      withoutEnlargement: false,
    })
    .png()
    .toBuffer();

  const composed = sharp(background).composite([
    {
      input: foreground,
      gravity: 'center',
    },
  ]);

  const buffer =
    format === 'jpg'
      ? await composed.jpeg({quality: 86, mozjpeg: true}).toBuffer()
      : await composed.webp({quality: 84, effort: 4}).toBuffer();

  const contentType = format === 'jpg' ? 'image/jpeg' : 'image/webp';

  if (fullKey && buffer.byteLength < 2 * 1024 * 1024) {
    evictCacheIfNeeded(buffer.byteLength);
    formattedCache.set(fullKey, {
      buffer,
      contentType,
      byteLength: buffer.byteLength,
      createdAt: Date.now(),
    });
    totalCacheBytes += buffer.byteLength;
  }

  return {
    buffer,
    contentType,
    cacheHit: false,
    width: spec.width,
    height: spec.height,
  };
}

export interface FormattedPosterManifestEntry {
  id: string;
  title: string;
  type: string;
  originalUrl: string;
  wideOriginalUrl?: string;
  width?: number;
  height?: number;
  aspectRatio?: number;
  orientation?: 'portrait' | 'landscape' | 'square';
  fitMode: 'contain-ambient';
  preservesFullPoster: true;
  allowCrop: false;
  variants: Record<PosterPresetKey, string | null>;
  screenTargets: PosterVariantSet['screenTargets'];
  updatedAt: number;
}

export interface FormattedPosterManifest {
  version: string;
  generatedAt: number;
  totalWorks: number;
  uniquePosters: number;
  breakdown: {
    portrait: number;
    landscape: number;
    square: number;
    failed: number;
  };
  presets: Record<PosterPresetKey, PosterPresetSpec>;
  items: FormattedPosterManifestEntry[];
}

const MANIFEST_PATH = path.resolve(process.cwd(), 'data', 'formatted-posters.json');

export function readFormattedPosterManifest(): FormattedPosterManifest | null {
  try {
    if (!fs.existsSync(MANIFEST_PATH)) return null;
    const raw = fs.readFileSync(MANIFEST_PATH, 'utf8');
    const parsed = JSON.parse(raw) as FormattedPosterManifest;
    if (!parsed || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeFormattedPosterManifest(manifest: FormattedPosterManifest): string {
  const dir = path.dirname(MANIFEST_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, {recursive: true});
  }
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
  return MANIFEST_PATH;
}

export async function probeImageDimensions(
  buffer: Buffer,
): Promise<{width: number; height: number; aspectRatio: number; orientation: 'portrait' | 'landscape' | 'square'}> {
  const meta = await sharp(buffer, {failOn: 'none'}).rotate().metadata();
  const width = Math.max(1, meta.width || 1);
  const height = Math.max(1, meta.height || 1);
  const aspectRatio = Number((width / height).toFixed(3));
  const orientation =
    Math.abs(aspectRatio - 1) <= 0.12
      ? 'square'
      : aspectRatio > 1
        ? 'landscape'
        : 'portrait';
  return {width, height, aspectRatio, orientation};
}

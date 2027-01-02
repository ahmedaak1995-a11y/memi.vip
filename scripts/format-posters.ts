/**
 * CLI Poster Formatting & Multi-Screen Normalization Script
 * Usage: npx tsx scripts/format-posters.ts [baseUrl]
 *
 * Scans every work from the live catalog (featured, latest episodes, series, movies, archive),
 * probes each poster's real dimensions & orientation, validates multi-screen formatting via sharp
 * (zero cropping & zero distortion using contain-over-ambient-blur), and saves the complete
 * Android & Web manifest to data/formatted-posters.json.
 */
import type {HomeCatalog, MediaItem} from '../src/types.ts';
import {
  POSTER_PRESETS,
  buildPosterVariantSet,
  probeImageDimensions,
  writeFormattedPosterManifest,
  type FormattedPosterManifest,
  type FormattedPosterManifestEntry,
} from '../server/posterFormatter.ts';

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function isSafeHttpsOrHttp(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h === '127.0.0.1' || h === '::1') {
      return raw.startsWith('http://127.0.0.1:3000/') || raw.startsWith('http://localhost:3000/');
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchCatalogWorks(baseUrl: string): Promise<MediaItem[]> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const map = new Map<string, MediaItem>();

  const res = await fetch(`${cleanBase}/api/home`, {
    headers: {'User-Agent': USER_AGENT},
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch /api/home (HTTP ${res.status})`);
  }
  const home = (await res.json()) as HomeCatalog;
  const groups = [
    ...(home.featured || []),
    ...(home.latestEpisodes || []),
    ...(home.allSeries || []),
    ...(home.movies || []),
    ...(home.completedSeries || []),
    ...((home.customSections || []).flatMap((s) => s.items || [])),
  ];
  for (const item of groups) {
    if (item && item.id && item.poster) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

async function probePoster(url: string) {
  if (!isSafeHttpsOrHttp(url)) return null;
  try {
    const origin = new URL(url).origin;
    const res = await fetch(url, {
      headers: {'User-Agent': USER_AGENT, Referer: `${origin}/`},
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > 12 * 1024 * 1024) return null;
    return await probeImageDimensions(buf);
  } catch {
    return null;
  }
}

async function run() {
  const baseUrl = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/+$/, '');
  console.log(`[poster-formatter] Fetching catalog from ${baseUrl} ...`);
  const works = await fetchCatalogWorks(baseUrl);
  console.log(`[poster-formatter] Found ${works.length} unique works with posters.`);

  const probeCache = new Map<
    string,
    Awaited<ReturnType<typeof probePoster>>
  >();

  let portrait = 0;
  let landscape = 0;
  let square = 0;
  let failed = 0;

  // Bounded concurrency (6 parallel probes)
  const uniqueUrls = Array.from(new Set(works.map((w) => w.poster).filter(Boolean)));
  console.log(`[poster-formatter] Probing ${uniqueUrls.length} unique poster images...`);

  const concurrency = 6;
  for (let i = 0; i < uniqueUrls.length; i += concurrency) {
    const batch = uniqueUrls.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (url) => {
        const meta = await probePoster(url);
        probeCache.set(url, meta);
        if (!meta) {
          failed += 1;
        } else if (meta.orientation === 'portrait') {
          portrait += 1;
        } else if (meta.orientation === 'landscape') {
          landscape += 1;
        } else {
          square += 1;
        }
      }),
    );
  }

  const now = Date.now();
  const entries: FormattedPosterManifestEntry[] = works.map((item) => {
    const meta = probeCache.get(item.poster) || null;
    const variantSet = buildPosterVariantSet(baseUrl, item.poster, item.widePoster);
    return {
      id: item.id,
      title: item.title,
      type: item.type,
      originalUrl: variantSet.original || item.poster,
      ...(variantSet.wideOriginal ? {wideOriginalUrl: variantSet.wideOriginal} : {}),
      ...(meta
        ? {
            width: meta.width,
            height: meta.height,
            aspectRatio: meta.aspectRatio,
            orientation: meta.orientation,
          }
        : {}),
      fitMode: 'contain-ambient',
      preservesFullPoster: true,
      allowCrop: false,
      variants: variantSet.variants,
      screenTargets: variantSet.screenTargets,
      updatedAt: now,
    };
  });

  const manifest: FormattedPosterManifest = {
    version: '1.0.0',
    generatedAt: now,
    totalWorks: entries.length,
    uniquePosters: uniqueUrls.length,
    breakdown: {portrait, landscape, square, failed},
    presets: POSTER_PRESETS,
    items: entries,
  };

  const outPath = writeFormattedPosterManifest(manifest);
  console.log(`[poster-formatter] Done! Wrote manifest to ${outPath}`);
  console.log(
    `[poster-formatter] Breakdown -> portrait: ${portrait}, landscape: ${landscape}, square: ${square}, failed: ${failed}`,
  );
}

run().catch((err) => {
  console.error('[poster-formatter] Error:', err instanceof Error ? err.message : err);
  process.exit(1);
});

/**
 * Standalone CLI script to crawl all pages of the primary source (3ashiq.com / 3iskk.xyz),
 * enter every series to index all episodes & seasons, or continuously watch for new episodes.
 *
 * Usage:
 *   npx tsx scripts/crawl-source.ts --full
 *   npx tsx scripts/crawl-source.ts --full --max-pages=10 --max-series=50
 *   npx tsx scripts/crawl-source.ts --series-only --force
 *   npx tsx scripts/crawl-source.ts --latest
 *   npx tsx scripts/crawl-source.ts --watch --interval-min=5
 */
import {
  checkForNewEpisodesAuto,
  getFullCatalogStats,
  startCrawlerRun,
  waitForActiveCrawler,
} from '../server/fullCatalogCrawler.ts';

const args = process.argv.slice(2);
const hasFlag = (name: string) => args.includes(name);
const getNumArg = (prefix: string): number | undefined => {
  const found = args.find((a) => a.startsWith(`${prefix}=`));
  if (!found) return undefined;
  const n = Number(found.slice(prefix.length + 1));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
};

async function main() {
  const isWatch = hasFlag('--watch');
  const isLatest = hasFlag('--latest');
  const isSeriesOnly = hasFlag('--series-only');
  const force = hasFlag('--force');
  const maxPages = getNumArg('--max-pages');
  const maxSeries = getNumArg('--max-series');
  const intervalMin = Math.max(1, getNumArg('--interval-min') || 5);

  const mode: 'full' | 'latest' | 'series' = isLatest
    ? 'latest'
    : isSeriesOnly
      ? 'series'
      : 'full';

  console.log(`[crawler] Starting mode=${mode} maxPages=${maxPages ?? 'ALL'} maxSeries=${maxSeries ?? 'ALL'} force=${force}`);
  console.log('[crawler] Current index stats:', getFullCatalogStats());

  if (isWatch) {
    console.log(`[crawler] Continuous watch mode active (every ${intervalMin} min). Press Ctrl+C to stop.`);
    const tick = async () => {
      const res = await checkForNewEpisodesAuto({
        pages: maxPages || 2,
        rollingSeriesBatch: 10,
        onNewContent: (s) => {
          console.log(`[watch] New content! +${s.newSeries} series, +${s.newEpisodes} episodes, +${s.newMovies} movies`);
        },
      });
      console.log(`[watch] Check done:`, res, 'stats:', getFullCatalogStats());
    };
    await tick();
    setInterval(() => void tick(), intervalMin * 60 * 1000);
    return;
  }

  const started = startCrawlerRun({
    mode,
    maxPages,
    maxSeries,
    force,
    onLog: (msg) => console.log(`  ${msg}`),
  });

  if (!started.started) {
    console.log('[crawler] Already running:', started.message);
    return;
  }

  const result = await waitForActiveCrawler();
  console.log('\n[crawler] Finished:', result?.lastMessage);
  console.log('[crawler] Final stats:', getFullCatalogStats());
}

main().catch((err) => {
  console.error('[crawler] Fatal error:', err);
  process.exit(1);
});

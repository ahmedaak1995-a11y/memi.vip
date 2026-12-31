import {runFullMetadataEnrichment} from '../server/metadataEnricher.ts';
import {getMetadataEnrichmentStats} from '../server/fullCatalogCrawler.ts';

const args = process.argv.slice(2);
const maxSeriesArg = args.find((a) => a.startsWith('--max-series='));
const maxMoviesArg = args.find((a) => a.startsWith('--max-movies='));
const maxSeries = maxSeriesArg ? Math.max(1, parseInt(maxSeriesArg.split('=')[1], 10) || 40) : 40;
const maxMovies = maxMoviesArg ? Math.max(0, parseInt(maxMoviesArg.split('=')[1], 10) || 12) : 12;
const force = args.includes('--force');

console.log(`[MIMI Metadata Enricher] Starting (maxSeries=${maxSeries}, maxMovies=${maxMovies}, force=${force})...`);

const result = await runFullMetadataEnrichment({
  maxSeries,
  maxMovies,
  force,
  onLog: (msg) => console.log(`  ${msg}`),
});

console.log('[MIMI Metadata Enricher] Done:', result);
console.log('[MIMI Metadata Stats]:', getMetadataEnrichmentStats());

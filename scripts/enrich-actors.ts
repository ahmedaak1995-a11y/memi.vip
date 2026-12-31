import {enrichSeriesCastBatch} from '../server/actorEnricher.ts';
import {getActorIndexStats} from '../server/actorIndex.ts';

const args = process.argv.slice(2);
const maxSeriesArg = args.find((a) => a.startsWith('--max-series='));
const maxSeries = maxSeriesArg ? Math.max(1, parseInt(maxSeriesArg.split('=')[1], 10) || 15) : 15;
const limitArg = args.find((a) => a.startsWith('--limit='));
const maxActors = limitArg ? Math.max(1, parseInt(limitArg.split('=')[1], 10) || 60) : undefined;
const force = args.includes('--force');
const photosOnly = args.includes('--photos-only');

console.log(
  `[MIMI Actor Enricher] Starting (maxSeries=${maxSeries}, maxActors=${maxActors ?? 'auto'}, force=${force}, photosOnly=${photosOnly})...`,
);

const result = await enrichSeriesCastBatch({
  maxSeries,
  ...(maxActors ? {maxActors} : {}),
  force,
  photosOnly,
  onLog: (msg) => console.log(`  ${msg}`),
});

const stats = getActorIndexStats();
console.log('[MIMI Actor Enricher] Done:', {
  seriesEnriched: result.seriesEnriched,
  processedSeries: result.processedSeries,
  actorsAdded: result.actorsAdded,
  photosResolved: result.photosResolved,
  totalActorsIndexed: stats.actorsCount,
  actorsWithPhotos: stats.photosCount,
});

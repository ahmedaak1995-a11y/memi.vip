/**
 * Standalone CLI script to detect and remove all duplicate content across
 * data/full-catalog.json, data/catalog-cache-v3.json, data/admin-store.json,
 * and data/actor-index.json.
 *
 * Usage:
 *   npx tsx scripts/dedupe-catalog.ts --dry-run
 *   npx tsx scripts/dedupe-catalog.ts
 */
import {runFullDuplicateCleanup} from '../server/duplicateCleaner.ts';

const dryRun = process.argv.includes('--dry-run');

console.log(`[dedupe] Running duplicate content cleanup (dryRun=${dryRun})...`);
const report = runFullDuplicateCleanup({dryRun});

console.log(`\n[dedupe] Done in ${report.durationMs}ms`);
console.log(
  `[dedupe] Total before=${report.totalBefore} | after=${report.totalAfter} | removed=${report.totalRemoved}`,
);
console.log('\nBreakdown:');
for (const b of report.buckets) {
  console.log(`  - ${b.label}: ${b.before} -> ${b.after} (removed ${b.removed})`);
}
if (report.samples.length > 0) {
  console.log(`\nSample duplicates (${report.samples.length}):`);
  for (const s of report.samples.slice(0, 12)) {
    console.log(`  [${s.bucket}] - "${s.removedTitle}" -> kept "${s.keptTitle}" (${s.reason})`);
  }
}

// Queries every source in parallel and merges the results.
// One failing source never stops the others: fetchSource never throws, and allSettled guards anyway.
import { SOURCES, fetchSource } from './sources.js';
import { mergeResults } from './merge.js';

export async function lookupProduct(gtin, deps = {}, sources = SOURCES) {
  const settled = await Promise.allSettled(sources.map((s) => fetchSource(s, gtin, deps)));

  const results = settled.map((outcome, i) =>
    outcome.status === 'fulfilled'
      ? outcome.value
      : { id: sources[i].id, name: sources[i].name, priority: sources[i].priority,
          status: 'error', product: null, error: String(outcome.reason?.message || outcome.reason), cached: false }
  );

  return mergeResults(gtin, results);
}

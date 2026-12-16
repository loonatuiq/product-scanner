// Combines per-source results into one product.
// Rules:
//  1. Text fields: the highest-priority source that has a value wins. Lower-priority sources
//     only fill fields the winner lacks, so a fuller record is never erased by a sparser one.
//  2. Lists (additives, allergens): union of all sources, in priority order.
//  3. Nutrition: per key, the source with the most nutrition values is preferred (ties go to
//     priority), so a single missing value does not hide a complete block from another source.
//  4. Every field records the source it came from in `sources`.

export const TEXT_FIELDS = ['name', 'brands', 'quantity', 'ingredients', 'nutriscore', 'nova', 'image'];
export const LIST_FIELDS = ['additives', 'allergens'];
export const NUTRITION_KEYS = ['kcal', 'protein', 'fat', 'carbs', 'sugars', 'salt'];

const hasValue = (v) =>
  v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0);

const byPriority = (a, b) => a.priority - b.priority;

const completeness = (r) =>
  NUTRITION_KEYS.filter((k) => r.product?.nutrition?.[k] != null).length;

export function mergeResults(gtin, results) {
  const providers = results.map((r) => ({
    id: r.id,
    name: r.name,
    status: r.status,
    ...(r.error ? { error: r.error } : {}),
    cached: Boolean(r.cached),
  }));

  const found = results
    .filter((r) => r.status === 'found' && r.product)
    .sort(byPriority);

  if (found.length === 0) {
    return { found: false, gtin, providers };
  }

  const out = {
    found: true,
    gtin,
    name: null,
    brands: null,
    quantity: null,
    ingredients: null,
    nutriscore: null,
    nova: null,
    image: null,
    additives: [],
    allergens: [],
    nutrition: Object.fromEntries(NUTRITION_KEYS.map((k) => [k, null])),
    sources: {},
    providers,
  };

  for (const field of TEXT_FIELDS) {
    const hit = found.find((r) => hasValue(r.product[field]));
    if (hit) {
      out[field] = hit.product[field];
      out.sources[field] = hit.id;
    }
  }

  for (const field of LIST_FIELDS) {
    const contributors = found.filter((r) => hasValue(r.product[field]));
    out[field] = [...new Set(contributors.flatMap((r) => r.product[field]))];
    if (contributors.length) out.sources[field] = contributors.map((r) => r.id);
  }

  const ranked = found
    .filter((r) => completeness(r) > 0)
    .sort((a, b) => completeness(b) - completeness(a) || byPriority(a, b));

  for (const key of NUTRITION_KEYS) {
    const hit = ranked.find((r) => r.product.nutrition[key] != null);
    if (hit) {
      out.nutrition[key] = hit.product.nutrition[key];
      out.sources[`nutrition.${key}`] = hit.id;
    }
  }

  return out;
}

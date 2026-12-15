// Product databases. All are public and keyless.
// - Open Food Facts: primary source for food.
// - Open Beauty Facts: cosmetics and personal care.
// - Open Products Facts: universal source for other goods. Its endpoint is not verified yet;
//   if it fails, the lookup continues with the other sources and reports it as "error".

export const FIELDS = [
  'code', 'product_name', 'product_name_ru', 'brands', 'quantity',
  'ingredients_text', 'ingredients_text_ru', 'nutriments', 'nutriscore_grade',
  'nova_group', 'additives_tags', 'allergens_tags', 'image_front_small_url',
].join(',');

// Lower priority number wins when two sources have the same field.
export const SOURCES = [
  { id: 'off', name: 'Open Food Facts', base: 'https://world.openfoodfacts.org/api/v2/product', priority: 1 },
  { id: 'obf', name: 'Open Beauty Facts', base: 'https://world.openbeautyfacts.org/api/v2/product', priority: 2 },
  { id: 'opf', name: 'Open Products Facts', base: 'https://world.openproductsfacts.org/api/v2/product', priority: 3 },
];

const TTL_FOUND = 86400;      // seconds
const TTL_NOT_FOUND = 3600;
const DEFAULT_TIMEOUT_MS = 6000;

// Never throws. Returns one of:
//   { status: 'found', product }   { status: 'not_found' }   { status: 'error', error }
export async function fetchSource(source, gtin, deps = {}) {
  const {
    fetchImpl = fetch,
    cache = null,
    waitUntil = () => {},
    userAgent = 'ProductScanner',
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = deps;

  const base = { id: source.id, name: source.name, priority: source.priority };
  const key = new Request(`https://cache.internal/source/${source.id}/${gtin}`);

  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) {
        const stored = await hit.json();
        return { ...base, status: stored.status, product: stored.product ?? null, cached: true };
      }
    } catch {
      // Cache read failed: fall through to the network.
    }
  }

  const remember = (result) => {
    if (cache && (result.status === 'found' || result.status === 'not_found')) {
      const ttl = result.status === 'found' ? TTL_FOUND : TTL_NOT_FOUND;
      const body = JSON.stringify({ status: result.status, product: result.product ?? null });
      const stored = new Response(body, {
        headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttl}` },
      });
      try {
        waitUntil(Promise.resolve(cache.put(key, stored)).catch(() => {}));
      } catch {
        // Caching is best effort.
      }
    }
    return result;
  };

  try {
    const res = await fetchImpl(`${source.base}/${gtin}.json?fields=${FIELDS}`, {
      headers: { Accept: 'application/json', 'User-Agent': userAgent },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 404) {
      return remember({ ...base, status: 'not_found', product: null, cached: false });
    }
    if (!res.ok) {
      return { ...base, status: 'error', product: null, error: `HTTP ${res.status}`, cached: false };
    }

    const data = await res.json();
    if (data.status !== 1 || !data.product) {
      return remember({ ...base, status: 'not_found', product: null, cached: false });
    }
    return remember({ ...base, status: 'found', product: normalizeProduct(data.product), cached: false });
  } catch (error) {
    return { ...base, status: 'error', product: null, error: describeError(error), cached: false };
  }
}

// Maps one database record to the shared field set used by merge.js.
export function normalizeProduct(p) {
  const n = p.nutriments || {};
  const pick = (...values) => values.find((v) => v !== undefined && v !== null && v !== '') ?? null;
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

  return {
    name: pick(p.product_name_ru, p.product_name),
    brands: pick(p.brands),
    quantity: pick(p.quantity),
    ingredients: pick(p.ingredients_text_ru, p.ingredients_text),
    nutriscore: pick(p.nutriscore_grade),
    nova: pick(p.nova_group),
    additives: Array.isArray(p.additives_tags) ? p.additives_tags : [],
    allergens: Array.isArray(p.allergens_tags) ? p.allergens_tags : [],
    image: pick(p.image_front_small_url),
    nutrition: {
      kcal: num(n['energy-kcal_100g']),
      protein: num(n.proteins_100g),
      fat: num(n.fat_100g),
      carbs: num(n.carbohydrates_100g),
      sugars: num(n.sugars_100g),
      salt: num(n.salt_100g),
    },
  };
}

function describeError(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return 'timeout';
  if (error instanceof TypeError) return 'network error';
  return error?.message || 'unknown error';
}

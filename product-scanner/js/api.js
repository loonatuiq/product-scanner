// Open Food Facts lookup. No API key needed.
// Docs: https://openfoodfacts.github.io/openfoodfacts-server/api/

const BASE = 'https://world.openfoodfacts.org/api/v2/product';
const FIELDS = [
  'code', 'product_name', 'product_name_ru', 'brands', 'quantity',
  'ingredients_text', 'ingredients_text_ru', 'nutriments', 'nutriscore_grade',
  'nova_group', 'additives_tags', 'allergens_tags', 'image_front_small_url',
].join(',');

export async function fetchProduct(gtin) {
  const res = await fetch(`${BASE}/${gtin}.json?fields=${FIELDS}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`Open Food Facts returned ${res.status}`);

  const data = await res.json();
  if (data.status !== 1 || !data.product) return null; // not in database
  return normalize(data.product, gtin);
}

function normalize(p, gtin) {
  const n = p.nutriments || {};
  return {
    gtin,
    name: p.product_name_ru || p.product_name || 'Unnamed product',
    brands: p.brands || '',
    quantity: p.quantity || '',
    ingredients: p.ingredients_text_ru || p.ingredients_text || '',
    nutriscore: p.nutriscore_grade || null,
    nova: p.nova_group ?? null,
    additives: p.additives_tags || [],
    allergens: p.allergens_tags || [],
    image: p.image_front_small_url || null,
    nutrition: {
      kcal: n['energy-kcal_100g'] ?? null,
      protein: n.proteins_100g ?? null,
      fat: n.fat_100g ?? null,
      carbs: n.carbohydrates_100g ?? null,
      sugars: n.sugars_100g ?? null,
      salt: n.salt_100g ?? null,
    },
  };
}

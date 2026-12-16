import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchSource, normalizeProduct } from '../src/sources.js';

const OFF = { id: 'off', name: 'Open Food Facts', priority: 1, base: 'https://off.test/api/v2/product' };
const GTIN = '4600080431112';
const KEY = `https://cache.internal/source/off/${GTIN}`;
const res = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeCache(entries = {}) {
  const store = new Map(Object.entries(entries));
  const puts = [];
  return {
    store,
    puts,
    async match(req) { const hit = store.get(req.url); return hit ? hit.clone() : undefined; },
    async put(req, response) { puts.push({ url: req.url, cacheControl: response.headers.get('cache-control') }); store.set(req.url, response.clone()); },
  };
}

test('found: normalized product, Russian name preferred, UA header sent', async () => {
  let headers;
  const fetchImpl = async (url, init) => {
    headers = init.headers;
    return res(200, { status: 1, product: { product_name: 'Milk', product_name_ru: 'Молоко', nutriments: { proteins_100g: 3.2 } } });
  };
  const r = await fetchSource(OFF, GTIN, { fetchImpl, userAgent: 'UA-test' });
  assert.equal(r.status, 'found');
  assert.equal(r.product.name, 'Молоко');
  assert.equal(r.product.nutrition.protein, 3.2);
  assert.equal(headers['User-Agent'], 'UA-test');
});

test('404 and status 0 are not_found', async () => {
  assert.equal((await fetchSource(OFF, GTIN, { fetchImpl: async () => res(404, {}) })).status, 'not_found');
  assert.equal((await fetchSource(OFF, GTIN, { fetchImpl: async () => res(200, { status: 0 }) })).status, 'not_found');
});

test('HTTP 503 is an error with the status', async () => {
  const r = await fetchSource(OFF, GTIN, { fetchImpl: async () => res(503, {}) });
  assert.equal(r.status, 'error');
  assert.equal(r.error, 'HTTP 503');
});

test('network failure is an error and never throws', async () => {
  const r = await fetchSource(OFF, GTIN, { fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  assert.equal(r.status, 'error');
  assert.equal(r.error, 'network error');
});

test('a cached found result is returned without a network call', async () => {
  const cache = fakeCache({ [KEY]: res(200, { status: 'found', product: { name: 'Cached' } }) });
  const fetchImpl = async () => { throw new Error('network must not be called'); };
  const r = await fetchSource(OFF, GTIN, { fetchImpl, cache });
  assert.equal(r.status, 'found');
  assert.equal(r.product.name, 'Cached');
  assert.equal(r.cached, true);
});

test('found and not_found are cached with TTLs; errors are not cached', async () => {
  const cache = fakeCache();
  await fetchSource(OFF, GTIN, { fetchImpl: async () => res(200, { status: 1, product: { product_name: 'X' } }), cache, waitUntil: () => {} });
  await fetchSource(OFF, '4600000000000', { fetchImpl: async () => res(404, {}), cache, waitUntil: () => {} });
  await fetchSource(OFF, '4600000000001', { fetchImpl: async () => res(503, {}), cache, waitUntil: () => {} });
  const ttls = cache.puts.map((p) => p.cacheControl);
  assert.deepEqual(ttls, ['public, max-age=86400', 'public, max-age=3600']);
});

test('a slow source times out', async () => {
  const hanging = (url, init) => new Promise((_, reject) => {
    const keepAlive = setTimeout(() => {}, 1000);
    init.signal.addEventListener('abort', () => { clearTimeout(keepAlive); const e = new Error('x'); e.name = 'TimeoutError'; reject(e); });
  });
  const r = await fetchSource(OFF, GTIN, { fetchImpl: hanging, timeoutMs: 20 });
  assert.equal(r.status, 'error');
  assert.equal(r.error, 'timeout');
});

test('normalizeProduct treats empty strings and missing values as null', () => {
  const p = normalizeProduct({ product_name: '', brands: '', nutriments: { fat_100g: 'x' } });
  assert.equal(p.name, null);
  assert.equal(p.brands, null);
  assert.equal(p.nutrition.fat, null);
  assert.deepEqual(p.additives, []);
});

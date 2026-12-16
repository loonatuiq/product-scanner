import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../src/router.js';

const GTIN = '4600080431112';
const res = (status, body = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const req = (path, init) => new Request('https://app.test' + path, init);
const noCache = () => ({ async match() { return undefined; }, async put() {} });

test('health endpoint', async () => {
  const r = await handleRequest(req('/api/health'), {}, null, {});
  assert.equal(r.status, 200);
  assert.equal((await r.json()).ok, true);
});

test('invalid barcode returns 400', async () => {
  const r = await handleRequest(req('/api/product/abc'), {}, null, {});
  assert.equal(r.status, 400);
});

test('non-GET API method returns 405', async () => {
  const r = await handleRequest(req('/api/product/' + GTIN, { method: 'POST' }), {}, null, {});
  assert.equal(r.status, 405);
});

test('static paths go to the ASSETS binding', async () => {
  const env = { ASSETS: { fetch: async (request) => new Response('asset:' + new URL(request.url).pathname) } };
  const r = await handleRequest(req('/js/app.js'), env, null, {});
  assert.equal(await r.text(), 'asset:/js/app.js');
});

test('found product: 200 with merged data and provider list', async () => {
  const fetchImpl = async (url) => url.startsWith('https://world.openfoodfacts.org')
    ? res(200, { status: 1, product: { product_name_ru: 'Молоко', nutriments: { 'energy-kcal_100g': 64 } } })
    : res(404);
  const r = await handleRequest(req('/api/product/' + GTIN), {}, null, { fetchImpl, cache: noCache() });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.name, 'Молоко');
  assert.equal(body.nutrition.kcal, 64);
  assert.equal(body.providers.length, 3);
});

test('unknown everywhere: 404', async () => {
  const r = await handleRequest(req('/api/product/' + GTIN), {}, null, { fetchImpl: async () => res(404), cache: noCache() });
  assert.equal(r.status, 404);
});

test('all sources failing: 502 with provider details', async () => {
  const r = await handleRequest(req('/api/product/' + GTIN), {}, null, {
    fetchImpl: async () => res(503), cache: noCache(),
  });
  assert.equal(r.status, 502);
  const body = await r.json();
  assert.ok(body.providers.every((p) => p.status === 'error'));
});

test('CONTACT from the environment is sent in the User-Agent', async () => {
  let ua;
  const fetchImpl = async (url, init) => { ua = init.headers['User-Agent']; return res(404); };
  await handleRequest(req('/api/product/' + GTIN), { CONTACT: 'me@example.com' }, null, { fetchImpl, cache: noCache() });
  assert.equal(ua, 'ProductScanner/0.2 (me@example.com)');
});

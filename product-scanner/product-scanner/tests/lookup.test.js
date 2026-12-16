import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupProduct } from '../src/lookup.js';

const GTIN = '4600080431112';
const SOURCES = [
  { id: 'off', name: 'OFF', base: 'https://off.test/p', priority: 1 },
  { id: 'obf', name: 'OBF', base: 'https://obf.test/p', priority: 2 },
  { id: 'opf', name: 'OPF', base: 'https://opf.test/p', priority: 3 },
];
const res = (status, body = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const found = (name) => res(200, { status: 1, product: { product_name: name } });

test('sources are queried in parallel', { timeout: 2000 }, async () => {
  let started = 0;
  let release;
  const gate = new Promise((r) => { release = r; });
  const fetchImpl = async () => {
    started++;
    if (started === SOURCES.length) release();
    await gate;
    return res(404);
  };
  const r = await lookupProduct(GTIN, { fetchImpl }, SOURCES);
  assert.equal(r.found, false);
  assert.equal(started, 3);
});

test('one failing source does not stop the others', async () => {
  const fetchImpl = async (url) => {
    if (url.startsWith('https://off.test')) throw new TypeError('fetch failed');
    if (url.startsWith('https://obf.test')) return found('Крем');
    return res(404);
  };
  const r = await lookupProduct(GTIN, { fetchImpl }, SOURCES);
  assert.equal(r.found, true);
  assert.equal(r.name, 'Крем');
  assert.equal(r.sources.name, 'obf');
  assert.deepEqual(r.providers.map((p) => p.status), ['error', 'found', 'not_found']);
});

test('every source reports not_found', async () => {
  const r = await lookupProduct(GTIN, { fetchImpl: async () => res(404) }, SOURCES);
  assert.equal(r.found, false);
  assert.ok(r.providers.every((p) => p.status === 'not_found'));
});

test('a second lookup is served from cache and makes no requests', async () => {
  const store = new Map();
  const cache = {
    async match(req) { const h = store.get(req.url); return h ? h.clone() : undefined; },
    async put(req, response) { store.set(req.url, response.clone()); },
  };
  let calls = 0;
  const fetchImpl = async () => { calls++; return found('Молоко'); };
  const deps = { fetchImpl, cache, waitUntil: () => {} };

  await lookupProduct(GTIN, deps, SOURCES);
  const callsAfterFirst = calls;
  const second = await lookupProduct(GTIN, deps, SOURCES);

  assert.equal(calls, callsAfterFirst);
  assert.equal(second.name, 'Молоко');
  assert.ok(second.providers.every((p) => p.cached));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchProduct } from '../public/js/api.js';

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('client returns merged product from the Worker', async () => {
  const body = { found: true, gtin: '4600080431112', name: 'Молоко', providers: [] };
  const fetchImpl = async (url) => {
    assert.equal(url, '/api/product/4600080431112');
    return json(200, body);
  };
  assert.deepEqual(await fetchProduct('4600080431112', { fetchImpl }), body);
});

test('client returns null on 404', async () => {
  assert.equal(await fetchProduct('4600000000000', { fetchImpl: async () => json(404, { found: false }) }), null);
});

test('client reports unavailable databases with their names', async () => {
  const body = { error: 'sources unavailable', providers: [
    { name: 'Open Food Facts', status: 'error' },
    { name: 'Open Beauty Facts', status: 'timeout' },
  ] };
  await assert.rejects(
    fetchProduct('4600080431112', { fetchImpl: async () => json(502, body) }),
    /Open Food Facts \(error\), Open Beauty Facts \(timeout\)/
  );
});

test('client reports a connection error', async () => {
  await assert.rejects(
    fetchProduct('4600080431112', { fetchImpl: async () => { throw new TypeError('fetch failed'); } }),
    /нет соединения/
  );
});

test('client times out instead of hanging', async () => {
  const hanging = (url, init) => new Promise((_, reject) => {
    const keepAlive = setTimeout(() => {}, 1000);
    init.signal.addEventListener('abort', () => {
      clearTimeout(keepAlive);
      const e = new Error('aborted'); e.name = 'TimeoutError'; reject(e);
    });
  });
  await assert.rejects(fetchProduct('4600080431112', { fetchImpl: hanging, timeoutMs: 20 }), /не ответил/);
});

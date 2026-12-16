import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkMarkingCode, normalizeCheck, resolveBaseUrl, verdictOf, MarkingError, DEFAULT_MARKING_BASE_URL,
} from '../src/marking.js';
import { handleRequest } from '../src/router.js';

const CODE = '0104600080431112' + '21ABC123' + '\u001d' + '91EE06' + '\u001d' + '92' + 'A'.repeat(20);
const jsonRes = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json' },
});

test('verified code: found and valid, nested data wins over root fields', () => {
  const raw = {
    codeFounded: true,
    checkResult: true,
    category: 'shoes',
    productName: 'root name',
    shoesData: { productName: 'Кроссовки X', producerName: 'ООО Пример', status: 'EMITTED' },
  };
  const result = normalizeCheck(raw, CODE);
  assert.equal(result.verdict, 'verified');
  assert.equal(result.productName, 'Кроссовки X');
  assert.equal(result.producerName, 'ООО Пример');
  assert.equal(result.status, 'EMITTED');
  assert.equal(result.category, 'shoes');
});

test('found but rejected code is "failed", not "verified"', () => {
  assert.equal(normalizeCheck({ codeFounded: true, checkResult: false }, CODE).verdict, 'failed');
});

test('unknown code is "not_found"', () => {
  assert.equal(normalizeCheck({ codeFounded: false, checkResult: false }, CODE).verdict, 'not_found');
});

test('missing fields never turn into a positive verdict', () => {
  const result = normalizeCheck({}, CODE);
  assert.equal(result.found, false);
  assert.equal(result.valid, false);
  assert.equal(result.verdict, 'not_found');
  assert.equal(result.productName, null);
});

test('empty strings become null', () => {
  assert.equal(normalizeCheck({ codeFounded: true, checkResult: true, productName: '' }, CODE).productName, null);
});

test('verdictOf matches the rules', () => {
  assert.equal(verdictOf({ found: true, valid: true }), 'verified');
  assert.equal(verdictOf({ found: true, valid: false }), 'failed');
  assert.equal(verdictOf({ found: false, valid: true }), 'not_found');
});

test('checkMarkingCode calls the public endpoint with an encoded code and codeType', async () => {
  let seenUrl = null;
  const fetchImpl = async (url, init) => {
    seenUrl = url;
    assert.equal(init.headers.Accept, 'application/json');
    return jsonRes(200, { codeFounded: true, checkResult: true });
  };
  const result = await checkMarkingCode(CODE, 'datamatrix', { fetchImpl });
  assert.equal(result.verdict, 'verified');
  assert.ok(seenUrl.startsWith(DEFAULT_MARKING_BASE_URL + '/check?code='));
  assert.ok(seenUrl.includes(encodeURIComponent(CODE)));
  assert.ok(seenUrl.endsWith('&codeType=datamatrix'));
});

test('rejects empty, oversized and unknown-type input before any network call', async () => {
  const fetchImpl = async () => { throw new Error('must not be called'); };
  await assert.rejects(checkMarkingCode('   ', 'datamatrix', { fetchImpl }), (e) => e instanceof MarkingError && e.status === 400);
  await assert.rejects(checkMarkingCode('1'.repeat(600), 'datamatrix', { fetchImpl }), (e) => e.status === 400);
  await assert.rejects(checkMarkingCode(CODE, 'pdf417', { fetchImpl }), (e) => e.status === 400);
});

test('network failure and timeout become 502 MarkingError', async () => {
  await assert.rejects(
    checkMarkingCode(CODE, 'datamatrix', { fetchImpl: async () => { throw new TypeError('fail'); } }),
    (e) => e.status === 502 && /network error/.test(e.message),
  );
  const abort = new Error('aborted'); abort.name = 'TimeoutError';
  await assert.rejects(
    checkMarkingCode(CODE, 'datamatrix', { fetchImpl: async () => { throw abort; } }),
    (e) => e.status === 502 && /timeout/.test(e.message),
  );
});

test('HTTP error and non-JSON body are reported, not treated as a result', async () => {
  await assert.rejects(
    checkMarkingCode(CODE, 'datamatrix', { fetchImpl: async () => new Response('x', { status: 503 }) }),
    (e) => e.status === 502 && /503/.test(e.message),
  );
  await assert.rejects(
    checkMarkingCode(CODE, 'datamatrix', { fetchImpl: async () => new Response('<html>', { status: 200 }) }),
    (e) => e.status === 502,
  );
});

test('base URL override is accepted only for https crpt.ru hosts', () => {
  assert.equal(resolveBaseUrl('https://mobile.api.crpt.ru/mobile/'), 'https://mobile.api.crpt.ru/mobile');
  assert.equal(resolveBaseUrl('http://mobile.api.crpt.ru/mobile'), DEFAULT_MARKING_BASE_URL);
  assert.equal(resolveBaseUrl('https://evil.example.com'), DEFAULT_MARKING_BASE_URL);
  assert.equal(resolveBaseUrl('https://crpt.ru.evil.com'), DEFAULT_MARKING_BASE_URL);
  assert.equal(resolveBaseUrl('not a url'), DEFAULT_MARKING_BASE_URL);
  assert.equal(resolveBaseUrl(undefined), DEFAULT_MARKING_BASE_URL);
});

test('route: GET /api/marking/check returns normalized JSON and is never cached', async () => {
  const fetchImpl = async () => jsonRes(200, { codeFounded: true, checkResult: true, productName: 'Тест' });
  const r = await handleRequest(
    new Request('https://app.test/api/marking/check?codeType=datamatrix&code=' + encodeURIComponent(CODE)),
    {}, null, { fetchImpl },
  );
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const body = await r.json();
  assert.equal(body.verdict, 'verified');
  assert.equal(body.productName, 'Тест');
});

test('route: missing code is 400 and upstream failure is 502', async () => {
  const bad = await handleRequest(new Request('https://app.test/api/marking/check'), {}, null, {
    fetchImpl: async () => { throw new Error('should not run'); },
  });
  assert.equal(bad.status, 400);

  const down = await handleRequest(
    new Request('https://app.test/api/marking/check?code=0104600080431112'),
    {}, null, { fetchImpl: async () => new Response('', { status: 500 }) },
  );
  assert.equal(down.status, 502);
});

test('route: POST to the marking endpoint is rejected', async () => {
  const r = await handleRequest(
    new Request('https://app.test/api/marking/check?code=1', { method: 'POST' }), {}, null, {},
  );
  assert.equal(r.status, 405);
});

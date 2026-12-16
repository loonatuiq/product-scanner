// Client for the Worker API. The Worker merges all product databases and caches results.
const TIMEOUT_MS = 12000;

// Returns the merged product, or null when no database has it.
// Throws on network errors, timeouts and when all sources are unavailable.
export async function fetchProduct(gtin, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  let res;
  try {
    res = await fetchImpl('/api/product/' + encodeURIComponent(gtin), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new Error('сервер не ответил за ' + Math.round(timeoutMs / 1000) + ' с');
    }
    throw new Error('нет соединения с сервером');
  }

  if (res.status === 404) return null;

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const details = Array.isArray(data?.providers)
      ? ': ' + data.providers.map((p) => p.name + ' (' + p.status + ')').join(', ')
      : '';
    throw new Error('базы данных недоступны' + details);
  }
  return data;
}

// Checks a marking code (GS1 DataMatrix, machine form) through the Worker.
// Returns { verdict: 'verified' | 'failed' | 'not_found', productName, producerName, ... }.
// Throws when the check itself could not be completed. A "failed" verdict is a result, not an error.
export async function checkMarking(code, codeType = 'datamatrix', { fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  let res;
  try {
    res = await fetchImpl(
      '/api/marking/check?code=' + encodeURIComponent(code) + '&codeType=' + encodeURIComponent(codeType),
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) },
    );
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new Error('проверка заняла больше ' + Math.round(timeoutMs / 1000) + ' с');
    }
    throw new Error('нет соединения с сервером');
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || 'ошибка ' + res.status);
  return data;
}

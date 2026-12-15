// Request routing: /api/* is handled here, everything else is served from static assets.
import { lookupProduct } from './lookup.js';
import { SOURCES } from './sources.js';
import { normalizeGtin, isLookupable } from './gtin.js';

export async function handleRequest(request, env, ctx, deps = {}) {
  const url = new URL(request.url);

  if (url.pathname.startsWith('/api/')) {
    return handleApi(request, url, env, ctx, deps);
  }
  if (env?.ASSETS) {
    return env.ASSETS.fetch(request);
  }
  return json({ error: 'not found' }, 404);
}

async function handleApi(request, url, env, ctx, deps) {
  if (request.method !== 'GET') {
    return json({ error: 'method not allowed' }, 405, 'no-store', { allow: 'GET' });
  }

  if (url.pathname === '/api/health') {
    return json({ ok: true, sources: SOURCES.map((s) => s.id) });
  }

  const match = url.pathname.match(/^\/api\/product\/([^/]+)$/);
  if (!match) return json({ error: 'not found' }, 404);

  let raw;
  try {
    raw = decodeURIComponent(match[1]);
  } catch {
    return json({ error: 'invalid barcode' }, 400);
  }
  const gtin = normalizeGtin(raw);
  if (!isLookupable(gtin)) return json({ error: 'invalid barcode' }, 400);

  const contact = env?.CONTACT || 'contact not configured';
  const result = await lookupProduct(gtin, {
    cache: deps.cache ?? null,
    fetchImpl: deps.fetchImpl,
    timeoutMs: deps.timeoutMs,
    waitUntil: (promise) => ctx?.waitUntil?.(promise),
    userAgent: `ProductScanner/0.2 (${contact})`,
  });

  if (result.found) return json(result, 200, 'no-store');

  const allNotFound = result.providers.every((p) => p.status === 'not_found');
  if (allNotFound) {
    return json({ found: false, gtin, providers: result.providers }, 404, 'public, max-age=60');
  }
  return json({ error: 'sources unavailable', gtin, providers: result.providers }, 502, 'no-store');
}

function json(body, status = 200, cacheControl = 'no-store', extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cacheControl, ...extraHeaders },
  });
}

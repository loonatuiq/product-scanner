// Marking-code (КИ/КИЗ) check against the public endpoint used by the Честный знак mobile app.
//
// The endpoint needs no account or key. It is not documented by the operator, so the
// response is parsed defensively and every failure is reported to the client instead of
// being turned into a fake "valid" result. The base URL can be overridden with the
// MARKING_BASE_URL variable, but only for HTTPS hosts under crpt.ru.

export const DEFAULT_MARKING_BASE_URL = 'https://mobile.api.crpt.ru/mobile';
export const CODE_TYPES = ['datamatrix', 'qr', 'ean13'];
const MAX_CODE_LENGTH = 512;
const TIMEOUT_MS = 6000;

export class MarkingError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'MarkingError';
    this.status = status;
  }
}

// Returns a base URL that is safe to call, or the default one.
export function resolveBaseUrl(candidate) {
  if (!candidate) return DEFAULT_MARKING_BASE_URL;
  try {
    const url = new URL(candidate);
    const allowed = url.protocol === 'https:' && /(^|\.)crpt\.ru$/.test(url.hostname);
    return allowed ? url.toString().replace(/\/$/, '') : DEFAULT_MARKING_BASE_URL;
  } catch {
    return DEFAULT_MARKING_BASE_URL;
  }
}

// Verdict for the UI:
//   verified     the code exists and the system confirms it
//   failed       the code exists but the system rejects it (counterfeit or violation)
//   not_found    the system has no record of this code
export function verdictOf(result) {
  if (!result.found) return 'not_found';
  return result.valid ? 'verified' : 'failed';
}

export async function checkMarkingCode(code, codeType = 'datamatrix', deps = {}) {
  const {
    fetchImpl = fetch,
    baseUrl = DEFAULT_MARKING_BASE_URL,
    timeoutMs = TIMEOUT_MS,
    userAgent = 'ProductScanner',
  } = deps;

  if (typeof code !== 'string' || !code.trim()) {
    throw new MarkingError('code is required', 400);
  }
  if (code.length > MAX_CODE_LENGTH) {
    throw new MarkingError('code is too long', 400);
  }
  if (!CODE_TYPES.includes(codeType)) {
    throw new MarkingError('unsupported codeType', 400);
  }

  const url = `${resolveBaseUrl(baseUrl)}/check?code=${encodeURIComponent(code)}&codeType=${codeType}`;

  let res;
  try {
    res = await fetchImpl(url, {
      headers: { Accept: 'application/json', 'User-Agent': userAgent },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const reason = error?.name === 'TimeoutError' || error?.name === 'AbortError'
      ? 'timeout'
      : 'network error';
    throw new MarkingError('Честный знак недоступен: ' + reason, 502);
  }

  if (!res.ok) {
    throw new MarkingError('Честный знак ответил HTTP ' + res.status, 502);
  }

  const raw = await res.json().catch(() => null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new MarkingError('Честный знак вернул неожиданный ответ', 502);
  }

  return normalizeCheck(raw, code);
}

// Maps the raw response to a stable shape. The nested "<category>Data" object takes priority
// over root-level fields, as the open-source clients do.
export function normalizeCheck(raw, code) {
  const category = typeof raw.category === 'string' ? raw.category : null;
  const nested = category && raw[`${category}Data`] && typeof raw[`${category}Data`] === 'object'
    ? raw[`${category}Data`]
    : {};

  const pick = (key) => {
    const value = nested[key] ?? raw[key];
    if (value === null || value === undefined || value === '') return null;
    return String(value);
  };

  const result = {
    code,
    found: raw.codeFounded === true,
    valid: raw.checkResult === true,
    status: pick('status'),
    productName: pick('productName'),
    producerName: pick('producerName'),
    ownerName: pick('ownerName'),
    ownerInn: pick('ownerInn'),
    category,
  };
  return { ...result, verdict: verdictOf(result) };
}

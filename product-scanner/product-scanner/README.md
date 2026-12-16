# Product Scanner

Scan an EAN/UPC barcode or a GS1 DataMatrix code with the phone camera. The app shows energy and macronutrients per 100 g first, then the product name, Nutri-Score, NOVA, ingredients, additives and allergens, merged from three public databases. A GS1 DataMatrix (marking) code can also be checked against the Честный знак system.

## Layout

```
worker.js                  Worker entry point
src/router.js              /api/* routing; everything else goes to static assets
src/lookup.js              queries all product databases in parallel, then merges
src/sources.js             source list, per-source fetch, timeout, cache, normalisation
src/merge.js               merge rules and per-field source tracking
src/marking.js             marking-code check through the public Честный знак endpoint
src/gtin.js                GTIN normalisation helpers
public/js/app.js           UI: card rendering, marking check, history
public/js/scanner.js       camera and frame loop
public/js/decoder.js       ZXing WASM loader with CDN fallback
public/js/gs1.js           EAN/UPC/GS1 parser; builds the machine form for marking checks
public/js/api.js           client for /api/product and /api/marking/check
public/css/style.css       light and dark themes
public/sw.js               service worker (app shell only)
tests/                     node:test suites
wrangler.jsonc             Worker config: main = worker.js, static assets from public/
```

## API

- `GET /api/product/<barcode>`: merged product. `200` when any source has it, `404` when none do, `502` when every source failed, `400` for an invalid barcode.
- `GET /api/marking/check?code=<code>&codeType=datamatrix`: marking check. Returns `verdict` (`verified`, `failed` or `not_found`), `found`, `valid`, `productName`, `producerName`, `ownerName`, `ownerInn`, `status`. `400` for bad input, `502` when the Честный знак endpoint is unreachable or returns something unexpected. Responses are never cached and the code is never logged.
- `GET /api/health`: status and source ids.

A `200` response from `/api/product` includes `sources` (which database supplied each field) and `providers` (status of each database: `found`, `not_found`, `error`, `cached`).

## Sources

| id  | Database            | Notes                                  |
|-----|---------------------|----------------------------------------|
| off | Open Food Facts     | Primary source, food                   |
| obf | Open Beauty Facts   | Cosmetics and personal care            |
| opf | Open Products Facts | Other goods                            |

All three are public and keyless. The product databases do not include the Честный знак catalogue; GS1 RUS is not connected.

## Marking check: how it works and what it does not cover

The check calls `https://mobile.api.crpt.ru/mobile/check`, the public endpoint that the Честный знак mobile app uses. No account, key or token is needed. The endpoint is **not documented by the operator**, so:

- the response format is parsed defensively and anything unexpected becomes an error, never a "valid" result;
- the endpoint may change or start rejecting requests without notice;
- the result is informational. It is not a legal expertise.

The official **True API** (`markirovka.crpt.ru/api/v3/true-api/...`) is a different thing. It needs a participant of the marking system (a company or an individual entrepreneur with a qualified e-signature, УКЭП), so a private person cannot get a key for it. The app does not use it.

The base URL can be overridden with `MARKING_BASE_URL`, but only for HTTPS hosts under `crpt.ru`.

## Merge rules

1. Text fields: the highest-priority source with a value wins. Lower-priority sources fill only empty fields.
2. Lists (additives, allergens): union of all sources.
3. Nutrition: per key, the source with the most nutrition values is preferred, so one missing value does not hide a complete block.

When kcal is missing but protein, fat and carbohydrates are present, the card shows kcal calculated with the standard factors (4 / 9 / 4 kcal per gram) and labels it as calculated.

## Caching and errors

- Each source's answer is cached in Cloudflare's cache: found for 1 day, not found for 1 hour. Errors and timeouts are never cached.
- Each source has a 6-second timeout. A failing source is reported in `providers` and does not stop the others.

## Configuration

- `CONTACT` (optional, can be a Secret): sent in the User-Agent, as Open Food Facts asks.
- `MARKING_BASE_URL` (optional): override for the marking endpoint; must be HTTPS under `crpt.ru`.

Set them in the Cloudflare dashboard under the Worker's Settings → Variables and Secrets.

## Deploy (Cloudflare Workers Builds)

The application lives in `product-scanner/`. Set the project's root directory to `product-scanner`. Every push to `main` deploys.

Local development:

```bash
npm install
npx wrangler dev --local
```

## Tests

```bash
npm test
```

Covers the barcode parser (including the machine form for marking checks), client API, per-source fetching and caching, merge rules, parallel lookup, routing and the marking check (63 tests).

The UI was checked in headless Chromium: the decoder loads from the fallback CDN, the card shows energy and macros, and the marking verdicts render. The decoder was checked on real barcodes generated with zxing-wasm (EAN-13, EAN-8, UPC-A, DataMatrix).

## Known limits

- Camera scanning was verified on a physical device by the project owner.
- The marking endpoint was not reachable from the development environment, so the check has not been run against the live system. After deploy, verify it with: `curl "https://<your-worker>/api/marking/check?code=010460008043111221ABC123%1D910001%1D92AAAAAAAAAAAAAAAAAAAA&codeType=datamatrix"`. If it returns 502 consistently, remove the marking UI (`public/js/app.js` `markingBlock`/`runMarking`) and `src/marking.js`.
- ZXing loads from a CDN (jsDelivr, then unpkg); the decoder does not work offline.

# Product Scanner

Scan an EAN/UPC barcode or a GS1 DataMatrix code with the phone camera. The app shows the product name, brand, ingredients, nutrition per 100 g, additives and allergens, merged from three public databases.

## Layout

```
worker.js              Worker entry point
src/router.js          /api/* routing; everything else goes to static assets
src/lookup.js          queries all sources in parallel, then merges
src/sources.js         source list, per-source fetch, timeout, cache, normalisation
src/merge.js           merge rules and per-field source tracking
src/gtin.js            GTIN normalisation helpers
public/                static site served by Cloudflare (index.html, js/, css/, sw.js, icons/)
tests/                 node:test suites
wrangler.jsonc         Worker config: main = worker.js, static assets from public/
```

## API

- `GET /api/product/<barcode>`: merged product. `200` when any source has it, `404` when none do, `502` when every source failed, `400` for an invalid barcode.
- `GET /api/health`: status and source ids.

A `200` response includes `sources` (which database supplied each field, such as `sources.name = "off"` or `sources["nutrition.kcal"] = "opf"`) and `providers` (status of each database: `found`, `not_found`, `error`, `cached`).

## Sources

| id  | Database            | Notes                                  |
|-----|---------------------|----------------------------------------|
| off | Open Food Facts     | Primary source, food                   |
| obf | Open Beauty Facts   | Cosmetics and personal care            |
| opf | Open Products Facts | Other goods; endpoint not yet verified |

All three are public and keyless. GS1 RUS and Chestny ZNAK are not connected: their data requires membership or participation.

## Merge rules

1. Text fields: the highest-priority source with a value wins. Lower-priority sources fill only empty fields.
2. Lists (additives, allergens): union of all sources.
3. Nutrition: per key, the source with the most nutrition values is preferred, so one missing value does not hide a complete block.

## Caching and errors

- Each source's answer is cached in Cloudflare's cache: found for 1 day, not found for 1 hour. Errors and timeouts are never cached.
- Each source has an 6-second timeout. A failing source is reported in `providers` and does not stop the others.

## Configuration

- `CONTACT` (optional, can be a Secret): sent in the User-Agent, as Open Food Facts asks. Set it in the Cloudflare dashboard under the Worker's Settings → Variables and Secrets.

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

Covers the barcode parser, client API, per-source fetching and caching, merge rules, parallel lookup and routing (43 tests).

## Known limits

- The camera and ZXing decoder have not been tested on a phone from this repository yet.
- Open Products Facts endpoint: verify `https://world.openproductsfacts.org/api/v2/product/<code>.json` before relying on it.
- ZXing loads from jsDelivr; the decoder does not work offline.

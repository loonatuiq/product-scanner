# Product Scanner

A PWA that scans EAN/UPC barcodes and GS1 DataMatrix codes (including Chestny ZNAK marking) and shows product name, ingredients, nutrition per 100 g, additives, and allergens from Open Food Facts.

## Layout

```
index.html          UI shell
manifest.webmanifest, sw.js   PWA install + offline cache
js/gs1.js           barcode / GS1 DataMatrix parsing + GTIN checksum
js/api.js           Open Food Facts lookup (no API key)
js/scanner.js       camera, BarcodeDetector with ZXing fallback
js/storage.js       scan history (localStorage)
js/app.js           wiring and rendering
tests/              unit tests for gs1.js (node:test)
.github/workflows/  test + deploy to GitHub Pages on push to main
```

## Run locally

Camera access needs a secure context. `localhost` counts.

```
python3 -m http.server 8000
```

Open http://localhost:8000. You can also type a barcode in the input box to test without a camera.

Tests: `npm test`

## Deploy

Push to `main`, then in repo Settings → Pages set the source to "GitHub Actions". Site: `https://<user>.github.io/<repo>/`.

Notes:
- The workflow uses relative paths, so it works under a repo subpath.
- Open Food Facts needs no key. If you later add a paid or keyed API, move it behind a Cloudflare Worker.
- ZXing loads from jsDelivr. Offline, the camera path works only where `BarcodeDetector` exists.

## Open questions and TODO

- Verify the exact Open Food Facts v2 fields against the live API for Russian products.
- Test DataMatrix decoding with a real Chestny ZNAK pack on Android Chrome and iOS Safari.
- Missing nutrition: add manual entry, and/or photograph the label and extract it with a vision model.
- Replace the placeholder icon SVG with a proper icon set (192/512 PNG for better install support).
- Bounded cache for product responses (currently unbounded).
- Russian UI strings (currently English).# product-scanner

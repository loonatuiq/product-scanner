# Product Scanner

A small PWA for scanning product EAN/UPC barcodes and GS1 DataMatrix markings.

## Features

- EAN-8, EAN-13, UPC-A and UPC-E barcode reading.
- GS1 DataMatrix reading, including GTIN (AI 01), serial number (AI 21), and FNC1/group separators.
- ZXing-C++ WebAssembly decoding in the browser.
- Continuous camera autofocus where the device supports it.
- Product lookup through Open Food Facts (no API key).
- Product nutrition, ingredients, allergens and additives.
- Local scan history.
- Service-worker app shell and product-response cache.

## Code layout

- `index.html` — application shell and ZXing WASM loader.
- `css/style.css` — responsive UI and scan viewfinder.
- `js/scanner.js` — camera capture and ZXing-C++ frame decoding.
- `js/gs1.js` — GTIN validation and GS1 DataMatrix parser.
- `js/api.js` — Open Food Facts API.
- `js/app.js` — application wiring and product rendering.
- `js/storage.js` — local scan history.
- `tests/gs1.test.js` — parser tests.

## Barcode engine

The browser loads the pinned `zxing-wasm` reader build from jsDelivr, with an unpkg fallback for the JavaScript loader and WASM binary. The app preloads the WebAssembly module before opening the camera. It uses ZXing-C++ compiled to WebAssembly and supports DataMatrix (including GS1), EAN and UPC formats.

The camera feed is captured into a canvas. Each frame is passed to the WASM decoder. The complete frame is decoded; the visual viewfinder is only a positioning guide.

## GS1 DataMatrix

The parser uses AI 01 to extract the 14-digit GTIN and AI 21 to extract the variable-length serial number. ASCII GS (0x1D) separates variable-length GS1 fields. Security data such as AI 91 and AI 92 is preserved in the raw decoded string but is not included in the product GTIN.

The application does not validate the authenticity of the marking or its cryptographic security fields. It only reads the symbol and uses its GTIN for product lookup.

## Run locally

Camera access requires HTTPS or localhost.

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000`. The app uses external jsDelivr delivery for the WASM reader and WASM binary.

Run parser tests:

```bash
npm test
```

## Deploy

The app is deployed as Cloudflare Worker static assets from this directory. No build step or API key is required.

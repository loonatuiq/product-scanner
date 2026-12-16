// Loads the ZXing-C++ WebAssembly decoder (zxing-wasm) from a CDN.
//
// Why this file exists: the earlier version set `onerror` on a <script> tag to swap its src to
// a fallback CDN. Changing src of a script element that has already been processed does not
// load it again, so the fallback never ran. Here each attempt is a new <script> element, and
// the WASM binary is resolved relative to the script that actually loaded, so both files
// always come from the same CDN and the same pinned version.

export const ZXING_VERSION = '3.1.9';
const SCRIPT_URLS = [
  `https://cdn.jsdelivr.net/npm/zxing-wasm@${ZXING_VERSION}/dist/iife/reader/index.js`,
  `https://unpkg.com/zxing-wasm@${ZXING_VERSION}/dist/iife/reader/index.js`,
];
const LOAD_TIMEOUT_MS = 8000;

let pending = null;

// Resolves with the ZXingWASM global once a decoder is ready. Repeated calls share one load.
export function loadDecoder(urls = SCRIPT_URLS) {
  if (window.ZXingWASM?.readBarcodes) return Promise.resolve(window.ZXingWASM);
  if (!pending) {
    pending = loadFromFirstWorkingCdn(urls).catch((error) => {
      pending = null; // allow a retry after a network failure
      throw error;
    });
  }
  return pending;
}

// Directory of the WASM binary for a given reader script URL.
export function wasmBaseFor(scriptUrl) {
  return scriptUrl.replace(/iife\/reader\/index\.js$/, 'reader/');
}

async function loadFromFirstWorkingCdn(urls) {
  const errors = [];
  for (const url of urls) {
    try {
      await injectScript(url);
      const zx = window.ZXingWASM;
      if (!zx?.readBarcodes) throw new Error('глобальный объект ZXingWASM не появился');

      const base = wasmBaseFor(url);
      zx.prepareZXingModule?.({
        overrides: {
          locateFile: (path, prefix) => (path.endsWith('.wasm') ? base + path : prefix + path),
        },
      });
      return zx;
    } catch (error) {
      errors.push(new URL(url).host + ': ' + error.message);
    }
  }
  throw new Error('декодер не загрузился ни с одного CDN (' + errors.join('; ') + ')');
}

function injectScript(url) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timer = window.setTimeout(() => {
      script.remove();
      reject(new Error('таймаут ' + LOAD_TIMEOUT_MS / 1000 + ' с'));
    }, LOAD_TIMEOUT_MS);

    script.src = url;
    script.async = true;
    script.onload = () => {
      window.clearTimeout(timer);
      resolve();
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      script.remove();
      reject(new Error('сеть не отдала файл'));
    };
    document.head.append(script);
  });
}

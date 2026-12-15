// Scan history in localStorage. Product data itself is cached by the service worker.
const KEY = 'scanner.history';
const MAX = 100;

export function getHistory() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

export function addToHistory(product) {
  const list = getHistory().filter((h) => h.gtin !== product.gtin);
  list.unshift({ gtin: product.gtin, name: product.name, scannedAt: Date.now() });
  localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
}

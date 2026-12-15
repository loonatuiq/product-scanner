import { parseCode } from './gs1.js';
import { fetchProduct } from './api.js';
import { Scanner } from './scanner.js';
import { getHistory, addToHistory } from './storage.js';

const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const resultEl = $('result');
const historyEl = $('history');
const startButton = $('start-btn');

let lastRaw = null;
let lastAt = 0;

const scanner = new Scanner($('preview'), handleRaw);

startButton.addEventListener('click', async () => {
  if (scanner.isRunning) {
    scanner.stop();
    startButton.textContent = 'Start camera';
    setStatus('Camera stopped.');
    return;
  }

  startButton.disabled = true;
  startButton.textContent = 'Starting camera…';

  try {
    await scanner.start();
    startButton.textContent = 'Stop camera';
    setStatus('Camera is active. Point it at a barcode or DataMatrix code.');
  } catch (err) {
    startButton.textContent = 'Start camera';
    setStatus('Camera unavailable: ' + err.message);
  } finally {
    startButton.disabled = false;
  }
});

window.addEventListener('pagehide', () => scanner.stop());

$('manual-form').addEventListener('submit', (e) => {
  e.preventDefault();
  handleRaw($('manual-input').value);
});

async function handleRaw(raw) {
  // Ignore the same code for a few seconds; the camera sees it many times per second.
  const now = Date.now();
  if (raw === lastRaw && now - lastAt < 3000) return;
  lastRaw = raw;
  lastAt = now;

  const parsed = parseCode(raw);
  if (!parsed.gtin) return setStatus('Not a product code: ' + raw);
  if (!parsed.valid) return setStatus('Checksum failed, try again: ' + parsed.gtin);

  setStatus('Looking up ' + parsed.gtin + '…');
  try {
    const product = await fetchProduct(parsed.gtin);
    if (!product) return showNotFound(parsed);
    showProduct(product, parsed);
    addToHistory(product);
    renderHistory();
    setStatus('');
  } catch (err) {
    setStatus('Lookup failed: ' + err.message);
  }
}

function showProduct(p, parsed) {
  const n = p.nutrition;
  const row = (label, v, unit) =>
    v == null ? '' : `<tr><td>${label}</td><td>${round(v)} ${unit}</td></tr>`;
  const missingNutrition = Object.values(n).every((v) => v == null);

  resultEl.hidden = false;
  resultEl.innerHTML = `
    ${p.image ? `<img src="${esc(p.image)}" alt="">` : ''}
    <h2>${esc(p.name)}</h2>
    <p class="muted">${esc(p.brands)} ${esc(p.quantity)}</p>
    <p>Nutri-Score: <b>${esc((p.nutriscore || 'n/a').toUpperCase())}</b> · NOVA: <b>${p.nova ?? 'n/a'}</b></p>

    <h3>Per 100 g</h3>
    ${missingNutrition ? '<p class="muted">No nutrition data in the database.</p>' : `
    <table>
      ${row('Energy', n.kcal, 'kcal')}
      ${row('Protein', n.protein, 'g')}
      ${row('Fat', n.fat, 'g')}
      ${row('Carbs', n.carbs, 'g')}
      ${row('Sugars', n.sugars, 'g')}
      ${row('Salt', n.salt, 'g')}
    </table>`}

    <h3>Ingredients</h3>
    <p>${p.ingredients ? esc(p.ingredients) : '<span class="muted">No ingredient list in the database.</span>'}</p>

    ${p.additives.length ? `<h3>Additives</h3><p>${p.additives.map(tagLabel).map(esc).join(', ')}</p>` : ''}
    ${p.allergens.length ? `<h3>Allergens</h3><p>${p.allergens.map(tagLabel).map(esc).join(', ')}</p>` : ''}
    ${parsed.serial ? `<p class="muted">Serial: ${esc(parsed.serial)}</p>` : ''}
    <p class="muted">GTIN ${esc(p.gtin)} · Data: Open Food Facts (ODbL)</p>
  `;
}

function showNotFound(parsed) {
  resultEl.hidden = false;
  resultEl.innerHTML = `
    <h2>Not in database</h2>
    <p>GTIN <b>${esc(parsed.gtin)}</b> was not found.</p>
    <p><a href="https://world.openfoodfacts.org/product/${esc(parsed.gtin)}" target="_blank" rel="noopener">Add it on Open Food Facts</a></p>
  `;
  setStatus('');
}

function renderHistory() {
  historyEl.innerHTML = '';
  for (const h of getHistory()) {
    const li = document.createElement('li');
    li.innerHTML = `<span>${esc(h.name)}</span><span class="muted">${h.gtin}</span>`;
    li.addEventListener('click', () => handleRaw(h.gtin));
    historyEl.appendChild(li);
  }
}

function setStatus(msg) {
  statusEl.textContent = msg;
}

// Open Food Facts tags look like "en:e330"
function tagLabel(tag) {
  return tag.replace(/^[a-z]{2}:/, '').toUpperCase();
}

function round(v) {
  return Math.round(Number(v) * 10) / 10;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

renderHistory();

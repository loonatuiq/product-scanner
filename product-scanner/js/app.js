import { parseCode } from './gs1.js';
import { fetchProduct } from './api.js';
import { Scanner } from './scanner.js';
import { getHistory, addToHistory } from './storage.js';

const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const resultEl = $('result');
const historyEl = $('history');
const startButton = $('start-btn');
const cameraStage = $('camera-stage');

let lastRaw = null;
let lastAt = 0;
let lookupInProgress = false;

const scanner = new Scanner($('preview'), handleRaw);

startButton.addEventListener('click', async () => {
  if (scanner.isRunning) {
    scanner.stop();
    cameraStage.classList.remove('is-active');
    startButton.textContent = 'Включить камеру';
    setStatus('Сканирование остановлено.');
    return;
  }

  startButton.disabled = true;
  startButton.textContent = 'Запуск камеры…';
  setStatus('Запрашиваю доступ к камере…');

  try {
    await scanner.start();
    cameraStage.classList.add('is-active');
    startButton.textContent = 'Выключить камеру';
    setStatus(scanner.mode === 'ZXing'
      ? 'Сканирование активно (ZXing). Наведи камеру на штрихкод или DataMatrix.'
      : 'Сканирование активно (BarcodeDetector). Наведи камеру на поддерживаемый код.');
  } catch (err) {
    cameraStage.classList.remove('is-active');
    startButton.textContent = 'Включить камеру';
    setStatus('Не удалось запустить сканирование: ' + err.message);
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
  const now = Date.now();
  if (raw === lastRaw && now - lastAt < 3000) return;
  if (lookupInProgress) return;

  lastRaw = raw;
  lastAt = now;

  const parsed = parseCode(raw);
  if (!parsed.gtin) return setStatus('Код не распознан как штрихкод продукта: ' + raw);
  if (!parsed.valid) return setStatus('Неверная контрольная сумма: ' + parsed.gtin);

  lookupInProgress = true;
  setStatus('Ищу продукт ' + parsed.gtin + '…');

  try {
    const product = await fetchProduct(parsed.gtin);
    if (!product) {
      showNotFound(parsed);
      return;
    }
    showProduct(product, parsed);
    addToHistory(product);
    renderHistory();
    setStatus('Продукт найден.');
  } catch (err) {
    setStatus('Ошибка поиска: ' + err.message);
  } finally {
    lookupInProgress = false;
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

    <h3>На 100 г</h3>
    ${missingNutrition ? '<p class="muted">В базе нет данных о пищевой ценности.</p>' : `
    <table>
      ${row('Энергия', n.kcal, 'ккал')}
      ${row('Белки', n.protein, 'г')}
      ${row('Жиры', n.fat, 'г')}
      ${row('Углеводы', n.carbs, 'г')}
      ${row('Сахара', n.sugars, 'г')}
      ${row('Соль', n.salt, 'г')}
    </table>`}

    <h3>Состав</h3>
    <p>${p.ingredients ? esc(p.ingredients) : '<span class="muted">В базе нет списка ингредиентов.</span>'}</p>

    ${p.additives.length ? `<h3>Добавки</h3><p>${p.additives.map(tagLabel).map(esc).join(', ')}</p>` : ''}
    ${p.allergens.length ? `<h3>Аллергены</h3><p>${p.allergens.map(tagLabel).map(esc).join(', ')}</p>` : ''}
    ${parsed.serial ? `<p class="muted">Серийный номер: ${esc(parsed.serial)}</p>` : ''}
    <p class="muted">GTIN ${esc(p.gtin)} · Источник данных: Open Food Facts (ODbL)</p>
  `;
}

function showNotFound(parsed) {
  resultEl.hidden = false;
  resultEl.innerHTML = `
    <h2>Продукт не найден</h2>
    <p>GTIN <b>${esc(parsed.gtin)}</b> отсутствует в базе.</p>
    <p><a href="https://world.openfoodfacts.org/product/${esc(parsed.gtin)}" target="_blank" rel="noopener">Добавить продукт в Open Food Facts</a></p>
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

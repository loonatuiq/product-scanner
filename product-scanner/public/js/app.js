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
let noReadTimer = null;

const scanner = new Scanner($('preview'), handleRaw, setStatus);

startButton.addEventListener('click', async () => {
  if (scanner.isRunning) {
    scanner.stop();
    cameraStage.classList.remove('is-active');
    window.clearTimeout(noReadTimer);
    startButton.textContent = 'Включить камеру';
    setStatus('Сканирование остановлено.');
    return;
  }

  startButton.disabled = true;
  startButton.textContent = 'Запуск камеры…';
  setStatus('Проверяю декодер и загружаю WebAssembly…');

  try {
    await scanner.start();
    cameraStage.classList.add('is-active');
    startButton.textContent = 'Выключить камеру';
    setStatus(
      'Камера и декодер готовы (' + scanner.mode +
      '). Наведи резкость и помести код целиком в рамку.'
    );
    window.clearTimeout(noReadTimer);
    noReadTimer = window.setTimeout(() => {
      if (scanner.isRunning && !lastRaw) {
        setStatus('Код пока не считан. Протри объектив, держи упаковку примерно в 20–30 см от камеры и дождись фокусировки. Проверь, чтобы код целиком помещался в рамку.');
      }
    }, 15000);
  } catch (err) {
    cameraStage.classList.remove('is-active');
    window.clearTimeout(noReadTimer);
    startButton.textContent = 'Включить камеру';
    setStatus('Не удалось запустить сканирование: ' + err.message);
  } finally {
    startButton.disabled = false;
  }
});

window.addEventListener('pagehide', () => scanner.stop());

$('manual-form').addEventListener('submit', (event) => {
  event.preventDefault();
  handleRaw($('manual-input').value, { format: '' });
});

async function handleRaw(raw, decoded = {}) {
  const now = Date.now();
  if (lookupInProgress) return;
  if (raw === lastRaw && now - lastAt < 3000) return;

  lastRaw = raw;
  lastAt = now;
  window.clearTimeout(noReadTimer);

  const format = decoded.format || '';
  const parsed = parseCode(raw, format);

  if (!parsed.gtin) {
    const label = format ? ' (' + format + ')' : '';
    const preview = String(raw ?? '')
      .replace(/\u001d/g, '<GS>')
      .replace(/\u00e8/g, '<FNC1>')
      .slice(0, 120);
    return setStatus(
      'Код распознан' + label +
      ', но в нём не найден GTIN. Данные: ' + preview
    );
  }

  if (!parsed.valid) {
    return setStatus('Код распознан, но контрольная сумма GTIN неверна: ' + parsed.gtin + '. Данные: ' + String(raw).slice(0, 120));
  }

  lookupInProgress = true;
  setStatus('Код считан. Ищу продукт ' + parsed.gtin + '…');

  try {
    const product = await fetchProduct(parsed.gtin);
    if (!product) {
      showNotFound(parsed, decoded);
      return;
    }

    showProduct(product, parsed, decoded);
    addToHistory(product);
    renderHistory();
    setStatus('Продукт найден. Формат кода: ' + (format || 'ручной ввод') + '.');
  } catch (error) {
    setStatus('Ошибка поиска: ' + error.message);
  } finally {
    lookupInProgress = false;
  }
}

function showProduct(product, parsed, decoded) {
  const n = product.nutrition;
  const row = (label, value, unit) =>
    value == null ? '' : `<tr><td>${label}</td><td>${round(value)} ${unit}</td></tr>`;
  const missingNutrition = Object.values(n).every((value) => value == null);
  const format = decoded.format || parsed.format || 'Ручной ввод';
  const gs1Type = decoded.contentType === 'GS1' ? ' · GS1' : '';

  resultEl.hidden = false;
  resultEl.innerHTML = `
    ${product.image ? `<img src="${esc(product.image)}" alt="">` : ''}
    <h2>${esc(product.name)}</h2>
    <p class="muted">${esc(product.brands)} ${esc(product.quantity)}</p>
    <p>Nutri-Score: <b>${esc((product.nutriscore || 'n/a').toUpperCase())}</b> · NOVA: <b>${product.nova ?? 'n/a'}</b></p>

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
    <p>${product.ingredients ? esc(product.ingredients) : '<span class="muted">В базе нет списка ингредиентов.</span>'}</p>

    ${product.additives.length ? `<h3>Добавки</h3><p>${product.additives.map(tagLabel).map(esc).join(', ')}</p>` : ''}
    ${product.allergens.length ? `<h3>Аллергены</h3><p>${product.allergens.map(tagLabel).map(esc).join(', ')}</p>` : ''}
    ${parsed.serial ? `<p class="muted">Серийный номер маркировки: ${esc(parsed.serial)}</p>` : ''}
    <p class="muted">GTIN ${esc(product.gtin)} · Код: ${esc(format + gs1Type)}</p>
    <p class="muted">${esc(sourcesLine(product))}</p>
  `;
}

function showNotFound(parsed, decoded) {
  const format = decoded.format || parsed.format || 'код';
  resultEl.hidden = false;
  resultEl.innerHTML = `
    <h2>Продукт не найден</h2>
    <p>GTIN <b>${esc(parsed.gtin)}</b> отсутствует в базах Open Food Facts, Open Beauty Facts и Open Products Facts.</p>
    <p>Код распознан успешно (${esc(format)}). Это отдельная проблема базы данных, а не камеры.</p>
    <p><a href="https://world.openfoodfacts.org/product/${esc(parsed.gtin)}" target="_blank" rel="noopener">Добавить продукт в Open Food Facts</a></p>
  `;
  setStatus('Штрихкод считан, но продукт не найден в базе.');
}

function renderHistory() {
  historyEl.innerHTML = '';
  for (const item of getHistory()) {
    const li = document.createElement('li');
    li.innerHTML = `<span>${esc(item.name)}</span><span class="muted">${item.gtin}</span>`;
    li.addEventListener('click', () => handleRaw(item.gtin));
    historyEl.appendChild(li);
  }
}

function sourcesLine(product) {
  const providers = product.providers || [];
  const used = providers.filter((p) => p.status === 'found').map((p) => p.name);
  const failed = providers.filter((p) => p.status === 'error').map((p) => p.name);
  let line = 'Источники: ' + (used.join(', ') || '—');
  if (failed.length) line += '. Недоступны: ' + failed.join(', ');
  return line + ' (ODbL)';
}

function setStatus(message) {
  statusEl.textContent = message;
}

function tagLabel(tag) {
  return tag.replace(/^[a-z]{2}:/, '').toUpperCase();
}

function round(value) {
  return Math.round(Number(value) * 10) / 10;
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

renderHistory();

import { parseCode } from './gs1.js';
import { fetchProduct, checkMarking } from './api.js';
import { Scanner } from './scanner.js';
import { getHistory, addToHistory } from './storage.js';

const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const resultEl = $('result');
const historyEl = $('history');
const historySection = $('history-section');
const startButton = $('start-btn');
const cameraStage = $('camera-stage');

const NO_READ_HINT_MS = 15000;
const DUPLICATE_WINDOW_MS = 3000;

const FORMAT_NAMES = {
  EAN13: 'EAN-13', EAN8: 'EAN-8', UPCA: 'UPC-A', UPCE: 'UPC-E', DATAMATRIX: 'GS1 DataMatrix',
};

let lastRaw = null;
let lastAt = 0;
let lookupInProgress = false;
let noReadTimer = null;
// The card on screen: { product, parsed } (product is null when no database has the code).
let current = null;

const scanner = new Scanner($('preview'), handleRaw, setStatus);

startButton.addEventListener('click', toggleCamera);
window.addEventListener('pagehide', () => scanner.stop());

$('manual-form').addEventListener('submit', (event) => {
  event.preventDefault();
  handleRaw($('manual-input').value, {});
});

resultEl.addEventListener('click', (event) => {
  if (event.target.closest('[data-action="mark"]') && current?.parsed?.machine) {
    runMarking(current);
  }
});

renderHistory();

async function toggleCamera() {
  if (scanner.isRunning) {
    stopCamera();
    return;
  }

  startButton.disabled = true;
  startButton.textContent = 'Запуск…';
  setStatus('Загружаю декодер…');

  try {
    await scanner.start();
    cameraStage.classList.add('is-active');
    startButton.textContent = 'Выключить камеру';
    setStatus('Совмести код с углами рамки. Держи его в 15–25 см от камеры.');
    window.clearTimeout(noReadTimer);
    noReadTimer = window.setTimeout(() => {
      if (scanner.isRunning && !lastRaw) {
        setStatus('Код пока не считан. Протри объектив, дождись фокусировки и проверь, что код целиком в кадре.');
      }
    }, NO_READ_HINT_MS);
  } catch (error) {
    cameraStage.classList.remove('is-active');
    startButton.textContent = 'Включить камеру';
    setStatus('Не удалось включить камеру: ' + error.message);
  } finally {
    startButton.disabled = false;
  }
}

function stopCamera() {
  scanner.stop();
  cameraStage.classList.remove('is-active');
  window.clearTimeout(noReadTimer);
  startButton.textContent = 'Включить камеру';
  setStatus('Сканирование остановлено.');
}

async function handleRaw(raw, decoded = {}) {
  const now = Date.now();
  if (lookupInProgress) return;
  if (raw === lastRaw && now - lastAt < DUPLICATE_WINDOW_MS) return;

  lastRaw = raw;
  lastAt = now;
  window.clearTimeout(noReadTimer);

  const parsed = parseCode(raw, decoded.format || '');

  if (!parsed.gtin) {
    const label = decoded.format ? ' (' + decoded.format + ')' : '';
    return setStatus('Код считан' + label + ', но GTIN в нём не найден.');
  }
  if (!parsed.valid) {
    return setStatus('Контрольная сумма GTIN неверна (' + parsed.gtin + '). Попробуй ещё раз.');
  }
  // The same code is still in view: keep the card the user is reading.
  if (current && current.parsed.raw === parsed.raw) return;

  lookupInProgress = true;
  setStatus('Ищу продукт ' + parsed.gtin + '…');

  try {
    const product = await fetchProduct(parsed.gtin);
    current = { product, parsed };
    if (product) {
      addToHistory(product);
      renderHistory();
    }
    renderCard();
    setStatus(product ? '' : 'Продукта нет в базах, но код считан.');
    resultEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    setStatus('Ошибка поиска: ' + error.message);
  } finally {
    lookupInProgress = false;
  }
}

function renderCard() {
  if (!current) return;
  resultEl.hidden = false;
  resultEl.innerHTML = current.product ? productCard(current) : notFoundCard(current);
}

// ---------- product card: energy and macros first ----------

function productCard({ product, parsed }) {
  const n = product.nutrition;
  const details = [];
  if (product.ingredients) details.push(`<p>${esc(product.ingredients)}</p>`);
  else details.push('<p class="muted">В базе нет списка ингредиентов.</p>');
  if (product.additives.length) details.push(`<p><b>Добавки:</b> ${esc(product.additives.map(tagLabel).join(', '))}</p>`);
  if (product.allergens.length) details.push(`<p><b>Аллергены:</b> ${esc(product.allergens.map(tagLabel).join(', '))}</p>`);

  return `
    <article>
      <header class="p-head">
        ${product.image ? `<img class="p-thumb" src="${esc(product.image)}" alt="" loading="lazy">` : ''}
        <div class="p-title">
          <h2>${esc(product.name || 'Без названия')}</h2>
          <p class="muted">${esc([product.brands, product.quantity].filter(Boolean).join(' · '))}</p>
        </div>
        <div class="badges">${nutriBadge(product.nutriscore)}${product.nova ? `<span class="nova">NOVA ${esc(product.nova)}</span>` : ''}</div>
      </header>

      <section class="hero" aria-label="Пищевая ценность на 100 г">
        ${energyBlock(energyOf(n))}
        ${macrosBlock(n)}
        ${splitBlock(macroShares(n))}
        ${extraLine(n)}
      </section>

      ${markingBlock(parsed)}

      <details class="more">
        <summary>Состав и добавки</summary>
        ${details.join('')}
      </details>

      <p class="source">${esc(sourcesLine(product))}</p>
      <p class="card-footer">GTIN ${esc(product.gtin)} · ${esc(formatLabel(parsed))}</p>
    </article>`;
}

function notFoundCard({ parsed }) {
  return `
    <article>
      <h2 class="nf-title">Продукта нет в базах</h2>
      <p class="muted">GTIN ${esc(parsed.gtin)} не найден в Open Food Facts, Open Beauty Facts и Open Products Facts. Код считан, значит проблема в базе, а не в камере.</p>
      <p class="extra"><a href="https://world.openfoodfacts.org/product/${esc(parsed.gtin)}" target="_blank" rel="noopener">Добавить продукт в Open Food Facts</a></p>
      ${markingBlock(parsed)}
      <p class="card-footer">Код: ${esc(formatLabel(parsed))}</p>
    </article>`;
}

function energyOf(n) {
  if (n.kcal != null) return { value: Math.round(n.kcal), estimated: false };
  if (n.protein != null && n.fat != null && n.carbs != null) {
    // Atwater factors: 4 kcal per gram of protein and carbohydrate, 9 kcal per gram of fat.
    return { value: Math.round(4 * n.protein + 9 * n.fat + 4 * n.carbs), estimated: true };
  }
  return null;
}

function energyBlock(energy) {
  if (!energy) return '<p class="empty">В базе нет данных о пищевой ценности.</p>';
  const note = energy.estimated ? '<br>расчёт по БЖУ' : '';
  return `
    <div class="kcal-row">
      <span class="kcal-num">${energy.value}</span>
      <span class="kcal-unit">ккал</span>
      <span class="kcal-note">на 100 г${note}</span>
    </div>`;
}

function macrosBlock(n) {
  if (n.protein == null && n.fat == null && n.carbs == null) return '';
  const tile = (cls, label, value) => `
    <div class="macro">
      <div class="macro-label"><i class="dot dot-${cls}"></i>${label}</div>
      <div class="macro-value">${value == null ? '—' : fmt(value) + '<small>г</small>'}</div>
    </div>`;
  return `<div class="macros">${tile('p', 'Белки', n.protein)}${tile('f', 'Жиры', n.fat)}${tile('c', 'Углеводы', n.carbs)}</div>`;
}

// Share of calories from each macro, computed from the grams (4 / 9 / 4 kcal).
function macroShares(n) {
  if ([n.protein, n.fat, n.carbs].some((v) => v == null)) return null;
  const kp = 4 * n.protein;
  const kf = 9 * n.fat;
  const kc = 4 * n.carbs;
  const total = kp + kf + kc;
  if (total <= 0) return null;
  return { p: (kp / total) * 100, f: (kf / total) * 100, c: (kc / total) * 100 };
}

function splitBlock(s) {
  if (!s) return '';
  const pct = (v) => Math.round(v);
  return `
    <div class="split" role="img" aria-label="Доля калорий: белки ${pct(s.p)}%, жиры ${pct(s.f)}%, углеводы ${pct(s.c)}%">
      <i class="p" style="width:${s.p}%"></i><i class="f" style="width:${s.f}%"></i><i class="c" style="width:${s.c}%"></i>
    </div>
    <p class="split-legend">
      <span><i class="dot dot-p"></i>белки ${pct(s.p)}%</span>
      <span><i class="dot dot-f"></i>жиры ${pct(s.f)}%</span>
      <span><i class="dot dot-c"></i>углеводы ${pct(s.c)}%</span>
    </p>`;
}

function extraLine(n) {
  const parts = [];
  if (n.sugars != null) parts.push(`сахара <b>${fmt(n.sugars)} г</b>`);
  if (n.salt != null) parts.push(`соль <b>${fmt(n.salt)} г</b>`);
  return parts.length ? `<p class="extra">${parts.join(' · ')}</p>` : '';
}

function nutriBadge(grade) {
  const g = String(grade || '').toLowerCase();
  if (!/^[a-e]$/.test(g)) return '';
  return `<span class="nutri nutri-${g}" title="Nutri-Score">${g.toUpperCase()}</span>`;
}

// ---------- marking check (GS1 DataMatrix only) ----------

// Renders the marking block. `state` is null (idle), { loading }, { result } or { error }.
function markingBlock(parsed, state = null) {
  if (!parsed || !parsed.machine) return '';

  const button = state?.loading
    ? ''
    : `<button class="btn-outline" type="button" data-action="mark">${state?.result ? 'Проверить снова' : 'Проверить'}</button>`;

  let body = '';
  if (state?.loading) {
    body = '<div class="verdict verdict-error">Проверяю в системе «Честный знак»…</div>';
  } else if (state?.error) {
    body = `<div class="verdict verdict-error"><strong>Не удалось проверить</strong>${esc(state.error)}</div>`;
  } else if (state?.result) {
    body = verdictHtml(state.result);
  }

  return `
    <section class="marking" data-marking>
      <div class="m-row">
        <div>
          <div class="m-title">Код маркировки</div>
          <p class="muted">Серийный номер: ${esc(parsed.serial || '—')}</p>
        </div>
        ${button}
      </div>
      ${body}
    </section>`;
}

function verdictHtml(result) {
  const details = [
    result.productName,
    result.producerName && 'производитель: ' + result.producerName,
    result.ownerName && 'владелец: ' + result.ownerName,
  ].filter(Boolean).join(' · ');
  const detailHtml = details ? `<p class="verdict-detail">${esc(details)}</p>` : '';
  const note = '<p class="verdict-detail">Справка из публичного сервиса приложения «Честный знак», не юридическая экспертиза.</p>';

  if (result.verdict === 'verified') {
    return `<div class="verdict verdict-verified"><strong>Проверка пройдена</strong>Код есть в системе, и система его подтверждает.${detailHtml}${note}</div>`;
  }
  if (result.verdict === 'failed') {
    return `<div class="verdict verdict-failed"><strong>Проверка не пройдена</strong>Код есть в системе, но система сообщает о нарушениях по нему.${detailHtml}${note}</div>`;
  }
  return `<div class="verdict verdict-notfound"><strong>Код не найден</strong>В системе нет записи об этом коде. Это может быть подделка или товар вне системы маркировки.${note}</div>`;
}

function paintMarking(ctx, state) {
  if (current !== ctx) return; // the user has already scanned something else
  const block = resultEl.querySelector('[data-marking]');
  if (block) block.outerHTML = markingBlock(ctx.parsed, state);
}

async function runMarking(ctx) {
  paintMarking(ctx, { loading: true });
  try {
    const result = await checkMarking(ctx.parsed.machine);
    paintMarking(ctx, { result });
  } catch (error) {
    paintMarking(ctx, { error: error.message });
  }
}

// ---------- history and helpers ----------

function renderHistory() {
  const items = getHistory();
  historySection.hidden = items.length === 0;
  historyEl.innerHTML = '';
  for (const item of items) {
    const li = document.createElement('li');
    li.innerHTML = `<span>${esc(item.name || 'Без названия')}</span><span class="muted">${esc(item.gtin)}</span>`;
    li.addEventListener('click', () => handleRaw(item.gtin, {}));
    historyEl.appendChild(li);
  }
}

function formatLabel(parsed) {
  if (parsed.machine) return 'GS1 DataMatrix';
  return FORMAT_NAMES[parsed.format] || parsed.format || 'ручной ввод';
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

// Russian decimal comma, at most one decimal place.
function fmt(value) {
  return Number(value).toLocaleString('ru-RU', { maximumFractionDigits: 1 });
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

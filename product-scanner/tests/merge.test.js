import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeResults } from '../src/merge.js';

const NUTR = { kcal: null, protein: null, fat: null, carbs: null, sugars: null, salt: null };
const prod = (over = {}) => ({
  name: null, brands: null, quantity: null, ingredients: null, nutriscore: null, nova: null,
  image: null, additives: [], allergens: [], ...over, nutrition: { ...NUTR, ...(over.nutrition || {}) },
});
const src = (id, priority, product, status = 'found') => ({ id, name: id, priority, status, product, cached: false });

test('no source has the product: found false with provider statuses', () => {
  const r = mergeResults('4600080431112', [src('off', 1, null, 'not_found'), src('obf', 2, null, 'error')]);
  assert.equal(r.found, false);
  assert.equal(r.providers.length, 2);
  assert.equal(r.providers[1].status, 'error');
});

test('conflict: the higher-priority source wins and the winner is recorded', () => {
  const r = mergeResults('4600080431112', [
    src('obf', 2, prod({ name: 'Крем' })),
    src('off', 1, prod({ name: 'Молоко' })),
  ]);
  assert.equal(r.name, 'Молоко');
  assert.equal(r.sources.name, 'off');
});

test('lower priority fills gaps but never erases a value', () => {
  const r = mergeResults('4600080431112', [
    src('off', 1, prod({ name: 'Молоко', brands: '' })),
    src('obf', 2, prod({ name: 'Other', brands: 'Brand', ingredients: 'water' })),
  ]);
  assert.equal(r.name, 'Молоко');
  assert.equal(r.brands, 'Brand');
  assert.equal(r.sources.brands, 'obf');
  assert.equal(r.ingredients, 'water');
});

test('nutrition: the fuller block is preferred per key, and gaps are filled from the other source', () => {
  const r = mergeResults('4600080431112', [
    src('off', 1, prod({ nutrition: { kcal: 64, protein: 3.2 } })),
    src('opf', 3, prod({ nutrition: { kcal: 60, fat: 3.5, salt: 0.1 } })),
  ]);
  assert.equal(r.nutrition.kcal, 60);        // opf has more values, so its kcal is used
  assert.equal(r.sources['nutrition.kcal'], 'opf');
  assert.equal(r.nutrition.protein, 3.2);    // opf has no protein, so off fills the gap
  assert.equal(r.sources['nutrition.protein'], 'off');
  assert.equal(r.nutrition.fat, 3.5);
});

test('nutrition: a single value in the fuller block does not hide the other source', () => {
  const r = mergeResults('4600080431112', [
    src('off', 1, prod({ nutrition: { kcal: 64, protein: 3.2, fat: 1, carbs: 10 } })),
    src('opf', 3, prod({ nutrition: { salt: 0.1 } })),
  ]);
  assert.equal(r.nutrition.kcal, 64);
  assert.equal(r.nutrition.salt, 0.1);
  assert.equal(r.sources['nutrition.salt'], 'opf');
  assert.equal(r.sources['nutrition.kcal'], 'off');
});

test('lists are merged without duplicates and record contributing sources', () => {
  const r = mergeResults('4600080431112', [
    src('off', 1, prod({ additives: ['en:e330', 'en:e300'] })),
    src('obf', 2, prod({ additives: ['en:e330', 'en:e500'] })),
  ]);
  assert.deepEqual(r.additives, ['en:e330', 'en:e300', 'en:e500']);
  assert.deepEqual(r.sources.additives, ['off', 'obf']);
});

test('error providers do not block a found product and stay visible', () => {
  const r = mergeResults('4600080431112', [
    src('off', 1, null, 'error'),
    src('obf', 2, prod({ name: 'Крем' })),
  ]);
  assert.equal(r.found, true);
  assert.equal(r.name, 'Крем');
  assert.equal(r.providers.find((p) => p.id === 'off').status, 'error');
});

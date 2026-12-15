import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCode, isValidGtin } from '../js/gs1.js';

test('plain EAN-13 barcode', () => {
  const r = parseCode('4600080431112');
  assert.equal(r.gtin, '4600080431112');
  assert.equal(r.valid, true);
  assert.equal(r.serial, null);
});

test('DataMatrix GS1 string with GTIN-14 and serial', () => {
  const r = parseCode('0104600080431112\u001d21ABC123');
  assert.equal(r.gtin, '4600080431112');
  assert.equal(r.serial, 'ABC123');
  assert.equal(r.valid, true);
});

test('DataMatrix with GS stripped by decoder', () => {
  const r = parseCode('010460008043111221ABC123');
  assert.equal(r.gtin, '4600080431112');
  assert.equal(r.serial, 'ABC123');
});

test('bad checksum is flagged', () => {
  assert.equal(parseCode('4600080431113').valid, false);
  assert.equal(isValidGtin('4600080431113'), false);
});

test('empty input', () => {
  assert.equal(parseCode('').gtin, null);
});

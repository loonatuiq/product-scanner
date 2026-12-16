import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCode, isValidGtin, normalizeGtin, toMachineForm } from '../public/js/gs1.js';

test('plain EAN-13 barcode', () => {
  const result = parseCode('4600080431112', 'EAN13');
  assert.equal(result.gtin, '4600080431112');
  assert.equal(result.valid, true);
  assert.equal(result.serial, null);
});

test('plain EAN-8 barcode', () => {
  const result = parseCode('96385074', 'EAN8');
  assert.equal(result.gtin, '96385074');
  assert.equal(result.valid, true);
});

test('UPC-A is normalized to its GTIN-13 equivalent', () => {
  const result = parseCode('042100005264', 'UPCA');
  assert.equal(result.gtin, '0042100005264');
  assert.equal(result.valid, true);
});

test('UPC-E is expanded before checksum validation', () => {
  const result = parseCode('04252614', 'UPCE');
  assert.equal(result.gtin, '0042100005264');
  assert.equal(result.valid, true);
});

test('GS1 DataMatrix with GTIN-14, serial and security fields', () => {
  const raw = '010460008043111221ABC1234567890\u001d910001\u001d92' + 'A'.repeat(44);
  const result = parseCode(raw, 'DataMatrix');
  assert.equal(result.gtin, '4600080431112');
  assert.equal(result.serial, 'ABC1234567890');
  assert.equal(result.valid, true);
});

test('GS1 DataMatrix with AIM symbology identifier', () => {
  const result = parseCode(']d2010460008043111221ABC1234567890\u001d910001\u001d92' + 'A'.repeat(44), 'DataMatrix');
  assert.equal(result.gtin, '4600080431112');
  assert.equal(result.serial, 'ABC1234567890');
  assert.equal(result.valid, true);
});

test('GS1 DataMatrix with FNC1 returned as ASCII 232', () => {
  const result = parseCode('\u00e8010460008043111221ABC1234567890\u001d910001\u001d92' + 'A'.repeat(44), 'DataMatrix');
  assert.equal(result.gtin, '4600080431112');
  assert.equal(result.serial, 'ABC1234567890');
  assert.equal(result.valid, true);
});

test('HRI form with parenthesized application identifiers', () => {
  const result = parseCode('(01)04600080431112(21)ABC1234567890(91)0001(92)' + 'A'.repeat(44), 'DataMatrix');
  assert.equal(result.gtin, '4600080431112');
  assert.equal(result.serial, 'ABC1234567890');
  assert.equal(result.valid, true);
});

test('bad checksum is flagged', () => {
  assert.equal(parseCode('4600080431113', 'EAN13').valid, false);
  assert.equal(isValidGtin('4600080431113'), false);
});

test('normalizes GTIN-12 and GTIN-14 with a leading zero', () => {
  assert.equal(normalizeGtin('042100005264'), '0042100005264');
  assert.equal(normalizeGtin('04600080431112'), '4600080431112');
});

test('empty input', () => {
  assert.equal(parseCode('').gtin, null);
});

test('UPC-E symbol that the decoder returned as expanded 12-digit UPC-A is accepted', () => {
  const result = parseCode('042100005264', 'UPCE');
  assert.equal(result.gtin, '0042100005264');
  assert.equal(result.valid, true);
});

test('HRI DataMatrix is converted to the machine form with GS separators', () => {
  const hri = '(01)04600080431112(21)ABC123(91)0001(92)' + 'A'.repeat(4);
  assert.equal(
    toMachineForm(hri),
    '010460008043111221ABC123\u001d910001\u001d92AAAA',
  );
  assert.equal(parseCode(hri, 'DataMatrix').machine, toMachineForm(hri));
});

test('fixed-length AI 01 is not followed by a GS separator', () => {
  assert.equal(toMachineForm('(01)04600080431112(21)X'), '0104600080431112' + '21X');
});

test('machine-form input is returned unchanged', () => {
  const raw = '0104600080431112' + '21X' + '\u001d' + '92Y';
  assert.equal(toMachineForm(raw), raw);
});

test('plain barcodes have no machine form', () => {
  assert.equal(parseCode('4600080431112', 'EAN13').machine, null);
});

test('decoder text with literal <GS> separators (captured from ZXing HRI output)', () => {
  const result = parseCode('010460008043111221ABC123<GS>910001<GS>92AAAAAAAAAAAAAAAAAAAA', 'DataMatrix');
  assert.equal(result.gtin, '4600080431112');
  assert.equal(result.serial, 'ABC123');
  assert.equal(result.valid, true);
  assert.equal(result.machine, '010460008043111221ABC123\u001d910001\u001d92AAAAAAAAAAAAAAAAAAAA');
});

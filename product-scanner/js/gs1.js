// Parses what the scanner returns.
// - Plain EAN-8/EAN-13/UPC-A barcodes: just digits.
// - DataMatrix with GS1 data (e.g. Chestny ZNAK marking): element strings such as
//     01 + GTIN (14 digits), 21 + serial (variable length, ends at GS or end of string)
// GS (ASCII 29) may or may not survive the decoder, so both forms are handled.

const GS = '\u001d';

export function parseCode(raw) {
  const text = String(raw || '').trim();
  if (!text) return { gtin: null, serial: null, valid: false, raw: text };

  // Plain barcode
  if (/^\d{8}$|^\d{12,14}$/.test(text)) {
    const gtin = normalizeGtin(text);
    return { gtin, serial: null, valid: isValidGtin(gtin), raw: text };
  }

  // GS1 element string. Drop a symbology prefix such as "]d2" if the decoder left one in.
  const s = text.replace(/^\][A-Za-z]\d/, '').replace(/\]d2|\]Q3/g, '');
  let gtin = null;
  let serial = null;
  let i = 0;

  while (i < s.length) {
    if (s[i] === GS) { i++; continue; }
    const ai = s.substr(i, 2);
    if (ai === '01') {
      gtin = s.substr(i + 2, 14);
      i += 16;
    } else if (ai === '21') {
      const end = s.indexOf(GS, i + 2);
      const stop = end === -1 ? s.length : end;
      serial = s.slice(i + 2, stop);
      i = stop;
    } else {
      break; // other AIs (91, 92, ...) are not needed for product lookup
    }
  }

  if (!gtin) return { gtin: null, serial, valid: false, raw: text };
  const normalized = normalizeGtin(gtin);
  return { gtin: normalized, serial, valid: isValidGtin(normalized), raw: text };
}

// Pad to 13 digits so EAN-13 / UPC-A / GTIN-14 all look the same to the database.
export function normalizeGtin(code) {
  let d = String(code).replace(/\D/g, '');
  if (d.length === 14 && d[0] === '0') d = d.slice(1);
  if (d.length === 12) d = '0' + d;
  if (d.length === 8) return d;
  return d;
}

export function isValidGtin(digits) {
  if (!/^\d{8}$|^\d{13}$|^\d{14}$/.test(digits)) return false;
  const body = digits.slice(0, -1);
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const n = Number(body[body.length - 1 - i]);
    sum += i % 2 === 0 ? n * 3 : n;
  }
  return (10 - (sum % 10)) % 10 === Number(digits.slice(-1));
}

// Product code parser for EAN/UPC and GS1 DataMatrix.
//
// GS1 DataMatrix starts with FNC1. ZXing-C++ exposes the following payload
// with FNC1 separators represented as ASCII GS (0x1D):
//   01 + GTIN-14 + 21 + serial + GS + 91 + key id + GS + 92 + crypto value
//
// The scanner only needs AI 01 (GTIN) and AI 21 (serial) for product lookup.
// AI 91/92 are security data and are intentionally not treated as part of GTIN.

const GS = '\u001d';

export function parseCode(raw, format = '') {
  const original = String(raw ?? '').trim();
  if (!original) {
    return { gtin: null, serial: null, valid: false, raw: original };
  }

  const normalizedFormat = String(format).toUpperCase().replace(/[-_\s]/g, '');

  // Some decoders return the expanded 12-digit UPC-A for a UPC-E symbol. Accept it directly;
  // otherwise expandUpcE would reject it and the product would be reported as "no GTIN".
  if (normalizedFormat === 'UPCE' && /^\d{12}$/.test(original)) {
    const gtin = normalizeGtin(original);
    return { gtin, serial: null, valid: isValidGtin(gtin), raw: original, format: 'UPCE', machine: null };
  }

  // UPC-E is a compressed 8-digit representation of UPC-A, not EAN-8.
  if (normalizedFormat === 'UPCE') {
    const expanded = expandUpcE(original);
    if (!expanded) {
      return { gtin: null, serial: null, valid: false, raw: original };
    }
    const gtin = normalizeGtin(expanded);
    return {
      gtin,
      serial: null,
      valid: isValidGtin(gtin),
      raw: original,
      format: 'UPCE',
    };
  }

  // Plain EAN-8, EAN-13, UPC-A or GTIN-14.
  if (/^\d{8}$/.test(original) || /^\d{12,14}$/.test(original)) {
    const gtin = normalizeGtin(original);
    return {
      gtin,
      serial: null,
      valid: isValidGtin(gtin),
      raw: original,
      format: normalizedFormat || null,
      machine: null,
    };
  }

  // Normalize GS1 DataMatrix FNC1 / group-separator representations.
  let text = original
    .replace(/^\](?:d2|Q3)/i, '')
    .replace(/^\u00e8+/, '')
    .replace(/\u00e8/g, GS)
    .replace(/<GS>/gi, GS)
    .replace(/^\u001d+/, '');

  // Some decoders can return HRI notation: (01)GTIN(21)serial.
  const hriGtin = text.match(/\(01\)(\d{14})/);
  const machineGtin = text.match(/(?:^|\u001d)01(\d{14})/);
  const gtinValue = machineGtin?.[1] || hriGtin?.[1] || null;

  if (!gtinValue) {
    return {
      gtin: null,
      serial: null,
      valid: false,
      raw: original,
      format: normalizedFormat || null,
    };
  }

  const hriSerial = text.match(/\(21\)(.*?)(?=\(\d{2,4}\)|$)/);

  // AI 01 has a fixed 14-digit value, so AI 21 may follow immediately
  // without a group separator. Variable-length AI 21 ends at ASCII GS.
  let machineSerial = null;
  if (machineGtin) {
    const afterGtin = text.slice(machineGtin.index + machineGtin[0].length);
    machineSerial = afterGtin.match(/^\u001d?21([^\u001d]*)/);
  } else {
    machineSerial = text.match(/(?:^|\u001d)21([^\u001d]*)/);
  }

  const serial = (machineSerial?.[1] || hriSerial?.[1] || '').trim() || null;

  const gtin = normalizeGtin(gtinValue);
  return {
    gtin,
    serial,
    valid: isValidGtin(gtin),
    raw: original,
    format: normalizedFormat || 'DATAMATRIX',
    machine: toMachineForm(text),
  };
}

// Application identifiers with a fixed length: no GS separator follows them.
const FIXED_AI = new Set(['00', '01', '02', '11', '12', '13', '15', '16', '17', '20']);

// Turns the HRI form "(01)...(21)..." into the machine form that the marking system expects:
// AI digits followed by their value, with GS after every variable-length element except the last.
// Input that is already in machine form is returned unchanged.
export function toMachineForm(text) {
  const value = String(text ?? '');
  const parts = [...value.matchAll(/\((\d{2,4})\)([^()]*)/g)];
  if (parts.length === 0) return value;
  return parts
    .map((m, i) => m[1] + m[2] + (i < parts.length - 1 && !FIXED_AI.has(m[1]) ? GS : ''))
    .join('');
}

export function normalizeGtin(code) {
  let digits = String(code).replace(/\D/g, '');
  if (digits.length === 14 && digits[0] === '0') {
    digits = digits.slice(1);
  }
  if (digits.length === 12) {
    digits = '0' + digits;
  }
  return digits;
}

export function isValidGtin(digits) {
  if (!/^\d{8}$|^\d{13}$|^\d{14}$/.test(digits)) return false;

  const body = digits.slice(0, -1);
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const digit = Number(body[body.length - 1 - i]);
    sum += i % 2 === 0 ? digit * 3 : digit;
  }

  return (10 - (sum % 10)) % 10 === Number(digits.slice(-1));
}

function expandUpcE(code) {
  const value = String(code).replace(/\D/g, '');
  if (!/^\d{8}$/.test(value) || !/^[01]/.test(value)) return null;

  const numberSystem = value[0];
  const compressed = value.slice(1, 7);
  const checkDigit = value[7];
  const last = compressed[5];
  let upca;

  if (last === '0' || last === '1' || last === '2') {
    upca =
      numberSystem +
      compressed.slice(0, 2) +
      last +
      '0000' +
      compressed.slice(2, 5) +
      checkDigit;
  } else if (last === '3') {
    upca =
      numberSystem +
      compressed.slice(0, 3) +
      '00000' +
      compressed.slice(3, 5) +
      checkDigit;
  } else if (last === '4') {
    upca =
      numberSystem +
      compressed.slice(0, 4) +
      '00000' +
      compressed[4] +
      checkDigit;
  } else {
    upca =
      numberSystem +
      compressed.slice(0, 5) +
      '0000' +
      last +
      checkDigit;
  }

  return upca;
}

// GTIN helpers shared by the Worker. Client-side parsing lives in public/js/gs1.js.

export function normalizeGtin(code) {
  let digits = String(code).replace(/\D/g, '');
  if (digits.length === 14 && digits[0] === '0') digits = digits.slice(1);
  if (digits.length === 12) digits = '0' + digits;
  return digits;
}

export function isLookupable(digits) {
  return /^\d{8}$|^\d{13}$/.test(digits);
}

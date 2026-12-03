// Canonical form of a tracking code typed or pasted by a citizen:
// - Arabic-Indic and Persian digits become ASCII digits;
// - spaces and every hyphen/dash variant (‐ ‑ ‒ – — − ـ) are dropped;
// - lowercase is accepted;
// - Crockford base-32 look-alikes are folded in the code body (O→0, I/L→1),
//   since the alphabet has no O, I or L;
// - a missing "MZ" prefix is added.
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function normalizeTrackingCode(value) {
  let code = String(value ?? '')
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String(PERSIAN_DIGITS.indexOf(digit)))
    .replace(/[\s\-‐-―−ـ_]/g, '')
    .toUpperCase();
  if (!code.startsWith('MZ')) code = `MZ${code}`;
  return `MZ${code.slice(2).replace(/O/g, '0').replace(/[IL]/g, '1')}`;
}

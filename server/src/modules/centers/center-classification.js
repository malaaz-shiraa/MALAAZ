// Public-safety classification of imported centers. The same rules are
// applied to existing rows by migration 20261204130000_public_launch_safety.

// The synthetic aid centers shipped with the dataset for demonstrations.
export const DEMONSTRATION_MANAGER = 'ملاذ';

export function isDemonstrationCenter({ source, managedBy, centerType }) {
  return (
    source === 'manual' &&
    managedBy === DEMONSTRATION_MANAGER &&
    centerType === 'aid_center'
  );
}

// Egyptian mobile numbers (010, 011, 012, 015), with or without +20 / 0020.
const EGYPTIAN_MOBILE = /^(?:\+?20|0020)?0?1[0125]\d{8}$/;

// True when every number in the field is a mobile number.
export function isMobileOnlyPhone(phoneRaw) {
  if (typeof phoneRaw !== 'string' || phoneRaw.trim() === '') return false;
  return phoneRaw
    .split(/[;,/]/)
    .map((part) => part.replace(/[^\d+]/g, ''))
    .every((part) => EGYPTIAN_MOBILE.test(part));
}

// An OpenStreetMap phone made only of mobile numbers is unverified and may
// belong to a private person: it is kept but not published by default.
export function defaultPhonePublic({ source, phoneRaw }) {
  return !(source === 'osm' && isMobileOnlyPhone(phoneRaw));
}

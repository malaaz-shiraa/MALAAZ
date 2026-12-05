import { centerTypeLabels } from '../lib/labels.js';

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const TYPE_ALIASES = {
  aid_center: 'aid center assistance center help center markaz mosaada',
  hospital: 'hospital mustashfa',
  clinic: 'clinic eyada',
  water_point: 'water point water station noqtet mayah',
};

export function normalizeLocationSearch(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[٠-٩۰-۹]/g, (digit) => {
      const arabic = ARABIC_DIGITS.indexOf(digit);
      return String(arabic >= 0 ? arabic : PERSIAN_DIGITS.indexOf(digit));
    })
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLocaleLowerCase('ar')
    .replace(/\s+/g, ' ')
    .trim();
}

const governorateOf = (location) =>
  location.governorate ?? location.location?.governorate ?? '';
const cityOf = (location) => location.city ?? location.location?.city ?? '';

export function assignmentGovernorates(locations) {
  return [...new Set(locations.map(governorateOf).filter(Boolean))].sort(
    (left, right) => left.localeCompare(right, 'ar'),
  );
}

export function filterAssignmentLocations(
  locations,
  { search = '', type = '', governorate = '' } = {},
) {
  const normalizedSearch = normalizeLocationSearch(search);
  return locations.filter((location) => {
    const matchesSearch =
      !normalizedSearch ||
      [
        location.name,
        cityOf(location),
        governorateOf(location),
        location.type,
        centerTypeLabels[location.type],
        TYPE_ALIASES[location.type],
        location.id,
      ]
        .filter(Boolean)
        .some((value) =>
          normalizeLocationSearch(value).includes(normalizedSearch),
        );
    return (
      matchesSearch &&
      (!type || location.type === type) &&
      (!governorate || governorateOf(location) === governorate)
    );
  });
}

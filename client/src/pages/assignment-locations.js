import { centerTypeLabels, needTypeLabels } from '../lib/labels.js';

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const TYPE_ALIASES = {
  aid_center: 'aid center assistance center help center markaz mosaada',
  hospital: 'hospital mustashfa',
  clinic: 'clinic eyada',
  water_point: 'water point water station drinking water noqtet mayah sabil',
};
const NEED_ALIASES = {
  water: 'water drinking water mayah',
  medical: 'medical clinic hospital treatment dawa',
  food: 'food meals akl',
  shelter: 'shelter housing mawa',
  other: 'other assistance',
};
const LOCATION_ALIASES = [
  ['cairo', 'القاهرة'],
  ['giza', 'الجيزة'],
  ['dokki', 'الدقي'],
  ['maadi', 'المعادي'],
  ['haram', 'الأهرام الهرم'],
  ['october', 'أكتوبر 6 أكتوبر'],
  ['zayed', 'الشيخ زايد'],
  ['nasr city', 'مدينة نصر'],
  ['new cairo', 'القاهرة الجديدة'],
  ['heliopolis', 'مصر الجديدة'],
  ['old cairo', 'مصر القديمة'],
  ['agouza', 'العجوزة'],
  ['imbaba', 'إمبابة'],
  ['boulaq', 'بولاق الدكرور'],
  ['nozha', 'النزهة'],
  ['alexandria', 'الإسكندرية'],
  ['alex', 'الإسكندرية'],
];

export const ALLOWED_FACILITY_TYPES_BY_NEED = Object.freeze({
  water: ['water_point', 'aid_center'],
  medical: ['hospital', 'clinic', 'aid_center'],
  food: ['aid_center'],
  shelter: ['aid_center'],
  other: ['aid_center'],
});

export function allowedCategoriesForCenterType(centerType) {
  if (centerType === 'water_point') return ['water'];
  if (centerType === 'hospital' || centerType === 'clinic') return ['medical'];
  return ['food', 'water', 'medical', 'shelter', 'other'];
}

export function defaultCategoriesForCenterType(centerType) {
  if (centerType === 'water_point') return ['water'];
  if (centerType === 'hospital' || centerType === 'clinic') return ['medical'];
  return [];
}

export function centerMatchesNeedTypes(center, needTypes = []) {
  if (!center) return false;
  if (!needTypes?.length) return true;
  const centerType = center.type ?? center.centerType;
  const supported = center.supportedNeedTypes;
  return needTypes.some((need) => {
    const allowedTypes =
      ALLOWED_FACILITY_TYPES_BY_NEED[need] ??
      ALLOWED_FACILITY_TYPES_BY_NEED.other;
    if (!allowedTypes.includes(centerType)) return false;
    // Backward compatibility only when a legacy test fixture omits supportedNeedTypes;
    // any API record carrying supportedNeedTypes enforces it strictly.
    if (Array.isArray(supported)) return supported.includes(need);
    return true;
  });
}

function normalizeBase(value) {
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

export function normalizeLocationSearch(value) {
  return normalizeBase(value);
}

export function matchesLocationSearch(fields, search) {
  const variants = searchVariants(search);
  if (variants.length === 0) return true;
  const normalizedFields = fields
    .filter(Boolean)
    .map((value) => normalizeBase(value));
  return variants.some((variant) =>
    normalizedFields.some((field) => field.includes(variant)),
  );
}

function searchVariants(search) {
  const base = normalizeBase(search);
  if (!base) return [];
  const variants = new Set([base]);
  for (const [english, arabic] of LOCATION_ALIASES) {
    if (base.includes(english)) {
      variants.add(normalizeBase(base.replace(english, arabic)));
      variants.add(normalizeBase(arabic));
    }
  }
  return [...variants];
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
  { search = '', type = '', governorate = '', needType = '' } = {},
) {
  return locations.filter((location) => {
    const supported = location.supportedNeedTypes ?? [];
    const matchesSearch = matchesLocationSearch(
      [
        location.name,
        cityOf(location),
        governorateOf(location),
        location.type,
        centerTypeLabels[location.type],
        TYPE_ALIASES[location.type],
        ...supported.map((need) => needTypeLabels[need]),
        ...supported.map((need) => NEED_ALIASES[need]),
        location.organization?.name,
        location.id,
      ],
      search,
    );
    const matchesNeed =
      !needType || centerMatchesNeedTypes(location, [needType]);
    return (
      matchesSearch &&
      matchesNeed &&
      (!type || location.type === type) &&
      (!governorate || governorateOf(location) === governorate)
    );
  });
}

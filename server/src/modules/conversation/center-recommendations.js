import { normalizeArabic } from '../ai/providers/arabic-text.js';
import {
  hasValidGeography,
  isCenterCompatibleWithNeeds,
  isCenterPubliclyDiscoverable,
} from '../centers/center-eligibility.js';

const LOCATION_ALIASES = Object.freeze([
  ['nasr city', 'مدينة نصر'],
  ['new cairo', 'القاهرة الجديدة'],
  ['sheikh zayed', 'الشيخ زايد'],
  ['6th of october', '6 أكتوبر'],
  ['6 october', '6 أكتوبر'],
  ['october', 'أكتوبر'],
  ['heliopolis', 'مصر الجديدة'],
  ['old cairo', 'مصر القديمة'],
  ['cairo', 'القاهرة'],
  ['giza', 'الجيزة'],
  ['dokki', 'الدقي'],
  ['maadi', 'المعادي'],
  ['agouza', 'العجوزة'],
  ['imbaba', 'إمبابة'],
  ['boulaq', 'بولاق الدكرور'],
  ['alexandria', 'الإسكندرية'],
  ['alex', 'الإسكندرية'],
  ['shobra', 'شبرا'],
  ['shoubra', 'شبرا'],
  ['helwan', 'حلوان'],
  ['haram', 'الأهرام'],
  ['الهرم', 'الأهرام'],
]);

// Priority ordering inside compatible categories (actual compatibility always
// enforces supportedNeedTypes + facility type via center-eligibility.js).
const NEED_TYPE_PRIORITIES = Object.freeze({
  medical: ['hospital', 'clinic', 'aid_center'],
  water: ['water_point', 'aid_center'],
  food: ['aid_center'],
  shelter: ['aid_center'],
  other: ['aid_center'],
});

function normalizeLocation(value) {
  let normalized = normalizeArabic(value)
    .replace(/[^a-z0-9\u0621-\u064a\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [alias, canonical] of LOCATION_ALIASES) {
    const normalizedAlias = normalizeArabic(alias);
    if (normalized.includes(normalizedAlias)) {
      normalized = `${normalized} ${normalizeArabic(canonical)}`;
    }
  }
  return normalized.trim();
}

function compatibleTypeWeights(needTypes) {
  const weights = new Map();
  if (!needTypes?.length) return weights;
  for (const need of needTypes) {
    const order = NEED_TYPE_PRIORITIES[need] ?? NEED_TYPE_PRIORITIES.other;
    order.forEach((type, index) => {
      const score = (order.length - index) * 10;
      weights.set(type, Math.max(weights.get(type) ?? 0, score));
    });
  }
  return weights;
}

function inferGovernorate(eligible, normalizedHint) {
  if (!normalizedHint) return '';
  for (const loc of eligible) {
    const gov = normalizeArabic(loc.location?.governorate ?? '');
    const city = normalizeArabic(loc.location?.city ?? '');
    if (gov && (gov === normalizedHint || normalizedHint.includes(gov)))
      return gov;
    if (
      city &&
      (city === normalizedHint ||
        city.includes(normalizedHint) ||
        (city.length >= 2 && normalizedHint.includes(city)))
    )
      return gov;
  }
  return '';
}

function locationTier(location, normalizedHint, hintTokens, inferredGov) {
  if (!normalizedHint) return 0;
  const gov = normalizeArabic(location.location?.governorate ?? '');
  const city = normalizeArabic(location.location?.city ?? '');
  const name = normalizeArabic(location.name ?? '');
  if (
    city &&
    (city === normalizedHint ||
      city.includes(normalizedHint) ||
      (city.length >= 2 && normalizedHint.includes(city)))
  )
    return 4;
  if (gov && (gov === normalizedHint || normalizedHint.includes(gov))) return 3;
  if (name && name.includes(normalizedHint)) return 3;
  if (inferredGov && gov === inferredGov) return 2;
  if (hintTokens.length) {
    const combined = `${gov} ${city} ${name}`;
    if (
      hintTokens.some((token) => token.length >= 2 && combined.includes(token))
    )
      return 1;
  }
  return 0;
}

async function listAllAssignmentLocations(assignmentLocationsService) {
  const pageSize = 500;
  const first = await assignmentLocationsService.list({ page: 1, pageSize });
  const rows = [...(first?.data ?? [])];
  const totalPages = Math.min(first?.meta?.totalPages ?? 1, 10);
  for (let page = 2; page <= totalPages; page += 1) {
    const next = await assignmentLocationsService.list({ page, pageSize });
    if (next?.data?.length) rows.push(...next.data);
  }
  return rows;
}

/**
 * Retrieves real, verified, operational, non-demonstration centers from the
 * database service (without requiring organization ownership) and ranks only
 * category-compatible facilities matching the citizen's need and location.
 */
export async function recommendEligibleCenters(
  assignmentLocationsService,
  { needTypes = [], locationHint = null, limit = 5 } = {},
) {
  if (!assignmentLocationsService?.list) return [];
  const typeWeights = compatibleTypeWeights(needTypes);
  if (typeWeights.size === 0) return [];

  const allRows = await listAllAssignmentLocations(assignmentLocationsService);
  const eligible = allRows.filter(
    (loc) =>
      loc &&
      loc.operationalStatus === 'active' &&
      isCenterPubliclyDiscoverable(loc) &&
      hasValidGeography(loc),
  );
  const compatible = eligible.filter(
    (loc) =>
      typeWeights.has(loc.type ?? loc.centerType) &&
      isCenterCompatibleWithNeeds(loc, needTypes),
  );
  if (compatible.length === 0) return [];

  const normalizedHint = locationHint ? normalizeLocation(locationHint) : '';
  const hintTokens = normalizedHint
    ? normalizedHint
        .split(' ')
        .filter((token) => token.length >= 2 && token !== 'في')
    : [];
  const inferredGov = inferGovernorate(eligible, normalizedHint);

  const scored = compatible.map((loc) => ({
    loc,
    tier: locationTier(loc, normalizedHint, hintTokens, inferredGov),
    needScore: typeWeights.get(loc.type ?? loc.centerType) ?? 0,
  }));

  const hasDirectMatches = scored.some((item) => item.tier >= 3);
  const hasLocationMatches = scored.some((item) => item.tier > 0);
  const candidates = hasDirectMatches
    ? scored.filter((item) => item.tier >= 3)
    : hasLocationMatches
      ? scored.filter((item) => item.tier > 0)
      : scored;

  candidates.sort(
    (a, b) =>
      b.tier - a.tier ||
      b.needScore - a.needScore ||
      a.loc.name.localeCompare(b.loc.name, 'ar'),
  );

  return candidates.slice(0, limit).map(({ loc }) => ({
    id: loc.id,
    name: loc.name,
    type: loc.type ?? loc.centerType,
    governorate: loc.location?.governorate ?? '',
    city: loc.location?.city ?? '',
    latitude: Number(loc.location?.latitude),
    longitude: Number(loc.location?.longitude),
    verificationStatus: loc.verificationStatus,
    supportedNeedTypes: loc.supportedNeedTypes ?? [],
    operationalStatus: loc.operationalStatus,
    organization: loc.organization ?? null,
  }));
}

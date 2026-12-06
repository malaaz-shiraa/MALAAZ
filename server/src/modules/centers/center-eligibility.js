// Single source of truth for center verification, operational availability,
// geographic completeness, and strict assistance-category compatibility.
//
// Separation of concerns:
// - Organization affiliation (`organizationId`): who operates the center. Not required for public discovery.
// - Verification (`verificationStatus`): identity, location, and capability check.
// - Operational status (`operationalStatus`): active vs temporarily_closed / damaged / permanently_unavailable.
// - Supported categories (`supportedNeedTypes`): explicit need types this center fulfills.

export const ALLOWED_FACILITY_TYPES_BY_NEED = Object.freeze({
  water: ['water_point', 'aid_center'],
  medical: ['hospital', 'clinic', 'aid_center'],
  food: ['aid_center'],
  shelter: ['aid_center'],
  other: ['aid_center'],
});

export function defaultSupportedNeedTypesForType(centerType) {
  if (centerType === 'water_point') return ['water'];
  if (centerType === 'hospital' || centerType === 'clinic') return ['medical'];
  return [];
}

export function hasValidGeography(center) {
  const lat = Number(center?.latitude ?? center?.location?.latitude);
  const lng = Number(center?.longitude ?? center?.location?.longitude);
  const gov = String(
    center?.governorate ?? center?.location?.governorate ?? '',
  ).trim();
  const city = String(center?.city ?? center?.location?.city ?? '').trim();
  return (
    Boolean(gov) &&
    Boolean(city) &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 22 &&
    lat <= 31.7 &&
    lng >= 24.7 &&
    lng <= 36.9
  );
}

export function isCenterVerified(center) {
  return Boolean(
    center &&
    !center.isDemonstration &&
    center.verificationStatus === 'verified',
  );
}

export function isCenterPubliclyDiscoverable(center) {
  return isCenterVerified(center) && hasValidGeography(center);
}

export function isCenterAvailableForRecommendations(center) {
  return (
    isCenterPubliclyDiscoverable(center) &&
    center.operationalStatus === 'active' &&
    Array.isArray(center.supportedNeedTypes) &&
    center.supportedNeedTypes.length > 0
  );
}

export function isCenterCompatibleWithNeed(center, needType) {
  if (!center || !needType) return false;
  const centerType = center.centerType ?? center.type;
  const allowedTypes =
    ALLOWED_FACILITY_TYPES_BY_NEED[needType] ??
    ALLOWED_FACILITY_TYPES_BY_NEED.other;
  if (!allowedTypes.includes(centerType)) return false;
  const supported = Array.isArray(center.supportedNeedTypes)
    ? center.supportedNeedTypes
    : [];
  return supported.includes(needType);
}

export function isCenterCompatibleWithNeeds(center, needTypes = []) {
  if (!needTypes?.length) return true;
  return needTypes.some((need) => isCenterCompatibleWithNeed(center, need));
}

export function publicDiscoverableWhere(extra = {}) {
  return {
    isDemonstration: false,
    verificationStatus: 'verified',
    governorate: { not: '' },
    city: { not: '' },
    ...extra,
  };
}

export function assignableLocationWhere(extra = {}) {
  return {
    ...publicDiscoverableWhere(),
    operationalStatus: 'active',
    ...extra,
  };
}

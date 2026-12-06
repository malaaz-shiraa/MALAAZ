import { normalizeArabic } from '../ai/providers/arabic-text.js';

const ENGLISH_LOCATION_ALIASES = Object.freeze([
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
]);

const NEED_TYPE_PRIORITIES = Object.freeze({
  medical: ['hospital', 'clinic', 'aid_center'],
  water: ['water_point', 'aid_center'],
  food: ['aid_center', 'hospital', 'clinic', 'water_point'],
  shelter: ['aid_center', 'hospital', 'clinic', 'water_point'],
  other: ['aid_center', 'hospital', 'clinic', 'water_point'],
});

function normalizeLocation(value) {
  let normalized = normalizeArabic(value)
    .replace(/[^a-z0-9\u0621-\u064a\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [english, arabic] of ENGLISH_LOCATION_ALIASES) {
    if (normalized.includes(english)) {
      normalized = `${normalized} ${normalizeArabic(arabic)}`;
    }
  }
  return normalized.trim();
}

function needPriorityScore(type, needTypes) {
  if (!needTypes?.length) {
    return type === 'aid_center' ? 10 : 5;
  }
  let best = 0;
  for (const need of needTypes) {
    const order = NEED_TYPE_PRIORITIES[need] ?? NEED_TYPE_PRIORITIES.other;
    const index = order.indexOf(type);
    if (index >= 0) best = Math.max(best, (order.length - index) * 10);
  }
  return best;
}

function locationScore(location, normalizedHint, hintTokens) {
  if (!normalizedHint) return 0;
  const gov = normalizeArabic(location.location?.governorate ?? '');
  const city = normalizeArabic(location.location?.city ?? '');
  const name = normalizeArabic(location.name ?? '');
  let score = 0;
  if (city && (city === normalizedHint || city.includes(normalizedHint)))
    score += 100;
  if (gov && (gov === normalizedHint || normalizedHint.includes(gov)))
    score += 80;
  if (name && name.includes(normalizedHint)) score += 60;
  if (score === 0 && hintTokens.length) {
    const combined = `${gov} ${city} ${name}`;
    for (const token of hintTokens) {
      if (token.length >= 2 && combined.includes(token)) score += 25;
    }
  }
  return score;
}

/**
 * Retrieves real, verified, active non-demonstration centers from the database
 * service and ranks them by location hint and citizen need types.
 */
export async function recommendEligibleCenters(
  assignmentLocationsService,
  { needTypes = [], locationHint = null, limit = 5 } = {},
) {
  if (!assignmentLocationsService?.list) return [];
  const result = await assignmentLocationsService.list({
    page: 1,
    pageSize: 500,
  });
  const eligible = (result?.data ?? []).filter(
    (loc) => loc && loc.operationalStatus === 'active' && !loc.isDemonstration,
  );
  if (eligible.length === 0) return [];

  const normalizedHint = locationHint ? normalizeLocation(locationHint) : '';
  const hintTokens = normalizedHint
    ? normalizedHint
        .split(' ')
        .filter((token) => token.length >= 2 && token !== 'في')
    : [];

  const scored = eligible.map((loc) => ({
    loc,
    locScore: locationScore(loc, normalizedHint, hintTokens),
    needScore: needPriorityScore(loc.type, needTypes),
  }));

  const hasLocationMatches = scored.some((item) => item.locScore > 0);
  const candidates = hasLocationMatches
    ? scored.filter((item) => item.locScore > 0)
    : scored;

  candidates.sort(
    (a, b) =>
      b.locScore - a.locScore ||
      b.needScore - a.needScore ||
      a.loc.name.localeCompare(b.loc.name, 'ar'),
  );

  return candidates.slice(0, limit).map(({ loc }) => ({
    id: loc.id,
    name: loc.name,
    type: loc.type,
    governorate: loc.location?.governorate ?? '',
    city: loc.location?.city ?? '',
    operationalStatus: loc.operationalStatus,
  }));
}

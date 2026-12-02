// The agreed priority formula (AI 2), shared by the local fallback and the
// remote adapter. It comes from the AI team's design and reproduces every
// priority score and reason in the plan's 200 seed requests exactly
// (see test/ai.priority-formula.test.js).
//
//   base by need type: medical 50, water 45, food 35, shelter 35, other 15
//   + 15 vulnerable group (children, infants, elderly, pregnancy, chronic
//     illness, disability)
//   + 15 urgent (danger to life: bleeding, labour now, injury needing an
//     ambulance)
//   + people count when it is 5 or more, capped at 15
//   + 2 per waiting day, capped at 10
//   a message that is not a request for help scores 5
//   final score capped at 100
//
// The reason lists the factors in a fixed order with fixed wording, so it
// can be read back reliably (see reasonIndicators).

export const NEED_TYPES = Object.freeze([
  'food',
  'water',
  'medical',
  'shelter',
  'other',
]);

const BASE_SCORES = Object.freeze({
  medical: 50,
  water: 45,
  food: 35,
  shelter: 35,
  other: 15,
});

const NEED_LABELS = Object.freeze({
  medical: 'احتياج طبي',
  water: 'احتياج مياه',
  food: 'احتياج غذاء',
  shelter: 'احتياج إيواء',
  other: 'احتياج أخرى',
});

export const REASON_TOKENS = Object.freeze({
  vulnerable: 'فئة أولى بالرعاية',
  urgent: 'حالة عاجلة',
  notRequest: 'مش طلب مساعدة',
});

export function computePriority({
  needType,
  peopleCount = null,
  isVulnerable = false,
  isUrgent = false,
  isRequest = true,
  daysWaiting = 0,
}) {
  if (isRequest === false)
    return { priorityScore: 5, priorityReason: REASON_TOKENS.notRequest };
  const need = BASE_SCORES[needType] === undefined ? 'other' : needType;
  let score = BASE_SCORES[need];
  const parts = [NEED_LABELS[need]];
  if (isVulnerable) {
    score += 15;
    parts.push(REASON_TOKENS.vulnerable);
  }
  if (isUrgent) {
    score += 15;
    parts.push(REASON_TOKENS.urgent);
  }
  if (Number.isInteger(peopleCount) && peopleCount >= 5) {
    score += Math.min(peopleCount, 15);
    parts.push(`${peopleCount} أفراد`);
  }
  const days =
    Number.isInteger(daysWaiting) && daysWaiting > 0 ? daysWaiting : 0;
  if (days > 0) {
    score += Math.min(2 * days, 10);
    parts.push(`منتظر من ${days} يوم`);
  }
  return {
    priorityScore: Math.min(score, 100),
    priorityReason: parts.join(' + '),
  };
}

// Reads the advisory indicators back from a reason written in the canonical
// format (local fallback, the agreed remote contract, and the seed data).
export function reasonIndicators(reason) {
  const parts = String(reason ?? '').split(' + ');
  return {
    isVulnerable: parts.includes(REASON_TOKENS.vulnerable),
    isUrgent: parts.includes(REASON_TOKENS.urgent),
    isRequest: !parts.includes(REASON_TOKENS.notRequest),
  };
}

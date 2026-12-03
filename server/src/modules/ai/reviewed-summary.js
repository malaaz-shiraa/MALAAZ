import { computePriority } from './priority-formula.js';

// The citizen assistant submits the request text as:
//
//   [ملخص راجعه المواطن] الاحتياجات: مياه، مأوى | عدد الأشخاص: 5
//   <the citizen's own words, verbatim, including retracted or corrected
//    statements>
//
// The first line is the summary the citizen reviewed and explicitly
// confirmed. It supersedes what the free text says earlier (a retracted
// need, an outdated count), so every assessment provider applies it:
// - need type: the most critical confirmed need (the formula's base order:
//   medical > water > food > shelter > other), since one primary need is
//   stored per request; all confirmed needs stay visible to staff in the
//   text;
// - people count: the confirmed count, or none when the citizen said they
//   do not know.
// Vulnerability and urgency still come from the citizen's own words.
// The same format is parsed by the Python service (ai/reviewed_summary.py).

export const SUMMARY_PREFIX = '[ملخص راجعه المواطن]';

export const SUMMARY_NEED_LABELS = Object.freeze({
  food: 'أكل',
  water: 'مياه',
  medical: 'علاج أو دواء',
  shelter: 'مأوى',
  other: 'مساعدة تانية',
});
const NEED_BY_LABEL = Object.fromEntries(
  Object.entries(SUMMARY_NEED_LABELS).map(([need, label]) => [label, need]),
);
const CRITICALITY = ['medical', 'water', 'food', 'shelter', 'other'];
const UNKNOWN = 'غير محدد';
const LINE = new RegExp(
  `^\\[ملخص راجعه المواطن\\] الاحتياجات: (.+) \\| عدد الأشخاص: (\\d{1,3}|${UNKNOWN})$`,
);

export function formatSummaryLine({ needTypes = [], peopleCount = null }) {
  const needs = needTypes.length
    ? needTypes.map((need) => SUMMARY_NEED_LABELS[need]).join('، ')
    : UNKNOWN;
  return `${SUMMARY_PREFIX} الاحتياجات: ${needs} | عدد الأشخاص: ${peopleCount ?? UNKNOWN}`;
}

// Returns { needTypes, peopleCount } or null when the text has no valid
// summary line. Anything malformed is ignored (the text is assessed as is).
export function parseReviewedSummary(text) {
  const firstLine = String(text ?? '')
    .split('\n', 1)[0]
    .trim();
  const match = firstLine.match(LINE);
  if (!match) return null;
  let needTypes = [];
  if (match[1] !== UNKNOWN) {
    const labels = match[1].split('، ').map((label) => label.trim());
    needTypes = labels.map((label) => NEED_BY_LABEL[label]);
    if (
      needTypes.some((need) => !need) ||
      new Set(needTypes).size !== needTypes.length
    )
      return null;
  }
  let peopleCount = null;
  if (match[2] !== UNKNOWN) {
    peopleCount = Number(match[2]);
    if (peopleCount < 1 || peopleCount > 500) return null;
  }
  return { needTypes, peopleCount };
}

export function primaryNeed(needTypes) {
  return CRITICALITY.find((need) => needTypes.includes(need)) ?? null;
}

// Applies a reviewed summary to an assessment result (any provider),
// keeping its provenance and recomputing the priority with the formula.
export function applyReviewedSummary(text, assessment) {
  const summary = parseReviewedSummary(text);
  if (!summary || !assessment?.classification) return assessment;
  const { classification, priority } = assessment;
  const needType = primaryNeed(summary.needTypes) ?? classification.needType;
  const peopleCount = summary.peopleCount;
  const recomputed = computePriority({
    needType,
    peopleCount,
    isVulnerable: classification.isVulnerable === true,
    isUrgent: classification.isUrgent === true,
    // A request the citizen reviewed and confirmed is a request for help.
    isRequest: true,
    daysWaiting: 0,
  });
  return {
    classification: {
      ...classification,
      needType,
      peopleCount,
      isRequest: true,
    },
    priority: { ...priority, ...recomputed },
  };
}

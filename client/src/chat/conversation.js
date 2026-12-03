const DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const NUMBER_WORDS = {
  واحد: '1',
  واحدة: '1',
  واحده: '1',
  اتنين: '2',
  اثنين: '2',
  تلات: '3',
  تلاته: '3',
  تلاتة: '3',
  ثلاث: '3',
  ثلاثه: '3',
  ثلاثة: '3',
  اربعه: '4',
  أربعة: '4',
  اربع: '4',
  خمسه: '5',
  خمسة: '5',
  خمس: '5',
  سته: '6',
  ستة: '6',
  سبعه: '7',
  سبعة: '7',
  سبع: '7',
  تمن: '8',
  تمانيه: '8',
  ثمانيه: '8',
  تسعه: '9',
  تسع: '9',
  عشره: '10',
  عشر: '10',
};

function normalizeDigits(value) {
  return String(value ?? '').replace(/[٠-٩۰-۹]/g, (digit) => {
    const arabicIndex = DIGITS.indexOf(digit);
    return String(
      arabicIndex >= 0 ? arabicIndex : PERSIAN_DIGITS.indexOf(digit),
    );
  });
}

function normalizeNumberToken(value) {
  const normalized = normalizeDigits(value).trim();
  return NUMBER_WORDS[normalized] ?? normalized;
}

export function parsePeopleCount(value) {
  const clean = String(value ?? '').trim();
  // The count is optional: an empty answer means "not stated".
  if (!clean) return { valid: true, value: '' };
  if (/^(مش متأكد|مش عارف|لا اعرف|غير معروف|مش عارفة)$/i.test(clean))
    return { valid: true, value: '' };
  const normalized = normalizeDigits(clean);
  const match = normalized.match(/(?:^|\D)(\d{1,3})(?:\D|$)/);
  const wordMatch = Object.keys(NUMBER_WORDS).find((word) =>
    new RegExp(`(?:^|\\s)${word}(?:\\s|$)`).test(clean),
  );
  const number = match?.[1] ?? (wordMatch ? NUMBER_WORDS[wordMatch] : null);
  if (!number) return { valid: false, value: null };
  const count = Number(number);
  return Number.isInteger(count) && count >= 1 && count <= 500
    ? { valid: true, value: String(count) }
    : { valid: false, value: null };
}

// Only infer a count from the first message when the number is explicitly
// attached to a group/person phrase; unrelated numbers (ages, dates, amounts)
// must not be mistaken for the number of people.
const NUMBER_PATTERN =
  '(\\d{1,3}|واحده?|اتنين|اثنين|تلاته?|تلاتة|ثلاثه?|ثلاثة|اربعه?|أربعة|خمسه?|خمسة|سته|ستة|سبعه?|سبعة|تمن|تمانيه|ثمانيه|تسعه?|عشره?)';
const PEOPLE_PATTERN =
  '(?:افراد|أفراد|فرد|نفر|اشخاص|أشخاص|شخص|اطفال|أطفال|طفل|عيال)';
const GROUP_LEAD_PATTERN = '(?:احنا|نحن|عددنا|عددهم|عيلتنا|عيلتي|اسرتنا|اسرتي)';
const PEOPLE_COUNT_PHRASE = new RegExp(
  `(?:${GROUP_LEAD_PATTERN}\\s+(?:حوالي\\s*)?${NUMBER_PATTERN}\\s+${PEOPLE_PATTERN}|${NUMBER_PATTERN}\\s+${PEOPLE_PATTERN})`,
);
const PEOPLE_COUNT_PHRASE_GLOBAL = new RegExp(PEOPLE_COUNT_PHRASE.source, 'g');
// Group statements without a noun ("احنا 6", "عددنا ۶ نفر").
const GROUP_COUNT_GLOBAL = new RegExp(
  `${GROUP_LEAD_PATTERN}\\s+(?:حوالي\\s*)?${NUMBER_PATTERN}`,
  'g',
);

export function extractPeopleCountFromDescription(value) {
  const normalized = normalizeDigits(value).trim();
  const matches = normalized.match(PEOPLE_COUNT_PHRASE_GLOBAL) ?? [];
  if (matches.length !== 1) return '';
  const token = matches[0].match(new RegExp(NUMBER_PATTERN));
  if (!token) return '';
  const parsed = parsePeopleCount(normalizeNumberToken(token[0]));
  return parsed.valid ? parsed.value : '';
}

// The text sent to the existing POST /requests. The citizen's own words are
// never altered. A count confirmed in the conversation is added only when
// the text does not already say it:
// - no count in the text: "عددنا N أفراد" is appended;
// - a different count in the text (the citizen corrected it): a short
//   correction line goes first, phrased so the assessment reads it before
//   the outdated number instead of adding both together.
export function formatConversationRequest(description, peopleCount) {
  const clean = String(description ?? '').trim();
  if (!peopleCount) return clean;
  const normalized = normalizeDigits(clean);
  const stated =
    normalized.match(PEOPLE_COUNT_PHRASE_GLOBAL) ??
    normalized.match(GROUP_COUNT_GLOBAL) ??
    [];
  if (!stated.length) return `${clean}\nعددنا ${peopleCount} أفراد`;
  if (extractPeopleCountFromDescription(clean) === String(peopleCount))
    return clean;
  return `تصحيح من المواطن: عددنا ${peopleCount}\n${clean}`;
}

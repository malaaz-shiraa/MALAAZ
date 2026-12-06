import { normalizeArabic, tokensOf } from '../../ai/providers/arabic-text.js';
import {
  detectIndicators,
  scoreNeeds,
  toNumber,
} from '../../ai/providers/mock-classification.provider.js';

// Deterministic conversation understanding (no model, no network). It
// implements the conversation provider contract with transparent rules and
// reuses the assessment's Arabic normalization and need lexicon, so both
// read Egyptian dialect, Modern Standard Arabic, Franco-Arabic and
// Arabic-Indic or Persian digits the same way.
//
// It never invents facts: a count that is only implied ("عندي طفلين") is
// PROPOSED and must be confirmed by the citizen; two different counts are
// CONFLICTING; anything else is left unstated.

export const MOCK_CONVERSATION_PROVIDER = Object.freeze({
  provider: 'malaz_conversation_mock',
  providerVersion: '1',
});

const space = (text) =>
  ` ${normalizeArabic(text).replace(/\s+/g, ' ').trim()} `;

const GREETING =
  /^ (?:السلام عليكم|سلام عليكم|سلام|اهلا|اهلين|مرحبا|هاي|هلو|صباح الخير|مساء الخير|ازيك|ازيكم)(?: ورحمه الله(?: وبركاته)?)? ?$/;
const THANKS = /(?:^| )(?:شكرا|متشكر|متشكرين|تسلم|ربنا يخليك|جزاك الله)(?: |$)/;
const AFFIRM =
  /^ (?:ايوه|ايوا|اه|نعم|صح|صحيح|تمام|مظبوط|بالظبط|اكيد|طبعا|yes|ok)(?:[ ،,]+(?:\d{1,3}|[ء-ي]+))?(?: افراد| اشخاص)? ?$/;
const NEGATE_ANSWER = /^ (?:لا|لاء|لأ|مش كده|غلط)(?: |$)/;
const DONT_KNOW =
  /(?:^| )(?:مش (?:عارف|عارفه|متاكد|متاكده)|معرفش|مش فاكر|لا اعرف|لا اعلم|غير معروف|غير متاكد|تخطي|تخطى|مش مهم|بلاش العدد)(?: |$)/;
const CORRECTION =
  /(?:^| )(?:لا|لاء|غلط|قصدي|اقصد|صحح|صححت|بدل|مش (?:\d|[ء-ي]+ (?:افراد|اشخاص)))/;
// "مش محتاجين اكل", "من غير مياه", "شيل الاكل": the need that follows is removed.
const NEED_NEGATION =
  /(?:^| )(?:مش محتاج(?:ين|ه)?|مش عايز(?:ين|ه)?|مش ناقصنا|مش ناقصين|مبقاش|من غير|بلاش|شيل|الغي|لغي)((?: [^ ]+){1,3})/g;

const TOTAL_NOUNS = '(?:افراد|فرد|اشخاص|شخص|نفر|انفار|بني ادم)';
const GROUP_LEAD =
  '(?:احنا|نحن|عددنا|عددهم|عيلتي|عيلتنا|اسرتي|اسرتنا|اسره من|اسره مكونه من|عيله من|عيله مكونه من|عائله من|عائله مكونه من)';
const NUM = '(\\d{1,3}|[\\u0621-\\u064A]+)';
const CHILD_PLURAL = '(?:اطفال|عيال|ولاد|اولاد|بنات|صغيرين|صغار)';
const CHILD_DUAL =
  /(?:^| |و)(?:طفلين|عيلين|ولدين|بنتين|ابنين|توام|توأم)(?= |$)/g;
const CHILD_SINGLE =
  /(?:^| )(?:و|عندي |معايا |معانا )(?:طفل|طفله|بنت|ولد|رضيع|بيبي|ابن)(?= |$)/g;
const KIN_SINGLE =
  /(?:^| )و?(?:مراتي|زوجتي|جوزي|زوجي|امي|والدتي|ابويا|ابوي|والدي|جدتي|جدي|حماتي|حمايا|اختي|اخويا|اخوي|ابني|بنتي)(?= |$)/g;
const NOT_PEOPLE = /^ ?(?:سنه|سنين|سنوات|شهر|شهور|يوم|ايام|اسر|عائلات|عيلات)/;

const SELF_CORRECTION = /(?:^| )(?:لا|لاء|قصدي|اقصد|غلط|بل|اصلا)(?: |$)/;

// Distinct explicit totals in order of appearance; a self-correction inside
// the message ("احنا 4، لا قصدي 6") keeps only the last one.
function explicitTotals(text) {
  const found = [];
  for (const match of text.matchAll(
    new RegExp(`(?<= )و?${GROUP_LEAD} (?:حوالي |تقريبا |نحو )?${NUM}`, 'g'),
  )) {
    const value = toNumber(match[1]);
    const rest = text.slice(match.index + match[0].length);
    if (value !== null && !NOT_PEOPLE.test(rest))
      found.push({ value, index: match.index });
  }
  for (const match of text.matchAll(
    new RegExp(`(?<= |و)${NUM} ${TOTAL_NOUNS}(?= |$)`, 'g'),
  )) {
    const value = toNumber(match[1]);
    if (value !== null) found.push({ value, index: match.index });
  }
  const valid = found
    .filter(({ value }) => value >= 1 && value <= 500)
    .sort((a, b) => a.index - b.index);
  const distinct = [...new Set(valid.map(({ value }) => value))];
  if (distinct.length > 1) {
    const first = valid[0];
    const last = valid.at(-1);
    const between = text.slice(first.index, last.index);
    if (SELF_CORRECTION.test(between)) return [last.value];
  }
  return distinct;
}

function composition(text) {
  let children = 0;
  for (const match of text.matchAll(
    new RegExp(`(?<= |و)${NUM} ${CHILD_PLURAL}(?= |$)`, 'g'),
  )) {
    const value = toNumber(match[1]);
    if (value !== null) children += value;
  }
  children += 2 * (text.match(CHILD_DUAL)?.length ?? 0);
  children += text.match(CHILD_SINGLE)?.length ?? 0;
  const adults = text.match(KIN_SINGLE)?.length ?? 0;
  // "2 اطفال و2 كبار": counted groups that already include the adults.
  let adultGroups = 0;
  for (const match of text.matchAll(
    new RegExp(
      `(?<= |و)${NUM} (?:كبار|ستات|رجاله|رجال|نساء|بالغين)(?= |$)`,
      'g',
    ),
  )) {
    const value = toNumber(match[1]);
    if (value !== null) adultGroups += value;
  }
  return { others: children + adults, adultGroups };
}

// Returns { value, status } following the contract.
function understandCount(text, context) {
  const { pending_field: pending, draft } = context;
  const askedForCount = pending === 'people_count';
  const proposal = draft.people_count_status === 'proposed';

  if ((askedForCount || proposal) && AFFIRM.test(text)) {
    const typed = explicitTotals(text);
    const bare = text.match(/(\d{1,3})/);
    const value =
      typed[0] ?? (bare ? Number(bare[1]) : null) ?? draft.people_count;
    if (value) return { value, status: 'stated' };
  }
  if (askedForCount && DONT_KNOW.test(text))
    return { value: null, status: 'declined' };

  const totals = explicitTotals(text);
  if (totals.length > 1) return { value: null, status: 'conflicting' };
  if (totals.length === 1) return { value: totals[0], status: 'stated' };

  // A bare number (digits or a word) answering the count question.
  if (askedForCount || proposal) {
    const bare = text.match(
      /^ (?:حوالي |تقريبا )?(\d{1,3}|[ء-ي]+)(?: افراد| اشخاص| نفر)? $/,
    );
    const value = bare ? toNumber(bare[1]) : null;
    if (value && value <= 500) return { value, status: 'stated' };
  }

  if (/ (?:انا|وانا) لوحدي /.test(text)) return { value: 1, status: 'stated' };
  const { others, adultGroups } = composition(text);
  if (adultGroups > 0)
    return { value: Math.min(500, others + adultGroups), status: 'stated' };
  if (others > 0) {
    const speaker = / (?:انا|وانا) /.test(text);
    // "انا ومراتي و3 عيال": the citizen listed everyone, themselves included.
    if (/ (?:انا|وانا) و/.test(text))
      return { value: Math.min(500, others + 1), status: 'stated' };
    // "عندي طفلين": probably the citizen plus two children — ask first.
    if (speaker || / (?:عندي|معايا) /.test(text))
      return { value: Math.min(500, others + 1), status: 'proposed' };
  }
  return { value: null, status: 'not_mentioned' };
}

function understandNeeds(message) {
  const normalized = space(message);
  const removed = new Set();
  let remaining = normalized;
  for (const match of normalized.matchAll(NEED_NEGATION)) {
    // The negation covers the words up to punctuation or a positive verb:
    // "مش محتاجين اكل، محتاجين بطاطين" removes food only.
    const scope = [];
    for (const word of match[1].trim().split(' ')) {
      if (/^(?:و?محتاج|و?عايز|و?نحتاج|لكن|بس|بل)/.test(word)) break;
      const clean = word.replace(/[،,.!؟?؛;:]+$/, '');
      if (clean) scope.push(clean);
      if (clean !== word) break;
    }
    for (const { needType } of scoreNeeds(scope.join(' ')))
      removed.add(needType);
    remaining = remaining.replace(scope.join(' '), ' ');
  }
  const added = scoreNeeds(remaining)
    .map((score) => score.needType)
    .filter((need) => !removed.has(need));
  const hits = scoreNeeds(remaining).reduce((sum, s) => sum + s.hits, 0);
  return { added, removed: [...removed], hits };
}

// Questions about MALAZ (answered by the policy's approved texts).
const QUESTION_MARK =
  /[؟?]|^ (?:ازاي|كيف|فين|امتي|متي|هل|ليه|عايز اعرف|عاوز اعرف|ممكن اعرف|يعني ايه)(?: |$)/;
const FAQ_RULES = [
  [
    'emergency',
    /(?:طوارئ|رقم الاسعاف|الاسعاف رقم|نمره الاسعاف|نجده|البوليس|الشرطه)/,
  ],
  ['tracking', /(?:كود|اتابع|متابعه|حاله الطلب|حاله طلبي)/],
  ['privacy', /(?:بياناتي|خصوصي|اسمي|رقم تليفوني|رقمي|موقعي|مكاني)/],
  ['offline', /(?:من غير نت|النت|انترنت|اوفلاين|offline)/],
  [
    'after_submission',
    /(?:بعد ما ابعت|هيحصل ايه|هيوصل امتي|هيردوا|امتي هيوصل)/,
  ],
  ['regular_form', /(?:النموذج|الفورم|استماره)/],
  ['centers', /(?:المراكز|مركز|اروح فين)/],
  ['how_it_works', /(?:ملاذ|بتشتغل|اقدم|اطلب|الموقع ده|التطبيق)/],
];
// Plainly unrelated requests (the assistant is not a general chatbot).
const OUT_OF_SCOPE =
  /(?:ماتش|الكوره|نكته|قصيده|اغنيه|حظك اليوم|اسعار الذهب|البورصه|سياسه|انتخابات|اكتبلي|ترجملي|اعملي واجب)/;

const ASKED_ANSWER = new Set(['description', 'needs', 'people_count']);

const COUNT_ONLY =
  /^ (?:حوالي |تقريبا )?(?:\d{1,3}|[ء-ي]+)(?: افراد| اشخاص| نفر| فرد| شخص)? $/;

const LOCATION_HINTS = [
  ['مدينه نصر', 'مدينة نصر'],
  ['nasr city', 'مدينة نصر'],
  ['القاهره الجديده', 'القاهرة الجديدة'],
  ['new cairo', 'القاهرة الجديدة'],
  ['مصر الجديده', 'مصر الجديدة'],
  ['heliopolis', 'مصر الجديدة'],
  ['مصر القديمه', 'مصر القديمة'],
  ['old cairo', 'مصر القديمة'],
  ['الشيخ زايد', 'الشيخ زايد'],
  ['sheikh zayed', 'الشيخ زايد'],
  ['6 اكتوبر', '6 أكتوبر'],
  ['السادس من اكتوبر', '6 أكتوبر'],
  ['6th of october', '6 أكتوبر'],
  ['6 october', '6 أكتوبر'],
  ['october', '6 أكتوبر'],
  ['بولاق الدكرور', 'بولاق الدكرور'],
  ['السيده زينب', 'السيدة زينب'],
  ['عين شمس', 'عين شمس'],
  ['قصر النيل', 'قصر النيل'],
  ['الدقي', 'الدقي'],
  ['dokki', 'الدقي'],
  ['المعادي', 'المعادي'],
  ['maadi', 'المعادي'],
  ['العجوزه', 'العجوزة'],
  ['agouza', 'العجوزة'],
  ['العمرانيه', 'العمرانية'],
  ['النزهه', 'النزهة'],
  ['البساتين', 'البساتين'],
  ['الاهرام', 'الأهرام'],
  ['الهرم', 'الأهرام'],
  ['الزيتون', 'الزيتون'],
  ['الوايلي', 'الوايلي'],
  ['المطريه', 'المطرية'],
  ['الساحل', 'الساحل'],
  ['امبابه', 'إمبابة'],
  ['imbaba', 'إمبابة'],
  ['شبرا', 'شبرا'],
  ['shobra', 'شبرا'],
  ['حلوان', 'حلوان'],
  ['عابدين', 'عابدين'],
  ['القاهره', 'القاهرة'],
  ['cairo', 'القاهرة'],
  ['الجيزه', 'الجيزة'],
  ['giza', 'الجيزة'],
  ['الاسكندريه', 'الإسكندرية'],
  ['alexandria', 'الإسكندرية'],
];

export function extractLocationHint(message) {
  const normalized = space(message);
  for (const [needle, canonical] of LOCATION_HINTS) {
    if (normalized.includes(` ${needle} `)) return canonical;
  }
  // Handle attached prepositions like "بالقاهرة", "بالمعادي", "للقاهرة".
  for (const [needle, canonical] of LOCATION_HINTS) {
    if (/[ء-ي]/.test(needle) && normalized.includes(needle)) return canonical;
  }
  return null;
}

export function understandMessage({ message, context }) {
  const text = space(message);
  const needs = understandNeeds(message);
  const people = understandCount(text, context);
  const extractedNeeds = needs.added.length + needs.removed.length > 0;
  const greeting = GREETING.test(text);
  const thanks = THANKS.test(text) && !extractedNeeds;
  const affirmOnly = AFFIRM.test(text);
  const dontKnowOnly =
    DONT_KNOW.test(text) &&
    !extractedNeeds &&
    tokensOf(message).words.length <= 4;
  const countOnly = COUNT_ONLY.test(text) && people.status !== 'not_mentioned';
  const pending = context.pending_field;

  // Is this message part of the citizen's own description of the need?
  const adds_detail =
    !greeting &&
    !thanks &&
    !affirmOnly &&
    !dontKnowOnly &&
    !countOnly &&
    !NEGATE_ANSWER.test(text) &&
    // A retraction ("مش محتاجين أكل") is kept too: staff must see it in
    // the citizen's own words next to the original request.
    (needs.added.length > 0 ||
      needs.removed.length > 0 ||
      [null, 'description', 'needs'].includes(pending) ||
      tokensOf(message).words.length >= 5);

  const changedCount = people.status !== 'not_mentioned';
  const nothingExtracted = !extractedNeeds && people.status === 'not_mentioned';
  // Explicit questions about MALAZ are answered even if they mention a need
  // word ("عايز اعرف رقم الاسعاف"); the need is not added from a question.
  const faqTopic = QUESTION_MARK.test(text)
    ? (FAQ_RULES.find(([, pattern]) => pattern.test(text))?.[0] ?? null)
    : null;
  let intent = 'unclear';
  if (faqTopic) intent = 'question';
  else if (nothingExtracted && OUT_OF_SCOPE.test(text)) intent = 'out_of_scope';
  else if (greeting) intent = 'greeting';
  else if (thanks) intent = 'not_request';
  else if (
    (CORRECTION.test(text) || needs.removed.length > 0) &&
    (extractedNeeds || changedCount) &&
    (context.draft.has_description || context.draft.need_types.length > 0)
  )
    intent = 'correction';
  else if (people.status === 'declined') intent = 'decline';
  else if (
    pending &&
    ASKED_ANSWER.has(pending) &&
    (extractedNeeds || changedCount)
  )
    intent = 'answer';
  else if (needs.added.length > 0 || adds_detail) intent = 'describe_need';

  return {
    intent,
    need_types: faqTopic
      ? { add: [], remove: [] }
      : { add: needs.added, remove: needs.removed },
    people_count: faqTopic ? { value: null, status: 'not_mentioned' } : people,
    adds_detail: ['question', 'out_of_scope'].includes(intent)
      ? false
      : adds_detail,
    is_urgent: detectIndicators(message).isUrgent,
    faq_topic: faqTopic,
    location_hint: faqTopic ? null : extractLocationHint(message),
    confidence: {
      need_types: needs.added.length
        ? Math.min(0.95, 0.55 + 0.1 * needs.hits)
        : 0,
      people_count:
        { stated: 0.9, proposed: 0.5, declined: 0.9, conflicting: 0.3 }[
          people.status
        ] ?? 0,
    },
    // The orchestrator words the questions; the mock does not.
    next_question: null,
    suggested_replies: [],
    provider: MOCK_CONVERSATION_PROVIDER.provider,
    provider_version: MOCK_CONVERSATION_PROVIDER.providerVersion,
    fallback_used: false,
  };
}

export function createMockConversationProvider() {
  return {
    mode: 'mock',
    understand: (input) => understandMessage(input),
  };
}

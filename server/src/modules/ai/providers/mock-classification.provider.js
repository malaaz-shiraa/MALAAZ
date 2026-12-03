import { normalizeArabic, tokensOf } from './arabic-text.js';

// Deterministic Arabic classifier (AI 1): need_type + people_count.
// Version 2 understands Egyptian dialect, Arabic-Indic digits and common
// Franco-Arabic spellings. It is a transparent stand-in for a real model:
// same input, same output, no network.

// Stems are matched against normalized tokens (see arabic-text.js):
// "stem*" matches any token starting with the stem, a bare word matches
// that exact token only (short words that would otherwise over-match).
const LEXICON = {
  medical: [
    'دوا',
    'دواء*',
    'ادويه',
    'علاج*',
    'مرهم',
    'مضاد*',
    'مسكن*',
    'باراسيتامول',
    'بخاخ*',
    'انسولين',
    'حقن*',
    'ربو',
    'جلطه',
    'حساسيه',
    'التهاب*',
    'جرح*',
    'جروح',
    'متعور*',
    'نزيف',
    'بينزف',
    'حروق',
    'كسر',
    'مكسور*',
    'اصاب*',
    'مصاب*',
    'اسعاف*',
    'دكتور*',
    'طبيب*',
    'مستشفي*',
    'مستشفيات',
    'عياده',
    'حراره',
    'سخونيه',
    'اسهال',
    'ترجيع',
    'حامل',
    'ولاده',
    'بتولد',
    'صديد',
    'يورم',
    'وارم',
    'مريض',
    'مرضي',
    'تعبان*',
    'غسيل',
    'كلي',
    'ضغط',
    'لقاح*',
    'تطعيم*',
    'شاش',
    'قطن',
    'مطهر',
    'الم',
    'وجع*',
    'اكسجين',
    'سرطان',
    'كانسر',
    'كيماوي',
    'جرب',
    'محلول',
    'جفاف',
    'يكشف',
    'كشف',
    'قلب',
    'كحه',
    'اتعور*',
    'dawa',
    'doctor',
    '3elag',
    'elag',
    'daght',
  ],
  water: [
    'ميه',
    'مياه',
    'ماء',
    'مايه',
    'شرب',
    'نشرب*',
    'اشرب',
    'يشرب*',
    'عطش*',
    'جركن*',
    'حنفيه',
    'فلتر',
    'mayya',
    'maya',
    'mayah',
    'water',
  ],
  shelter: [
    'خيمه',
    'خيم',
    'ماوي',
    'ملجا',
    'ملاجي',
    'ايواء',
    'سكن',
    'بطانيه',
    'بطاطين',
    'بطانيات',
    'نايلون',
    'غطا',
    'مرتبه',
    'مراتب',
    'ننام',
    'نبات',
    'نقعد',
    'قاعدين',
    'اتهد*',
    'اتشرخ*',
    'اتكسر*',
    'مكان',
    'الشارع',
    'شارع',
    'برد',
    'شقه',
    'بيوت*',
    'تهدم*',
    'خيام',
    'هدوم',
    'ملابس',
    'سقف',
    'مبيت',
    'makan',
    'nnam',
    'shelter',
  ],
  food: [
    'اكل',
    'ناكل',
    'ياكل*',
    'مكلوش',
    'اكلنا',
    'طعام',
    'غذا*',
    'وجبه',
    'وجبات',
    'عيش',
    'خبز',
    'رز',
    'مكرونه',
    'عدس',
    'لحمه',
    'لحوم',
    'فراخ',
    'خضار',
    'فاكهه',
    'كرتونه',
    'كراتين',
    'جعان*',
    'جوع*',
    'لبن',
    'حليب',
    'تموين',
    'معلبات',
    'تمر',
    'زيت',
    'شاي',
    'فطار',
    'غدا',
    'عشا',
    'سيريلاك',
    'akl',
    'food',
  ],
};

// Fixed tie-break order: the more time-critical need wins a tie.
const ORDER = ['medical', 'water', 'food', 'shelter'];

function matches(token, entry) {
  return entry.endsWith('*')
    ? token.startsWith(entry.slice(0, -1))
    : token === entry;
}

// Every need with at least one distinct keyword hit, strongest first: most
// hits, then the need mentioned first (people usually lead with their main
// need), then the more time-critical need. The conversation assistant uses
// the whole list (a message can ask for food and water); the assessment uses
// the first entry.
export function scoreNeeds(text) {
  const { words } = tokensOf(text);
  const scores = [];
  ORDER.forEach((needType, order) => {
    let hits = 0;
    let first = Infinity;
    for (const entry of LEXICON[needType]) {
      const index = words.findIndex((word) =>
        tokensOf(word).tokens.some((token) => matches(token, entry)),
      );
      if (index !== -1) {
        hits += 1;
        first = Math.min(first, index);
      }
    }
    if (hits > 0) scores.push({ needType, hits, first, order });
  });
  return scores.sort(
    (a, b) => b.hits - a.hits || a.first - b.first || a.order - b.order,
  );
}

// The need with the most distinct keyword hits wins (see scoreNeeds).
export function classifyNeed(text) {
  return scoreNeeds(text)[0]?.needType ?? 'other';
}

// ------------------------------------------------------------ people_count
const NUMBER_WORDS = {
  واحد: 1,
  اتنين: 2,
  اثنين: 2,
  تلات: 3,
  تلاته: 3,
  ثلاث: 3,
  ثلاثه: 3,
  اربع: 4,
  اربعه: 4,
  خمس: 5,
  خمسه: 5,
  سته: 6,
  ستة: 6,
  سبع: 7,
  سبعه: 7,
  تمن: 8,
  تمانيه: 8,
  ثمانيه: 8,
  تسع: 9,
  تسعه: 9,
  عشر: 10,
  عشره: 10,
};
const PEOPLE_NOUNS =
  '(?:افراد|فرد|نفر|انفار|اشخاص|شخص|اطفال|طفل|عيال|عيل|كبار|ستات|رجاله|بني ادم)';
const GROUP_LEAD =
  '(?:احنا|نحن|e7na|ehna|عددنا|عددهم|عيلتي|عيلتنا|اسرتي|اسرتنا|اسره من|اسره مكونه من|عيله من)';
const NUMBER = '(\\d{1,3}|[\\u0621-\\u064A]+)';
// "12 اسره" counts families, not people: never read it as a head count.
const NOT_PEOPLE =
  /^\s*(?:اسر|عائلات|عيلات|بيوت|شقق|سنه|سنين|شهر|شهور|يوم|ايام|درجه)/;
const KIN =
  /^(?:ابويا|ابوي|والدي|امي|ماما|والدتي|ابني|ابنى|بنتي|مراتي|زوجتي|جوزي|زوجي|جدتي|جدي|اختي|اخويا|اخوي|حماتي|خالتي|عمتي|طفلي|طفل|رضيع|بيبي|abuya|omy)$/;
const PLURAL_GROUP =
  /(?:^|\s)(?:احنا|نحن|عيال|ولاد|ولادي|اولادي|اطفال|ناس|اسره|عيله|اهلي|اهالي|جيران|نازحين|كلنا)(?:\s|$)/;

export function toNumber(raw) {
  if (/^\d+$/.test(raw)) return Number(raw);
  return (
    NUMBER_WORDS[raw] ?? NUMBER_WORDS[raw.replace(/^(?:ل|و|ب)/, '')] ?? null
  );
}

const plausible = (count) =>
  Number.isInteger(count) && count >= 1 && count <= 500 ? count : null;

export function inferPeopleCount(text) {
  const normalized = normalizeArabic(text).replace(/\s+/g, ' ').trim();

  // "عندنا 2 اطفال و2 كبار": add up several counted groups.
  const counted = [
    ...normalized.matchAll(
      new RegExp(`(?:^|\\s|و|ل)${NUMBER} ${PEOPLE_NOUNS}`, 'g'),
    ),
  ]
    .map((match) => toNumber(match[1]))
    .filter((value) => value !== null);
  if (counted.length > 1) return plausible(counted.reduce((a, b) => a + b, 0));

  // "احنا 9", "وعددنا 20", "عيلتي 6", "احنا حوالي 40 فرد"
  for (const match of normalized.matchAll(
    new RegExp(`${GROUP_LEAD} (?:حوالي |تقريبا |نحو )?${NUMBER}`, 'g'),
  )) {
    const value = toNumber(match[1]);
    const rest = normalized.slice(match.index + match[0].length);
    if (value !== null && !NOT_PEOPLE.test(rest)) return plausible(value);
  }
  if (counted.length === 1) return plausible(counted[0]);
  if (/(?:^|\s)(?:انا|وانا) لوحدي/.test(normalized)) return 1;

  // "انا ومراتي وبنتي": an enumeration of single people.
  const { words } = tokensOf(text);
  if (words.includes('انا')) {
    const members = words.filter(
      (word) =>
        KIN.test(word) || (word.startsWith('و') && KIN.test(word.slice(1))),
    );
    const pluralMember = words.some((word) =>
      /^و?(?:ولادي|اولادي|عيالي|اهلي)$/.test(word),
    );
    if (members.length > 0 && !pluralMember) return members.length + 1;
  }

  // One named family member and no group words: the request is for one person.
  const kin = words.filter((word) =>
    tokensOf(word).tokens.some((token) => KIN.test(token)),
  );
  if (kin.length === 1 && !PLURAL_GROUP.test(` ${normalized} `)) return 1;
  return null;
}

// Advisory indicators (AI team contract: is_vulnerable, is_urgent,
// is_request). Patterns run on normalized text. In-sample agreement with the
// seed labels: urgent 191/200, vulnerable 187/200, not-a-request 200/200;
// tuned on that same data, so this is fit, not validation.
const URGENT =
  /(?:نزيف|بينزف|ينزف|بتولد|اسعاف|مش قادر يتنفس|مش قادره تتنفس|اغمي|غايب عن الوعي|حالا|فورا|ضروري|عاجل|بسرعه|من امبارح|خلصت من|جامده|حراره|تايه|غسيل كلوي|انسولين|وقعت|صديد|يورم|صرع|اكسجين)/;
const VULNERABLE =
  /(?:اطفال|طفل|عيال|ولاد|ابني|بنتي|رضيع|بيبي|حامل|بتولد|كبير في السن|كبيره في السن|كبار في السن|كبار السن|مسن|جدتي|جدي|مريض|كانسر|سرطان|معاق|كرسي|ايتام)/;
const NOT_A_REQUEST = /(?:شكرا|متشكر|اتطوع|متطوع)/;

export function detectIndicators(text, needType = classifyNeed(text)) {
  const normalized = ` ${normalizeArabic(text)} `;
  return {
    isVulnerable: VULNERABLE.test(normalized),
    isUrgent: URGENT.test(normalized),
    // Thanks or volunteering with no recognizable need is not a request.
    isRequest: !(needType === 'other' && NOT_A_REQUEST.test(normalized)),
  };
}

export function createMockClassificationProvider() {
  return {
    metadata: {
      provider: 'malaz_deterministic_mock',
      providerVersion: '4',
      providerMode: 'mock',
    },
    classify(text) {
      const needType = classifyNeed(text);
      return {
        needType,
        peopleCount: inferPeopleCount(text),
        ...detectIndicators(text, needType),
      };
    },
  };
}

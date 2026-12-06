// Business rules of the citizen conversation. Pure and deterministic: the
// provider's understanding is ADVICE that these rules merge into the draft;
// they alone decide what is asked next and how it is worded.
//
// Rules:
// - a description of the need is the only required information;
// - the need type is asked about at most once, and only when none of the
//   supported categories was recognized;
// - the people count is optional: asked about at most once (twice when the
//   citizen gave two different numbers), never forced, never invented;
//   an implied count is proposed and kept only after confirmation;
// - an explicit count is never overwritten by an implied one;
// - a later explicit statement corrects an earlier one;
// - the center is always chosen by the citizen from the active centers
//   (never by the provider), then the citizen reviews and confirms.

const NEED_LABELS = Object.freeze({
  food: 'أكل',
  water: 'مياه',
  medical: 'علاج أو دواء',
  shelter: 'مأوى',
  other: 'مساعدة تانية',
});

export const QUESTIONS = Object.freeze({
  description: 'احكيلي باختصار: محتاج مساعدة في إيه؟',
  needs: 'ممكن توضّحلي نوع المساعدة؟ أكل، مياه، علاج، مأوى، ولا حاجة تانية؟',
  people_count: 'كام شخص محتاج المساعدة؟ لو مش متأكد، عادي تتخطى السؤال.',
  conflicting: 'ذكرت أكتر من عدد. كام شخص محتاج المساعدة بالظبط؟',
  center: 'فاضل خطوة واحدة: اختار مركز المساعدة اللي يناسبك.',
  review: 'راجع طلبك بالتعديل الجديد، وأكّد لما تكون جاهز.',
});

// Approved answers to questions about MALAZ. Facts only from the
// application itself (emergency numbers, privacy, tracking, offline). The
// provider never writes these; it only names the topic.
export const FAQ_ANSWERS = Object.freeze({
  how_it_works:
    'ملاذ بيوصّل طلبك لمركز مساعدة نشط: بتكتب احتياجك، تختار المركز، تراجع الطلب وتأكده، وبعدها بتاخد كود متابعة.',
  tracking:
    'بعد ما تبعت الطلب هتاخد كود متابعة. من صفحة «متابعة طلب» تكتب الكود وتشوف حالة طلبك. الكود ده بس اللي بيوصلك لطلبك، فاحتفظ بيه.',
  privacy:
    'مش بنطلب اسمك ولا رقم تليفونك. موقعك بيتستخدم على جهازك بس لاختيار أقرب مركز، ومش بيتبعت. مسودة المحادثة محفوظة على جهازك لحد 24 ساعة.',
  centers:
    'إنت اللي بتختار مركز المساعدة من المراكز النشطة، أو تستخدم «أقرب مركز لموقعي». تقدر كمان تشوف كل المراكز من صفحة «مراكز المساعدة».',
  emergency:
    'لو في خطر على الحياة دلوقتي، اتصل بالإسعاف على 123، والشرطة على 122. ملاذ بيوصّل طلبات المساعدة، لكنه مش بديل عن الطوارئ.',
  offline:
    'لو النت فصل، طلبك بيتحفظ على جهازك ويتبعت لوحده لما الاتصال يرجع. تقدر تتابعه من «الطلبات المحفوظة على الجهاز».',
  after_submission:
    'بعد التأكيد، طلبك بيوصل لفريق المركز اللي اخترته، والفريق هو اللي بيراجعه ويقرر. مش بنقدر نضمن معاد للاستجابة.',
  regular_form:
    'تقدر تستخدم النموذج العادي في أي وقت من صفحة «طلب مساعدة»، أو من زرار «النموذج العادي» تحت.',
});
const URGENT_ADVISORY =
  'لو في خطر على الحياة دلوقتي، اتصل بالإسعاف على 123 حالًا.';
const OUT_OF_SCOPE =
  'أنا هنا عشان أساعدك تقدّم طلب مساعدة، أو أجاوب على أسئلة عن ملاذ.';
const RESUME = Object.freeze({
  description: 'لو محتاج مساعدة، احكيلي محتاج إيه.',
  center: 'تقدر تكمل وتختار المركز.',
  review: 'تقدر تكمل وتراجع طلبك.',
});
// A model-worded question is shown only if it carries no numbers, links,
// addresses or physical center/facility names (only MALAZ database lookups
// may display physical facilities).
const UNSAFE_PROVIDER_TEXT =
  /[0-9٠-٩۰-۹]|https?:|www\.|@|\.com|مستشف[ىي]|عياد[ةه]|مركز\s+(?:شباب|مساعد|طبي)|سبيل|نقطة\s+مياه|hospital|clinic/i;

const count = (list, item) => list.filter((entry) => entry === item).length;
const joinArabic = (items) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join('، ')} و${items.at(-1)}`;

export function mergeTurn(turn, output) {
  const { draft, pending_field: pending } = turn;
  const before = new Set(draft.need_types);
  const needs = new Set(draft.need_types);
  for (const need of output.need_types.remove) needs.delete(need);
  for (const need of output.need_types.add) needs.add(need);
  // An answer to "what kind of help?" that matches no category is "other".
  if (
    needs.size === 0 &&
    pending === 'needs' &&
    output.adds_detail &&
    output.need_types.remove.length === 0
  )
    needs.add('other');
  // A specific need replaces the generic "other".
  if (needs.size > 1) needs.delete('other');

  let peopleCount = draft.people_count;
  let peopleStatus = draft.people_count_status;
  const incoming = output.people_count;
  switch (incoming.status) {
    case 'stated':
      peopleCount = incoming.value;
      peopleStatus = 'stated';
      break;
    case 'proposed':
      // Never let an inference replace what the citizen said explicitly.
      if (peopleStatus !== 'stated') {
        peopleCount = incoming.value;
        peopleStatus = 'proposed';
      }
      break;
    case 'declined':
      // Only an answer to the count question (or to a proposal) declines.
      if (pending === 'people_count' || peopleStatus === 'proposed') {
        peopleCount = null;
        peopleStatus = 'declined';
      }
      break;
    case 'conflicting':
      if (peopleStatus !== 'stated') {
        peopleCount = null;
        peopleStatus = 'conflicting';
      }
      break;
    default:
      break;
  }

  const next = {
    has_description: draft.has_description || output.adds_detail,
    need_types: [...needs],
    people_count: peopleCount,
    people_count_status: peopleStatus,
  };
  return {
    draft: next,
    changes: {
      needsAdded: next.need_types.filter((need) => !before.has(need)),
      needsRemoved: [...before].filter((need) => !needs.has(need)),
      countChanged:
        next.people_count !== draft.people_count ||
        next.people_count_status !== draft.people_count_status,
    },
  };
}

// Returns the step the citizen is taken to next.
export function decideNext(draft, asked, pending, output = null) {
  // A question about MALAZ (or an unrelated one) does not move the
  // conversation: the citizen goes back to where they were.
  if (output && ['question', 'out_of_scope'].includes(output.intent))
    return pending ?? 'description';
  if (!draft.has_description) return 'description';
  if (
    draft.people_count_status === 'conflicting' &&
    count(asked, 'people_count') < 2
  )
    return 'people_count';
  // Corrections at the center choice or the review return there.
  if (pending === 'center' || pending === 'review') return pending;
  if (draft.need_types.length === 0 && !asked.includes('needs')) return 'needs';
  if (
    ['not_mentioned', 'proposed'].includes(draft.people_count_status) &&
    !asked.includes('people_count')
  )
    return 'people_count';
  // An unclear reply to the count question gets one more, gentle try.
  if (
    pending === 'people_count' &&
    ['not_mentioned', 'proposed'].includes(draft.people_count_status) &&
    count(asked, 'people_count') < 2
  )
    return 'people_count';
  return 'center';
}

const PEOPLE_CHIPS = [
  { label: 'شخص واحد', value: '1', kind: 'reply' },
  { label: '2', value: '2', kind: 'reply' },
  { label: '3', value: '3', kind: 'reply' },
  { label: '4', value: '4', kind: 'reply' },
  { label: '5', value: '5', kind: 'reply' },
  { label: 'مش متأكد', value: 'مش متأكد', kind: 'reply' },
];
const NEED_CHIPS = [
  { label: 'أكل', value: 'محتاجين أكل', kind: 'reply' },
  { label: 'مياه', value: 'محتاجين مياه شرب', kind: 'reply' },
  { label: 'علاج أو دواء', value: 'محتاجين علاج أو دواء', kind: 'reply' },
  { label: 'مأوى', value: 'محتاجين مأوى', kind: 'reply' },
  { label: 'حاجة تانية', value: 'حاجة تانية', kind: 'compose' },
];

function acknowledgement(output, changes, draft, pending) {
  const parts = [];
  if (output.intent === 'greeting') parts.push('أهلًا بيك.');
  if (output.intent === 'not_request')
    parts.push('العفو. إحنا هنا لو احتجت أي مساعدة.');
  if (changes.needsRemoved.length)
    parts.push(
      `تمام، شِلت ${joinArabic(changes.needsRemoved.map((n) => NEED_LABELS[n]))} من الطلب.`,
    );
  if (changes.needsAdded.length) {
    const added = joinArabic(changes.needsAdded.map((n) => NEED_LABELS[n]));
    parts.push(
      pending === 'center' || pending === 'review'
        ? `تمام، ضفت ${added} للطلب.`
        : `فهمت إنكم محتاجين ${added}.`,
    );
  }
  if (changes.countChanged) {
    if (draft.people_count_status === 'stated')
      parts.push(
        output.intent === 'correction'
          ? `تمام، عدّلت العدد لـ ${draft.people_count}.`
          : `تمام، ${draft.people_count === 1 ? 'شخص واحد' : `${draft.people_count} أفراد`}.`,
      );
    if (draft.people_count_status === 'declined')
      parts.push('مفيش مشكلة، العدد مش ضروري.');
  }
  if (
    !parts.length &&
    output.adds_detail &&
    (pending === 'center' || pending === 'review')
  )
    parts.push('تمام، ضفت التفاصيل دي للطلب.');
  if (!parts.length && output.adds_detail) parts.push('تمام، وصلتني.');
  return parts.join(' ');
}

// Words the reply and the suggested answers for the chosen step. A
// provider question is used only when it asks for that same field.
export function composeReply({ step, draft, output, changes, pending, asked }) {
  let question;
  let suggestions = [];
  if (step === 'people_count' && draft.people_count_status === 'proposed') {
    const n = draft.people_count;
    question = `يعني انتو ${n} أشخاص؟`;
    suggestions = [
      { label: `أيوه، ${n}`, value: 'أيوه', kind: 'reply' },
      { label: 'عدد تاني', value: '', kind: 'compose' },
      { label: 'مش متأكد', value: 'مش متأكد', kind: 'reply' },
    ];
  } else if (step === 'people_count') {
    const retry =
      !['question', 'out_of_scope'].includes(output.intent) &&
      pending === 'people_count' &&
      !changes.countChanged &&
      count(asked, 'people_count') >= 1;
    question =
      draft.people_count_status === 'conflicting'
        ? QUESTIONS.conflicting
        : retry
          ? 'مش متأكد إني فهمت العدد. اكتب رقم، أو اختار «مش متأكد».'
          : QUESTIONS.people_count;
    suggestions = PEOPLE_CHIPS;
  } else if (step === 'needs') {
    question = QUESTIONS.needs;
    suggestions = NEED_CHIPS;
  } else {
    question = QUESTIONS[step];
  }

  const sideTrack = ['question', 'out_of_scope'].includes(output.intent);
  if (sideTrack) {
    const answer =
      output.intent === 'question'
        ? FAQ_ANSWERS[output.faq_topic]
        : OUT_OF_SCOPE;
    const resume = RESUME[step] ?? question;
    return {
      message: [
        output.is_urgent && output.faq_topic !== 'emergency' && URGENT_ADVISORY,
        answer,
        resume,
      ]
        .filter(Boolean)
        .join(' '),
      suggestions,
    };
  }

  const providerQuestion = output.next_question;
  if (
    providerQuestion &&
    providerQuestion.field === step &&
    output.fallback_used === false &&
    !UNSAFE_PROVIDER_TEXT.test(providerQuestion.text)
  ) {
    question = providerQuestion.text;
    if (output.suggested_replies.length && step !== 'people_count')
      suggestions = output.suggested_replies.map((text) => ({
        label: text,
        value: text,
        kind: 'reply',
      }));
  }

  const ack = acknowledgement(output, changes, draft, pending);
  return {
    message: [output.is_urgent && URGENT_ADVISORY, ack, question]
      .filter(Boolean)
      .join(' '),
    suggestions,
  };
}

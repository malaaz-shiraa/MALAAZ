import {
  extractPeopleCountFromDescription,
  parsePeopleCount,
} from './conversation.js';

// Conversation state for the citizen assistant (pure functions).
//
// The browser keeps the state: the citizen's own description (verbatim),
// the structured draft, the questions already asked, the center and the
// transcript. Each message goes to POST /api/v1/conversation/turn with only
// the structured context, never the description, the center or location.
// When that endpoint is unavailable, localGuidedTurn() continues with the
// original guided questions, so the citizen can always finish.

export const STATE_VERSION = 2;
export const STEPS = [
  'description',
  'needs',
  'people_count',
  'center',
  'review',
];

export const NEED_LABELS = Object.freeze({
  food: 'أكل',
  water: 'مياه',
  medical: 'علاج أو دواء',
  shelter: 'مأوى',
  other: 'مساعدة تانية',
});

export const WELCOME = Object.freeze({
  id: 'welcome',
  role: 'assistant',
  text: 'أهلًا بيك في ملاذ. احكيلي باختصار: محتاج مساعدة في إيه؟',
});

export const EMPTY_DRAFT = Object.freeze({
  has_description: false,
  need_types: [],
  people_count: null,
  people_count_status: 'not_mentioned',
});

export const PEOPLE_SUGGESTIONS = Object.freeze([
  { label: 'شخص واحد', value: '1', kind: 'reply' },
  { label: '2', value: '2', kind: 'reply' },
  { label: '3', value: '3', kind: 'reply' },
  { label: '4', value: '4', kind: 'reply' },
  { label: '5', value: '5', kind: 'reply' },
  { label: 'مش متأكد', value: 'مش متأكد', kind: 'reply' },
]);
export const NEED_SUGGESTIONS = Object.freeze([
  { label: 'أكل', value: 'محتاجين أكل', kind: 'reply' },
  { label: 'مياه', value: 'محتاجين مياه شرب', kind: 'reply' },
  { label: 'علاج أو دواء', value: 'محتاجين علاج أو دواء', kind: 'reply' },
  { label: 'مأوى', value: 'محتاجين مأوى', kind: 'reply' },
]);

export function makeMessage(role, text, extra = {}) {
  return {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    role,
    text,
    ...extra,
  };
}

// Optimistic citizen messages. A message is shown the moment it is sent
// (status "pending"), then reconciled by its id when the reply arrives
// ("sent"), or kept visible as "failed" (with the value to retry) or
// "rejected" (the guided questions could not use it; the citizen edits it).
// `value` is what is sent; `text` is what is shown (a chip label may differ).
export function addPendingMessage(state, message) {
  return { ...state, messages: [...state.messages, message] };
}

export function setMessageStatus(state, id, status, extra = {}) {
  return {
    ...state,
    messages: state.messages.map((message) =>
      message.id === id ? { ...message, status, ...extra } : message,
    ),
  };
}

export function removeMessage(state, id) {
  return {
    ...state,
    messages: state.messages.filter((message) => message.id !== id),
  };
}

export function initialState() {
  return {
    version: STATE_VERSION,
    step: 'description',
    description: '',
    structured: { ...EMPTY_DRAFT },
    asked: [],
    centerId: '',
    locationHint: null,
    recommendedCenters: [],
    messages: [WELCOME],
    suggestions: [],
    editing: null,
  };
}

const STEP_FROM_V1 = {
  describe: 'description',
  people: 'people_count',
  center: 'center',
  review: 'review',
};

// Restores a saved draft, including drafts saved by the first (guided-only)
// version of the chat.
export function migrateDraft(record) {
  if (!record) return null;
  const base = initialState();
  if (record.version === STATE_VERSION) {
    return {
      ...base,
      ...record,
      structured: { ...EMPTY_DRAFT, ...record.structured },
      // A message still pending when the page closed never got its reply:
      // keep it and offer a retry.
      messages: record.messages?.length
        ? record.messages.map((message) =>
            message.status === 'pending'
              ? { ...message, status: 'failed' }
              : message,
          )
        : base.messages,
    };
  }
  const count = record.peopleCount ? Number(record.peopleCount) : null;
  const step = STEP_FROM_V1[record.step] ?? 'description';
  return {
    ...base,
    step,
    description: record.description ?? '',
    structured: {
      has_description: Boolean(record.description),
      need_types: [],
      people_count: count,
      people_count_status: count
        ? 'stated'
        : ['center', 'review'].includes(step)
          ? 'declined'
          : 'not_mentioned',
    },
    asked: ['center', 'review'].includes(step) ? ['people_count'] : [],
    centerId: record.centerId ?? '',
    messages: record.messages?.length ? record.messages : base.messages,
  };
}

// What the browser sends for one message: no description, center or IDs.
export function turnRequest(state, message) {
  let draft = state.structured;
  // Editing from the review replaces the answer instead of adding to it.
  if (state.editing === 'description')
    draft = { ...draft, has_description: false, need_types: [] };
  if (state.editing === 'needs') draft = { ...draft, need_types: [] };
  return {
    message,
    pending_field: state.step,
    draft,
    asked: state.asked,
  };
}

// Applies an assistant answer (server or local) to the state.
export function applyTurn(state, { message, shown, messageId }, reply) {
  const replacing = state.editing === 'description';
  let description = state.description;
  if (replacing) description = message.trim();
  else if (reply.adds_detail)
    description = description
      ? `${description}\n${message.trim()}`
      : message.trim();
  // A center is already chosen (e.g. after an edit or a correction typed at
  // the review): go back to the review instead of asking for it again.
  const step =
    reply.next.step === 'center' && state.centerId && state.step !== 'center'
      ? 'review'
      : reply.next.step;
  const nextLocationHint =
    reply.understanding?.location_hint ?? state.locationHint ?? null;
  const needsChanged =
    Boolean(reply.understanding?.need_types_added?.length) ||
    Boolean(reply.understanding?.need_types_removed?.length);
  const nextRecommended = Array.isArray(reply.recommended_centers)
    ? reply.recommended_centers.length > 0 &&
      (reply.understanding?.location_hint ||
        needsChanged ||
        reply.next.step === 'center' ||
        !state.recommendedCenters?.length)
      ? reply.recommended_centers
      : needsChanged ||
          (reply.next.step === 'center' &&
            reply.recommended_centers.length === 0)
        ? []
        : (state.recommendedCenters ?? [])
    : needsChanged
      ? []
      : (state.recommendedCenters ?? []);
  return {
    ...state,
    step,
    description,
    structured: reply.draft,
    asked: reply.asked,
    locationHint: nextLocationHint,
    recommendedCenters: nextRecommended,
    suggestions: reply.next.suggestions,
    editing: null,
    messages: [
      // The citizen's own message is already in the transcript (optimistic):
      // mark it delivered; only add it if it is missing.
      ...(messageId && state.messages.some((item) => item.id === messageId)
        ? state.messages.map((item) =>
            item.id === messageId
              ? {
                  id: item.id,
                  role: item.role,
                  text: item.text,
                  status: 'sent',
                }
              : item,
          )
        : [...state.messages, makeMessage('user', shown ?? message.trim())]
      ).slice(-49),
      makeMessage('assistant', reply.next.message),
    ],
  };
}

export class LocalInputError extends Error {}

const LOCAL_PROVENANCE = {
  provider: 'malaz_guided_local',
  provider_version: '1',
  mode: 'local',
};

// The original guided questions, run in the browser when the assistant
// endpoint is unreachable. Throws LocalInputError for an unusable answer
// (the text stays in the composer).
export function localGuidedTurn(state, message) {
  const text = message.trim();
  const draft = { ...state.structured };
  const asked = [...state.asked];
  const reply = (
    step,
    assistantText,
    { addsDetail = false, suggestions = [] } = {},
  ) => ({
    draft,
    asked,
    adds_detail: addsDetail,
    next: { step, message: assistantText, suggestions },
    understanding: null,
    provenance: LOCAL_PROVENANCE,
  });

  if (
    state.editing === 'description' ||
    ['description', 'needs'].includes(state.step)
  ) {
    if (text.length < 5)
      throw new LocalInputError('اكتب تفاصيل أكتر شوية علشان نفهم احتياجك.');
    draft.has_description = true;
    const count =
      draft.people_count_status === 'stated'
        ? ''
        : extractPeopleCountFromDescription(text);
    if (count) {
      draft.people_count = Number(count);
      draft.people_count_status = 'stated';
    }
    if (
      draft.people_count_status === 'not_mentioned' &&
      !asked.includes('people_count')
    ) {
      asked.push('people_count');
      return reply(
        'people_count',
        'تمام، وصلتني. كام شخص محتاج المساعدة؟ لو مش متأكد، عادي تتخطى السؤال.',
        { addsDetail: true, suggestions: [...PEOPLE_SUGGESTIONS] },
      );
    }
    return reply(
      'center',
      'تمام، وصلتني. فاضل خطوة واحدة: اختار مركز المساعدة اللي يناسبك.',
      { addsDetail: true },
    );
  }

  if (state.step === 'people_count') {
    const parsed = parsePeopleCount(text);
    if (!parsed.valid)
      throw new LocalInputError('اكتب عدد من 1 لـ 500، أو اختار «مش متأكد».');
    draft.people_count = parsed.value ? Number(parsed.value) : null;
    draft.people_count_status = parsed.value ? 'stated' : 'declined';
    return reply(
      'center',
      `${parsed.value ? 'تمام.' : 'مفيش مشكلة، العدد مش ضروري.'} فاضل خطوة واحدة: اختار مركز المساعدة اللي يناسبك.`,
    );
  }

  // At the center choice or the review: keep the extra details.
  draft.has_description = true;
  return reply(state.step, 'تمام، ضفت التفاصيل دي للطلب. راجعها قبل التأكيد.', {
    addsDetail: true,
  });
}

// Starts an edit requested from the review.
export function startEdit(state, field) {
  const prompts = {
    description: 'اكتب وصف احتياجك من جديد.',
    needs: 'نوع المساعدة إيه؟ اختار أو اكتب.',
    people_count: 'كام شخص محتاج المساعدة؟',
    center: 'اختار المركز المناسب.',
  };
  return {
    ...state,
    step: field === 'description' ? 'description' : field,
    editing: field,
    suggestions:
      field === 'people_count'
        ? [...PEOPLE_SUGGESTIONS]
        : field === 'needs'
          ? [...NEED_SUGGESTIONS]
          : [],
    messages: [...state.messages, makeMessage('assistant', prompts[field])],
  };
}

// The text sent to the existing POST /requests (unchanged API):
//
//   [ملخص راجعه المواطن] الاحتياجات: مياه، مأوى | عدد الأشخاص: 5
//   <the citizen's own words, verbatim>
//
// The first line is the summary the citizen reviewed and confirmed. Every
// assessment provider applies it (server/src/modules/ai/reviewed-summary.js,
// ai/reviewed_summary.py): it supersedes retracted needs and corrected
// counts in the free text, which is kept verbatim for staff. Without a
// confirmed need or count, only the citizen's words are sent.
export const SUMMARY_PREFIX = '[ملخص راجعه المواطن]';
export const MAX_REQUEST_TEXT = 5000;

export function submissionTextOf(state) {
  const description = String(state.description ?? '').trim();
  const { need_types: needs, people_count: count } = state.structured;
  const status = state.structured.people_count_status;
  const countKnown = status === 'stated' && count;
  if (!needs.length && !countKnown && status !== 'declined') return description;
  const needText = needs.length
    ? needs.map((need) => NEED_LABELS[need]).join('، ')
    : 'غير محدد';
  return `${SUMMARY_PREFIX} الاحتياجات: ${needText} | عدد الأشخاص: ${countKnown ? count : 'غير محدد'}\n${description}`;
}

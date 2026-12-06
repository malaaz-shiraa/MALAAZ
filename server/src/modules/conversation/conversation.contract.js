import { z } from 'zod';

import { NEED_TYPES } from '../ai/priority-formula.js';

// Conversation provider contract (proposed, pending confirmation by the AI
// team: docs/ai/conversation-contract.md and
// conversation-contract.openapi.json).
//
// The provider only UNDERSTANDS one citizen message in a minimal context.
// It never sees the citizen's earlier messages, location, center, tracking
// code or any identifier, and its output is never trusted for identity,
// ownership, centers, tracking codes, IDs, status or final priority: Express
// merges it into the draft with fixed business rules (conversation.policy.js)
// and the request is created only by the existing POST /requests.

export { NEED_TYPES };
// Questions the assistant can ask. The people count is optional.
export const ASKABLE_FIELDS = Object.freeze([
  'description',
  'needs',
  'people_count',
]);
// Where the citizen is when they type: an open question, the center choice,
// or the review before confirmation.
export const PENDING_FIELDS = Object.freeze([
  ...ASKABLE_FIELDS,
  'center',
  'review',
]);
export const PEOPLE_COUNT_STATUS = Object.freeze([
  'not_mentioned', // never stated
  'stated', // explicitly stated or confirmed by the citizen
  'proposed', // inferred ("عندي طفلين" → 3?), waiting for confirmation
  'declined', // the citizen does not know or prefers not to say
  'conflicting', // two different counts in one message
]);
export const INTENTS = Object.freeze([
  'describe_need',
  'answer',
  'correction',
  'decline',
  'greeting',
  'not_request',
  'question', // a question about MALAZ (answered from approved text)
  'out_of_scope', // unrelated to assistance or MALAZ
  'unclear',
]);
// Questions about MALAZ are answered ONLY with MALAZ's approved texts
// (conversation.policy.js FAQ_ANSWERS); the provider just picks the topic.
export const FAQ_TOPICS = Object.freeze([
  'how_it_works',
  'tracking',
  'privacy',
  'centers',
  'emergency',
  'offline',
  'after_submission',
  'regular_form',
]);

const needList = z
  .array(z.enum(NEED_TYPES))
  .max(NEED_TYPES.length)
  .refine((list) => new Set(list).size === list.length, 'must be unique');
const count = z.number().int().min(1).max(500);
const ratio = z.number().min(0).max(1);
const label = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/);
const version = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,79}$/);

// The structured draft as Express sees it. The free-text description stays
// in the browser; only whether one exists is shared.
export const draftSchema = z
  .object({
    has_description: z.boolean(),
    need_types: needList,
    people_count: count.nullable(),
    people_count_status: z.enum(PEOPLE_COUNT_STATUS),
  })
  .strict()
  .refine(
    (draft) =>
      (draft.people_count !== null) ===
      ['stated', 'proposed'].includes(draft.people_count_status),
    'people_count must be set exactly when stated or proposed',
  );

// Browser → Express: POST /api/v1/conversation/turn
export const turnRequestSchema = z
  .object({
    message: z.string().trim().min(1).max(2000),
    pending_field: z.enum(PENDING_FIELDS).nullable(),
    draft: draftSchema,
    // Questions already asked in this conversation (repeats allowed, so a
    // question is asked at most twice).
    asked: z.array(z.enum(ASKABLE_FIELDS)).max(12),
  })
  .strict();

// Express → provider: the same minimal data, nothing else.
export function providerInputFrom(turn) {
  return {
    message: turn.message,
    context: {
      pending_field: turn.pending_field,
      draft: turn.draft,
      asked: turn.asked,
    },
  };
}

// Provider → Express. Strict: unexpected fields, unsupported need types,
// wrong types or inconsistent values reject the whole answer.
export const providerOutputSchema = z
  .object({
    intent: z.enum(INTENTS),
    need_types: z
      .object({ add: needList, remove: needList })
      .strict()
      .refine(
        (needs) => !needs.add.some((need) => needs.remove.includes(need)),
        'a need cannot be added and removed at once',
      ),
    people_count: z
      .object({
        value: count.nullable(),
        status: z.enum([...PEOPLE_COUNT_STATUS]),
      })
      .strict()
      .refine(
        (people) =>
          (people.value !== null) ===
          ['stated', 'proposed'].includes(people.status),
        'value must be set exactly when stated or proposed',
      ),
    adds_detail: z.boolean(),
    // Danger to life now (bleeding, labour, unconscious…): MALAZ shows its
    // approved emergency advisory. It never changes the workflow.
    is_urgent: z.boolean(),
    faq_topic: z.enum(FAQ_TOPICS).nullable(),
    location_hint: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .nullable()
      .optional()
      .default(null),
    confidence: z.object({ need_types: ratio, people_count: ratio }).strict(),
    next_question: z
      .object({
        field: z.enum(ASKABLE_FIELDS).nullable(),
        text: z.string().trim().min(1).max(300),
      })
      .strict()
      .nullable(),
    suggested_replies: z.array(z.string().trim().min(1).max(40)).max(4),
    provider: label,
    provider_version: version,
    fallback_used: z.boolean(),
  })
  .strict()
  .refine(
    (output) => (output.faq_topic !== null) === (output.intent === 'question'),
    'faq_topic is set exactly when the intent is a question',
  );

// Express → browser.
const suggestionSchema = z
  .object({
    label: z.string().min(1).max(40),
    value: z.string().max(40),
    // "reply" sends the value; "compose" focuses the box for a typed answer.
    kind: z.enum(['reply', 'compose']),
  })
  .strict();

export const turnResponseSchema = z
  .object({
    draft: draftSchema,
    asked: z.array(z.enum(ASKABLE_FIELDS)).max(14),
    adds_detail: z.boolean(),
    next: z
      .object({
        step: z.enum(PENDING_FIELDS),
        message: z.string().min(1).max(500),
        suggestions: z.array(suggestionSchema).max(6),
      })
      .strict(),
    understanding: z
      .object({
        intent: z.enum(INTENTS),
        need_types_added: needList,
        need_types_removed: needList,
        people_count_changed: z.boolean(),
        is_urgent: z.boolean(),
        faq_topic: z.enum(FAQ_TOPICS).nullable(),
        location_hint: z.string().nullable().optional(),
        confidence: z
          .object({ need_types: ratio, people_count: ratio })
          .strict(),
      })
      .strict(),
    recommended_centers: z
      .array(
        z
          .object({
            id: z.string().min(1),
            name: z.string().min(1),
            type: z.enum(['aid_center', 'hospital', 'clinic', 'water_point']),
            governorate: z.string(),
            city: z.string(),
            latitude: z.number().optional(),
            longitude: z.number().optional(),
            verificationStatus: z
              .enum(['verified', 'awaiting_verification'])
              .optional(),
            supportedNeedTypes: z.array(z.enum(NEED_TYPES)).optional(),
            operationalStatus: z.string(),
            organization: z
              .object({ id: z.string(), name: z.string() })
              .nullable()
              .optional(),
          })
          .strict(),
      )
      .max(5)
      .optional(),
    provenance: z
      .object({
        provider: z.string().max(80),
        provider_version: z.string().max(80),
        mode: z.enum(['mock', 'remote', 'fallback']),
      })
      .strict(),
  })
  .strict();

import { recommendEligibleCenters } from './center-recommendations.js';
import {
  ASKABLE_FIELDS,
  providerInputFrom,
  providerOutputSchema,
  turnResponseSchema,
} from './conversation.contract.js';
import { composeReply, decideNext, mergeTurn } from './conversation.policy.js';
import { createMockConversationProvider } from './providers/mock-conversation.provider.js';

// Conversation orchestrator. One citizen message in, the updated structured
// draft and the next question out. Stateless: nothing is stored, and the
// message is never logged. It never creates requests.
//
// The provider's answer is untrusted: it is validated against the strict
// contract; a timeout, an error or an invalid answer falls back to the
// local deterministic provider (provenance "fallback"), and only an error
// code is logged.

function withTimeout(promise, timeoutMs) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(
        () =>
          reject(Object.assign(new Error('timeout'), { code: 'AI_TIMEOUT' })),
        timeoutMs,
      );
    }),
  ]).finally(() => clearTimeout(timer));
}

export function createConversationService({
  provider = createMockConversationProvider(),
  fallback = createMockConversationProvider(),
  timeoutMs = 19_750,
  logger,
  assignmentLocationsService,
} = {}) {
  async function understand(input) {
    try {
      const raw = await withTimeout(
        Promise.resolve().then(() => provider.understand(input)),
        timeoutMs,
      );
      const parsed = providerOutputSchema.safeParse(raw);
      if (parsed.success)
        return { output: parsed.data, mode: provider.mode ?? 'mock' };
      logger?.warn(
        { code: 'AI_INVALID_OUTPUT' },
        'conversation provider output rejected; using fallback',
      );
    } catch (error) {
      logger?.warn(
        { code: error?.code ?? 'AI_PROVIDER_ERROR' },
        'conversation provider failed; using fallback',
      );
    }
    return {
      output: providerOutputSchema.parse(fallback.understand(input)),
      mode: 'fallback',
    };
  }

  return {
    mode: provider.mode ?? 'mock',

    async turn(turn) {
      const { output, mode } = await understand(providerInputFrom(turn));
      const { draft, changes } = mergeTurn(turn, output);
      const step = decideNext(draft, turn.asked, turn.pending_field, output);
      // Answering a question about MALAZ is not asking the citizen again.
      const sideTrack = ['question', 'out_of_scope'].includes(output.intent);
      const asked =
        ASKABLE_FIELDS.includes(step) && !sideTrack
          ? [...turn.asked, step].slice(-14)
          : turn.asked;
      const locationHint = output.location_hint ?? null;
      const recommendedCenters = assignmentLocationsService
        ? await recommendEligibleCenters(assignmentLocationsService, {
            needTypes: draft.need_types,
            locationHint,
            limit: 5,
          }).catch(() => [])
        : null;
      const reply = composeReply({
        step,
        draft,
        output,
        changes,
        pending: turn.pending_field,
        asked: turn.asked,
      });
      if (
        step === 'center' &&
        Array.isArray(recommendedCenters) &&
        !['question', 'out_of_scope'].includes(output.intent)
      ) {
        if (recommendedCenters.length > 0) {
          const preview = recommendedCenters
            .slice(0, 3)
            .map(
              (center) =>
                `${center.name} (${center.city || center.governorate})`,
            )
            .join('، ');
          reply.message = `${reply.message} أقرب الاختيارات المناسبة من البيانات: ${preview}.`;
        } else if (draft.need_types.length > 0) {
          reply.message =
            'حاليًا لا يوجد مركز مساعدة مُتحقق منه متاح لنوع المساعدة المطلوب. تقدر ترسل طلبك الآن لفريق ملاذ للمراجعة والتنسيق اليدوي.';
        }
      }
      return turnResponseSchema.parse({
        draft,
        asked,
        adds_detail: output.adds_detail,
        next: { step, ...reply },
        understanding: {
          intent: output.intent,
          need_types_added: changes.needsAdded,
          need_types_removed: changes.needsRemoved,
          people_count_changed: changes.countChanged,
          is_urgent: output.is_urgent,
          faq_topic: output.faq_topic,
          location_hint: locationHint,
          confidence: output.confidence,
        },
        ...(recommendedCenters
          ? { recommended_centers: recommendedCenters }
          : {}),
        provenance: {
          provider: output.provider,
          provider_version: output.provider_version,
          mode,
        },
      });
    },
  };
}

import { z } from 'zod';

import { createAiService } from './ai.service.js';
import { createMockClassificationProvider } from './providers/mock-classification.provider.js';
import { createMockPriorityProvider } from './providers/mock-priority.provider.js';

const deterministicFallback = () =>
  createAiService({
    classificationProvider: createMockClassificationProvider(),
    priorityProvider: createMockPriorityProvider(),
  });

// Wraps a real AI provider so a slow, failing or misbehaving model never
// blocks or corrupts a citizen submission:
// - a time limit per assessment (default 19.75 s);
// - the output is checked against the AI contract (docs/ai/integration.md);
// - on timeout, error or invalid output, the deterministic stand-in answers
//   instead. Its provenance (providerMode "mock") is stored, so staff always
//   see which system produced a suggestion.
// Only the failure reason is logged, never the request text.

const NEED_TYPES = ['food', 'medical', 'water', 'shelter', 'other'];
const provenance = {
  provider: z.string().trim().min(1).max(100),
  providerVersion: z.string().trim().min(1).max(40),
  providerMode: z.enum(['mock', 'production']),
};
export const assessmentSchema = z.object({
  classification: z.object({
    needType: z.enum(NEED_TYPES),
    peopleCount: z.number().int().min(1).max(500).nullable(),
    // Advisory indicators; strict booleans, never coerced from strings.
    isVulnerable: z.boolean().optional(),
    isUrgent: z.boolean().optional(),
    isRequest: z.boolean().optional(),
    ...provenance,
  }),
  priority: z.object({
    priorityScore: z.number().int().min(0).max(100),
    priorityReason: z.string().trim().min(1).max(1000),
    ...provenance,
  }),
});

function withTimeout(promise, timeoutMs) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_resolve, reject) => {
      timer = setTimeout(
        () =>
          reject(
            Object.assign(new Error('AI provider timed out'), {
              code: 'AI_TIMEOUT',
            }),
          ),
        timeoutMs,
      );
    }),
  ]).finally(() => clearTimeout(timer));
}

export function createResilientAiService({
  primary,
  fallback = deterministicFallback(),
  timeoutMs = 19_750,
  logger,
} = {}) {
  if (!primary) return fallback;
  return {
    async assessRequest(text) {
      try {
        const result = await withTimeout(
          Promise.resolve().then(() => primary.assessRequest(text)),
          timeoutMs,
        );
        const parsed = assessmentSchema.safeParse(result);
        if (parsed.success) return parsed.data;
        logger?.warn(
          { code: 'AI_INVALID_OUTPUT' },
          'AI provider output rejected; using fallback',
        );
      } catch (error) {
        logger?.warn(
          { code: error.code ?? 'AI_PROVIDER_ERROR' },
          'AI provider failed; using fallback',
        );
      }
      return fallback.assessRequest(text);
    },
    assessPriority(input) {
      return (primary.assessPriority ?? fallback.assessPriority)(input);
    },
  };
}

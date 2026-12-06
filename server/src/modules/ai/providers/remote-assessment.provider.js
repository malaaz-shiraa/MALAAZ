import { z } from 'zod';

import { computePriority, NEED_TYPES } from '../priority-formula.js';
import {
  AiProviderError,
  createRemoteJsonClient,
  MAX_RESPONSE_BYTES,
} from '../remote-json-client.js';

// Client for the AI team's assessment-only service (proposed contract,
// pending confirmation: docs/ai/assessment-contract.openapi.json).
//
// Express stays the system of record: the service only assesses text. It
// never creates requests, generates tracking codes or chooses centers.
//
// Everything received is untrusted input:
// - the total deadline aborts the HTTP request itself;
// - redirects are refused;
// - only a 200 JSON response of at most MAX_RESPONSE_BYTES is read;
// - the body is validated against a strict schema (booleans are never
//   coerced, unknown need types are rejected);
// - the score must equal the agreed formula applied to the returned fields;
// - provenance is decided here, not by the remote label.
// Errors carry a code and never the request text, the response body or the
// API key.

export { AiProviderError, MAX_RESPONSE_BYTES };

// Remote provider labels accepted for a genuine model assessment. Anything
// else must declare fallback_used: true, or the response is rejected.
const MODEL_PROVIDERS = new Set(['gemini']);

const responseSchema = z.object({
  need_type: z.enum(NEED_TYPES),
  people_count: z.number().int().min(1).max(500).nullable(),
  is_vulnerable: z.boolean(),
  is_urgent: z.boolean(),
  is_request: z.boolean(),
  priority_score: z.number().int().min(0).max(100),
  priority_reason: z.string().trim().min(1).max(1000),
  provider: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/),
  provider_version: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,79}$/),
  fallback_used: z.boolean(),
});

export function createRemoteAssessmentProvider({
  baseUrl,
  assessPath = '/v1/assess',
  healthPath = '/health',
  apiKey,
  timeoutMs = 19_500,
  fetchImpl = globalThis.fetch,
}) {
  const client = createRemoteJsonClient({
    baseUrl,
    apiKey,
    timeoutMs,
    fetchImpl,
  });

  return {
    mode: 'remote',

    async assessRequest(text) {
      // Minimum input: the text only. No tracking code, location, center,
      // staff identity, session or database identifier is ever sent.
      const body = await client.postJson(assessPath, {
        text,
        people_count: null,
        days_waiting: 0,
      });
      const parsed = responseSchema.safeParse(body);
      if (!parsed.success) throw new AiProviderError('AI_INVALID_OUTPUT');
      const result = parsed.data;

      // Provenance: a model result must say so explicitly; anything the
      // service marks as fallback is recorded as its keyword fallback.
      if (!result.fallback_used && !MODEL_PROVIDERS.has(result.provider))
        throw new AiProviderError('AI_UNTRUSTED_PROVENANCE');
      const provenance = {
        provider: result.fallback_used
          ? 'malaz_ai_service:keyword_fallback'
          : `malaz_ai_service:${result.provider}`,
        providerVersion: result.provider_version,
        providerMode: 'production',
      };

      // The agreed formula is deterministic: the score must match it. The
      // canonical reason is stored, so indicators can be read back reliably.
      const expected = computePriority({
        needType: result.need_type,
        peopleCount: result.people_count,
        isVulnerable: result.is_vulnerable,
        isUrgent: result.is_urgent,
        isRequest: result.is_request,
        daysWaiting: 0,
      });
      if (expected.priorityScore !== result.priority_score)
        throw new AiProviderError('AI_CONTRACT_MISMATCH');

      return {
        classification: {
          needType: result.need_type,
          peopleCount: result.people_count,
          isVulnerable: result.is_vulnerable,
          isUrgent: result.is_urgent,
          isRequest: result.is_request,
          ...provenance,
        },
        priority: { ...expected, ...provenance },
      };
    },

    // Reachability for operators (no request text involved).
    health: () => client.health(healthPath),
  };
}

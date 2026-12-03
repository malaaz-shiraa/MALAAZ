import { createAiService } from './ai.service.js';
import { createMockClassificationProvider } from './providers/mock-classification.provider.js';
import { createMockPriorityProvider } from './providers/mock-priority.provider.js';
import { createRemoteAssessmentProvider } from './providers/remote-assessment.provider.js';
import { createResilientAiService } from './resilient-ai.service.js';
import { applyReviewedSummary } from './reviewed-summary.js';

export function createDefaultAiService() {
  return createAiService({
    classificationProvider: createMockClassificationProvider(),
    priorityProvider: createMockPriorityProvider(),
  });
}

export { createAiRouter } from './ai.routes.js';
export { createResilientAiService } from './resilient-ai.service.js';

// The service the application uses, chosen by validated configuration
// (config/env.js). "mock" (default): the local deterministic provider.
// "remote": the AI team's assessment service, wrapped so that a timeout,
// error or invalid answer falls back to the local provider, recorded with
// honest provenance. The remote adapter aborts its own HTTP request first;
// the wrapper's deadline is a little longer, as a safety net.
// Every provider's answer honours the summary the citizen reviewed in the
// assistant (reviewed-summary.js): confirmed needs and count supersede
// retracted or corrected statements in the free text.
function withReviewedSummary(service) {
  return {
    ...service,
    async assessRequest(text) {
      return applyReviewedSummary(text, await service.assessRequest(text));
    },
  };
}

export function createConfiguredAiService(options = {}) {
  return withReviewedSummary(createProviderService(options));
}

function createProviderService({ config, logger, fetchImpl } = {}) {
  if (config?.AI_PROVIDER !== 'remote') {
    const local = createDefaultAiService();
    return {
      ...local,
      mode: 'mock',
      local,
      health: async () => ({ mode: 'mock' }),
    };
  }
  const remote = createRemoteAssessmentProvider({
    baseUrl: config.AI_REMOTE_BASE_URL,
    assessPath: config.AI_REMOTE_ASSESS_PATH,
    healthPath: config.AI_REMOTE_HEALTH_PATH,
    apiKey: config.AI_REMOTE_API_KEY,
    timeoutMs: config.AI_REMOTE_TIMEOUT_MS,
    fetchImpl,
  });
  const service = createResilientAiService({
    primary: remote,
    timeoutMs: config.AI_REMOTE_TIMEOUT_MS + 250,
    logger,
  });
  return {
    ...service,
    mode: 'remote',
    // Staff test endpoints (/ai/classify, /ai/priority) use the local rules,
    // so ad-hoc staff text is never sent to the remote service.
    local: createDefaultAiService(),
    health: async () => ({ mode: 'remote', ...(await remote.health()) }),
  };
}

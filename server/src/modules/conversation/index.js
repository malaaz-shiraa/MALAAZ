import { createConversationService } from './conversation.service.js';
import { createMockConversationProvider } from './providers/mock-conversation.provider.js';
import { createRemoteConversationProvider } from './providers/remote-conversation.provider.js';

export { createConversationRouter } from './conversation.routes.js';
export { createConversationService };

// Chosen by validated configuration (config/env.js), independently of the
// assessment provider. "mock" (default): local deterministic understanding,
// nothing leaves MALAZ. "remote": the future conversation service, with the
// local provider as fallback. The adapter aborts its own HTTP request; the
// orchestrator's deadline is a little longer, as a safety net.
export function createConfiguredConversationService({
  config,
  logger,
  fetchImpl,
  assignmentLocationsService,
} = {}) {
  if (config?.CONVERSATION_AI_PROVIDER !== 'remote')
    return createConversationService({
      provider: createMockConversationProvider(),
      logger,
      assignmentLocationsService,
    });
  return createConversationService({
    provider: createRemoteConversationProvider({
      baseUrl: config.CONVERSATION_AI_REMOTE_BASE_URL,
      turnPath: config.CONVERSATION_AI_REMOTE_TURN_PATH,
      healthPath: config.CONVERSATION_AI_REMOTE_HEALTH_PATH,
      apiKey: config.CONVERSATION_AI_REMOTE_API_KEY,
      timeoutMs: config.CONVERSATION_AI_REMOTE_TIMEOUT_MS,
      fetchImpl,
    }),
    timeoutMs: config.CONVERSATION_AI_REMOTE_TIMEOUT_MS + 250,
    logger,
    assignmentLocationsService,
  });
}

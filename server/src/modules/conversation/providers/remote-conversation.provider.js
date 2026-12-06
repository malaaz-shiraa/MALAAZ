import { createRemoteJsonClient } from '../../ai/remote-json-client.js';

// Client for a future conversation service (proposed contract, pending
// confirmation: docs/ai/conversation-contract.md). It sends exactly the
// provider input built by providerInputFrom(): the latest citizen message
// and the structured draft context. Never earlier messages, the full
// description, location, center, tracking code, IDs, identity or session.
//
// The answer is returned untouched; the orchestrator validates it against
// the strict contract and falls back to the local provider on any problem.
export function createRemoteConversationProvider({
  baseUrl,
  turnPath = '/v1/conversation/turn',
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
    understand: (input) => client.postJson(turnPath, input),
    health: () => client.health(healthPath),
  };
}

import { createAiService } from './ai.service.js';
import { createMockClassificationProvider } from './providers/mock-classification.provider.js';
import { createMockPriorityProvider } from './providers/mock-priority.provider.js';

export function createDefaultAiService() {
  return createAiService({
    classificationProvider: createMockClassificationProvider(),
    priorityProvider: createMockPriorityProvider(),
  });
}

export { createAiRouter } from './ai.routes.js';
export { createResilientAiService } from './resilient-ai.service.js';

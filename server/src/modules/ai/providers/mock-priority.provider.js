import { computePriority } from '../priority-formula.js';

// Deterministic priority suggestion (AI 2). Version 4 uses the agreed formula
// shared with the AI team (../priority-formula.js), which reproduces every
// seed score and reason. At submission a request has waited 0 days. The
// score is a suggestion for staff, never a decision.
export function createMockPriorityProvider() {
  return {
    metadata: {
      provider: 'malaz_deterministic_mock',
      providerVersion: '4',
      providerMode: 'mock',
    },
    assess({
      needType,
      peopleCount = null,
      isVulnerable = false,
      isUrgent = false,
      isRequest = true,
      daysWaiting = 0,
    }) {
      return computePriority({
        needType,
        peopleCount,
        isVulnerable,
        isUrgent,
        isRequest,
        daysWaiting,
      });
    },
  };
}

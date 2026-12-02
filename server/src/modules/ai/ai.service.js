export function createAiService({ classificationProvider, priorityProvider }) {
  return {
    assessRequest(text) {
      const classification = classificationProvider.classify(text);
      // Waiting days are 0 at submission (see docs/ai/integration.md).
      const priority = priorityProvider.assess({
        ...classification,
        daysWaiting: 0,
      });
      return {
        classification: {
          ...classification,
          ...classificationProvider.metadata,
        },
        priority: { ...priority, ...priorityProvider.metadata },
      };
    },
    // AI 2 on its own, from already extracted factors (staff test endpoint).
    assessPriority(factors) {
      return {
        ...priorityProvider.assess(factors),
        ...priorityProvider.metadata,
      };
    },
  };
}

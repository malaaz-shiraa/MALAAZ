export function createAiService({ classificationProvider, priorityProvider }) {
  return {
    assessRequest(text) {
      const classification = classificationProvider.classify(text);
      const priority = priorityProvider.assess(classification);
      return {
        classification: {
          ...classification,
          ...classificationProvider.metadata,
        },
        priority: { ...priority, ...priorityProvider.metadata },
      };
    },
  };
}

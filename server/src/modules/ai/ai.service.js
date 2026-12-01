export function createAiService({ classificationProvider, priorityProvider }) {
  return {
    assessRequest(text) {
      const classification = classificationProvider.classify(text);
      const priority = priorityProvider.assess({ ...classification, text });
      return {
        classification: {
          ...classification,
          ...classificationProvider.metadata,
        },
        priority: { ...priority, ...priorityProvider.metadata },
      };
    },
    // AI 2 on its own, for an already classified request.
    assessPriority({ needType, peopleCount = null, text = '' }) {
      return {
        ...priorityProvider.assess({ needType, peopleCount, text }),
        ...priorityProvider.metadata,
      };
    },
  };
}

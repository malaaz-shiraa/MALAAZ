function centerSummary(center) {
  return {
    id: center.id,
    name: center.name,
    city: center.city,
    governorate: center.governorate,
    operationalStatus: center.operationalStatus,
  };
}

function effectivePriority(request) {
  const latestOverride = request.priorityOverrides?.[0];
  return latestOverride
    ? { score: latestOverride.newScore, source: 'staff_override' }
    : { score: request.aiPriorityScore, source: 'ai_recommendation' };
}

export function toRequestListDto(request) {
  return {
    id: request.id,
    status: request.status,
    needType: request.aiNeedType,
    peopleCount: request.aiPeopleCount,
    priority: effectivePriority(request),
    center: centerSummary(request.center),
    createdAt: request.createdAt.toISOString(),
    updatedAt: request.updatedAt.toISOString(),
  };
}

export function toRequestDetailDto(request) {
  return {
    ...toRequestListDto(request),
    requestText: request.requestText,
    priorityReason: request.aiPriorityReason,
    sourceGovernorate: request.sourceGovernorate,
  };
}

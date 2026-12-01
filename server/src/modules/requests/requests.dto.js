function centerSummary(center) {
  return {
    id: center.id,
    name: center.name,
    city: center.city,
    governorate: center.governorate,
    operationalStatus: center.operationalStatus,
    organization: center.organization ?? null,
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
    priorityReason: request.aiPriorityReason ?? null,
    center: centerSummary(request.center),
    createdAt: request.createdAt.toISOString(),
    updatedAt: request.updatedAt.toISOString(),
  };
}

export function toRequestDetailDto(request) {
  return {
    ...toRequestListDto(request),
    requestText: request.requestText,
    sourceGovernorate: request.sourceGovernorate,
    statusHistory: (request.statusHistory ?? []).map((entry) => ({
      id: entry.id,
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      reason: entry.reason,
      actorType: entry.actorType,
      staff: entry.changedByStaff,
      createdAt: entry.createdAt.toISOString(),
    })),
    assignmentHistory: (request.assignmentHistory ?? []).map((entry) => ({
      id: entry.id,
      previousCenter: entry.previousCenter,
      newCenter: entry.newCenter,
      staff: entry.staffUser,
      reason: entry.reason,
      createdAt: entry.createdAt.toISOString(),
    })),
    priorityOverrides: (request.priorityOverrides ?? []).map((entry) => ({
      id: entry.id,
      previousScore: entry.previousScore,
      newScore: entry.newScore,
      reason: entry.reason,
      staff: entry.staffUser,
      createdAt: entry.createdAt.toISOString(),
    })),
    aiAssessments: (request.aiAssessments ?? []).map((entry) => ({
      id: entry.id,
      kind: entry.assessmentKind,
      provider: entry.provider,
      providerVersion: entry.providerVersion ?? null,
      providerMode: entry.providerMode,
      needType: entry.needType,
      peopleCount: entry.peopleCount,
      priorityScore: entry.priorityScore,
      priorityReason: entry.priorityReason,
      createdAt: entry.createdAt.toISOString(),
    })),
  };
}

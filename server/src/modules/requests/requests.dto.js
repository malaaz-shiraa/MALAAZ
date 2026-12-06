// EGP amount (Prisma Decimal) as a number; null when not recorded.
const money = (value) =>
  value === null || value === undefined ? null : Number(value);

// null: the request is pending triage (no center yet).
function centerSummary(center) {
  if (!center) return null;
  return {
    id: center.id,
    name: center.name,
    city: center.city,
    governorate: center.governorate,
    type: center.centerType ?? null,
    verificationStatus: center.verificationStatus ?? null,
    supportedNeedTypes: center.supportedNeedTypes ?? [],
    operationalStatus: center.operationalStatus,
    isDemonstration: center.isDemonstration ?? false,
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
  const effectiveOrg =
    request.assignedOrganization ?? request.center?.organization ?? null;
  return {
    id: request.id,
    status: request.status,
    needType: request.aiNeedType,
    peopleCount: request.aiPeopleCount,
    priority: effectivePriority(request),
    priorityReason: request.aiPriorityReason ?? null,
    amountSpent: money(request.amountSpent),
    center: centerSummary(request.center),
    assignedOrganization: request.assignedOrganization ?? null,
    responsibleOrganization: effectiveOrg,
    pendingTriage: !request.center,
    pendingOrganizationAssignment: !effectiveOrg,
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
      amountSpent: money(entry.amountSpent),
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
    organizationAssignmentHistory: (
      request.organizationAssignmentHistory ?? []
    ).map((entry) => ({
      id: entry.id,
      previousOrganization: entry.previousOrganization,
      newOrganization: entry.newOrganization,
      actorType: entry.actorType,
      staff: entry.changedByStaff,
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

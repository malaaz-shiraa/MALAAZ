import crypto from 'node:crypto';
import { Prisma } from '../../generated/prisma/index.js';

const requestSelect = {
  id: true,
  centerId: true,
  requestText: true,
  sourceGovernorate: true,
  status: true,
  aiNeedType: true,
  aiPeopleCount: true,
  aiPriorityScore: true,
  aiPriorityReason: true,
  amountSpent: true,
  createdAt: true,
  updatedAt: true,
  center: {
    select: {
      id: true,
      name: true,
      city: true,
      governorate: true,
      operationalStatus: true,
      isDemonstration: true,
      organization: { select: { id: true, name: true } },
    },
  },
  priorityOverrides: {
    select: { newScore: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 1,
  },
};

const requestDetailSelect = {
  ...requestSelect,
  statusHistory: {
    select: {
      id: true,
      fromStatus: true,
      toStatus: true,
      reason: true,
      actorType: true,
      amountSpent: true,
      createdAt: true,
      changedByStaff: { select: { id: true, displayName: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
  assignmentHistory: {
    select: {
      id: true,
      reason: true,
      createdAt: true,
      previousCenter: { select: { id: true, name: true } },
      newCenter: { select: { id: true, name: true } },
      staffUser: { select: { id: true, displayName: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
  priorityOverrides: {
    select: {
      id: true,
      previousScore: true,
      newScore: true,
      reason: true,
      createdAt: true,
      staffUser: { select: { id: true, displayName: true } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  },
  aiAssessments: {
    select: {
      id: true,
      assessmentKind: true,
      provider: true,
      providerVersion: true,
      providerMode: true,
      needType: true,
      peopleCount: true,
      priorityScore: true,
      priorityReason: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'asc' },
  },
};

// Organization scope for single-request lookups. Derived only from the
// authenticated session; fails closed when no scope is supplied.
export function requestScopeWhere(scope) {
  if (!scope) throw new Error('request lookups require an authorization scope');
  if (scope.platformAdmin) return { deletedAt: null };
  return {
    deletedAt: null,
    center: { organizationId: { in: scope.organizationIds ?? [] } },
  };
}

// Organization staff only ever see requests at centers their organizations
// own; a pending-triage request (no center) is visible to platform
// administrators only.
function buildWhere(filters, scope) {
  const where = { deletedAt: null };
  if (!scope.platformAdmin)
    where.center = { organizationId: { in: scope.organizationIds } };
  if (filters.status) where.status = filters.status;
  if (filters.needType) where.aiNeedType = filters.needType;
  if (filters.centerId) where.centerId = filters.centerId;
  else if (filters.pendingTriage !== undefined)
    where.centerId = filters.pendingTriage ? null : { not: null };
  if (filters.search) where.id = filters.search;
  if (filters.createdFrom || filters.createdTo) {
    where.createdAt = {};
    if (filters.createdFrom)
      where.createdAt.gte = new Date(filters.createdFrom);
    if (filters.createdTo) where.createdAt.lte = new Date(filters.createdTo);
  }
  return where;
}

function priorityConditions(filters, scope) {
  const conditions = [Prisma.sql`ar.deleted_at IS NULL`];
  if (!scope.platformAdmin) {
    if (scope.organizationIds.length === 0) {
      conditions.push(Prisma.sql`FALSE`);
    } else {
      conditions.push(
        Prisma.sql`c.organization_id IN (${Prisma.join(scope.organizationIds.map((id) => Prisma.sql`${id}::uuid`))})`,
      );
    }
  }
  if (filters.search)
    conditions.push(Prisma.sql`ar.id = ${filters.search}::uuid`);
  if (filters.status)
    conditions.push(Prisma.sql`ar.status = ${filters.status}::request_status`);
  if (filters.needType)
    conditions.push(
      Prisma.sql`ar.ai_need_type = ${filters.needType}::need_type`,
    );
  if (filters.centerId)
    conditions.push(Prisma.sql`ar.center_id = ${filters.centerId}::uuid`);
  else if (filters.pendingTriage !== undefined)
    conditions.push(
      filters.pendingTriage
        ? Prisma.sql`ar.center_id IS NULL`
        : Prisma.sql`ar.center_id IS NOT NULL`,
    );
  if (filters.createdFrom)
    conditions.push(
      Prisma.sql`ar.created_at >= ${new Date(filters.createdFrom)}`,
    );
  if (filters.createdTo)
    conditions.push(
      Prisma.sql`ar.created_at <= ${new Date(filters.createdTo)}`,
    );
  return conditions.length
    ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`
    : Prisma.empty;
}

function methods(client) {
  return {
    async list(filters, scope) {
      const where = buildWhere(filters, scope);
      const skip = (filters.page - 1) * filters.pageSize;
      const total = await client.assistanceRequest.count({ where });
      let rows;

      if (filters.prioritySort) {
        const whereSql = priorityConditions(filters, scope);
        const direction =
          filters.prioritySort === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
        const orderedIds = await client.$queryRaw(Prisma.sql`
          SELECT ar.id
          FROM assistance_requests ar
          LEFT JOIN centers c ON c.id = ar.center_id
          LEFT JOIN LATERAL (
            SELECT new_score
            FROM request_priority_overrides
            WHERE request_id = ar.id
            ORDER BY created_at DESC, id DESC
            LIMIT 1
          ) latest_override ON true
          ${whereSql}
          ORDER BY COALESCE(latest_override.new_score, ar.ai_priority_score) ${direction} NULLS LAST,
                   ar.created_at DESC,
                   ar.id ASC
          LIMIT ${filters.pageSize} OFFSET ${skip}
        `);
        const ids = orderedIds.map(({ id }) => id);
        const unordered = ids.length
          ? await client.assistanceRequest.findMany({
              where: { id: { in: ids } },
              select: requestSelect,
            })
          : [];
        const byId = new Map(unordered.map((row) => [row.id, row]));
        rows = ids.map((id) => byId.get(id));
      } else {
        rows = await client.assistanceRequest.findMany({
          where,
          select: requestSelect,
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          skip,
          take: filters.pageSize,
        });
      }
      return { rows, total };
    },

    findById(id, scope) {
      return client.assistanceRequest.findFirst({
        where: { id, ...requestScopeWhere(scope) },
        select: requestDetailSelect,
      });
    },

    // Scoped like findById: a request outside the caller's organizations is
    // indistinguishable from a missing one (both resolve to null -> 404).
    findMutationState(id, scope) {
      return client.assistanceRequest.findFirst({
        where: { id, ...requestScopeWhere(scope) },
        select: {
          id: true,
          status: true,
          centerId: true,
          center: { select: { organizationId: true } },
          aiPriorityScore: true,
          priorityOverrides: {
            select: { newScore: true },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 1,
          },
        },
      });
    },

    findActiveStaff(id) {
      return client.staffUser.findFirst({
        where: { id, isActive: true },
        select: { id: true },
      });
    },

    // Operational routing targets. The platform owner has approved the
    // complete existing location dataset for staff assignment. Real-world
    // operational status is returned for display, not used as an eligibility
    // flag; organization scope is still enforced for non-platform staff.
    listEligibleCenters(organizationId) {
      return client.center.findMany({
        where: {
          ...(organizationId === undefined ? {} : { organizationId }),
        },
        select: {
          id: true,
          name: true,
          centerType: true,
          city: true,
          governorate: true,
          operationalStatus: true,
          statusNote: true,
          isDemonstration: true,
          organizationId: true,
        },
        orderBy: [
          { governorate: 'asc' },
          { centerType: 'asc' },
          { city: 'asc' },
          { name: 'asc' },
        ],
      });
    },

    findAssignmentLocation(id) {
      return client.center.findUnique({
        where: { id },
        select: { id: true, organizationId: true },
      });
    },

    // Citizen-side direct selection keeps its existing public safety policy.
    findEligibleCenter(id) {
      return client.center.findFirst({
        where: {
          id,
          centerType: 'aid_center',
          operationalStatus: 'active',
          isDemonstration: false,
        },
        select: { id: true, organizationId: true },
      });
    },

    findIdempotencyRecord(keyDigest) {
      return client.idempotencyRecord.findUnique({
        where: { keyDigest },
        select: {
          keyVersion: true,
          payloadFingerprint: true,
          trackingDerivationKeyVersion: true,
          expiresAt: true,
          request: {
            select: {
              id: true,
              centerId: true,
              status: true,
              createdAt: true,
              aiPriorityReason: true,
              trackingCodeDigest: true,
              trackingCodeVersion: true,
              trackingHmacKeyVersion: true,
            },
          },
        },
      });
    },

    findRequestByTrackingDigest(trackingCodeDigest) {
      return client.assistanceRequest.findUnique({
        where: { trackingCodeDigest },
        select: { id: true },
      });
    },

    // updated_at is set by Prisma (@updatedAt) on every status change.
    updateStatusIfCurrent(id, currentStatus, nextStatus, { amountSpent } = {}) {
      return client.assistanceRequest.updateMany({
        where: { id, status: currentStatus },
        data: {
          status: nextStatus,
          ...(amountSpent === undefined ? {} : { amountSpent }),
        },
      });
    },

    createStatusHistory(data) {
      return client.requestStatusHistory.create({ data });
    },

    updateCenterIfCurrent(id, previousCenterId, newCenterId) {
      return client.assistanceRequest.updateMany({
        where: { id, centerId: previousCenterId },
        data: { centerId: newCenterId },
      });
    },

    createAssignmentHistory(data) {
      return client.requestAssignmentHistory.create({ data });
    },

    createPriorityOverride(data) {
      return client.requestPriorityOverride.create({ data });
    },

    createPublicRequest(data) {
      return client.assistanceRequest.create({
        data,
        select: {
          id: true,
          status: true,
          createdAt: true,
          aiPriorityReason: true,
        },
      });
    },

    createAiAssessments(data) {
      return client.aiAssessment.createMany({ data });
    },

    createIdempotencyRecord(data) {
      return client.idempotencyRecord.create({ data });
    },

    async securelyDeleteRequest(id, actorStaffId) {
      const request = await client.assistanceRequest.findFirst({
        where: { id, deletedAt: null },
        select: { id: true, amountSpent: true },
      });
      if (!request) return null;
      await client.idempotencyRecord.deleteMany({ where: { requestId: id } });
      await client.requestStatusHistory.updateMany({
        where: { requestId: id },
        data: { reason: null },
      });
      await client.requestAssignmentHistory.updateMany({
        where: { requestId: id },
        data: { reason: '[redacted]' },
      });
      await client.requestPriorityOverride.updateMany({
        where: { requestId: id },
        data: { reason: '[redacted]' },
      });
      await client.assistanceRequest.update({
        where: { id },
        data: {
          requestText: '[deleted]',
          sourceGovernorate: null,
          trackingCodeDigest: crypto.randomBytes(32),
          deletedAt: new Date(),
          deletedByStaffId: actorStaffId,
        },
      });
      await client.administrativeAuditLog.create({
        data: {
          actorStaffId,
          action: 'request_deleted',
          targetType: 'assistance_request',
          targetId: id,
          metadata: { retainedFinancialRecord: request.amountSpent !== null },
        },
      });
      return { id, retainedFinancialRecord: request.amountSpent !== null };
    },

    deleteIdempotencyRecordsBefore(cutoff) {
      return client.idempotencyRecord.deleteMany({
        where: { createdAt: { lt: cutoff } },
      });
    },
  };
}

export function createRequestsRepository(prismaClient) {
  const repository = methods(prismaClient);
  repository.transaction = (operation) =>
    prismaClient.$transaction(
      (transaction) => operation(methods(transaction)),
      { isolationLevel: 'Serializable' },
    );
  return repository;
}

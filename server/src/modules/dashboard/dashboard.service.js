const DAILY_WINDOW_DAYS = 14;

function dailyCounts(prisma, scope) {
  // Calendar days in Cairo, matching the crisis region in the dataset.
  return scope.platformAdmin
    ? prisma.$queryRaw`
        SELECT to_char(date_trunc('day', r.created_at AT TIME ZONE 'Africa/Cairo'), 'YYYY-MM-DD') AS day,
               count(*)::int AS count
        FROM assistance_requests r
        WHERE r.created_at >= now() - make_interval(days => ${DAILY_WINDOW_DAYS})
        GROUP BY 1 ORDER BY 1`
    : prisma.$queryRaw`
        SELECT to_char(date_trunc('day', r.created_at AT TIME ZONE 'Africa/Cairo'), 'YYYY-MM-DD') AS day,
               count(*)::int AS count
        FROM assistance_requests r
        LEFT JOIN centers c ON c.id = r.center_id
        WHERE r.created_at >= now() - make_interval(days => ${DAILY_WINDOW_DAYS})
          AND r.deleted_at IS NULL
          AND (r.assigned_organization_id = ANY(${scope.organizationIds}::uuid[])
               OR (r.assigned_organization_id IS NULL AND c.organization_id = ANY(${scope.organizationIds}::uuid[])))
        GROUP BY 1 ORDER BY 1`;
}

// Region is taken from the assigned center: citizen submissions carry no
// location by design, so the request's own governorate is often empty.
function governorateCounts(prisma, scope) {
  return scope.platformAdmin
    ? prisma.$queryRaw`
        SELECT c.governorate, count(*)::int AS count
        FROM assistance_requests r
        LEFT JOIN centers c ON c.id = r.center_id
        GROUP BY 1 ORDER BY 2 DESC`
    : prisma.$queryRaw`
        SELECT c.governorate, count(*)::int AS count
        FROM assistance_requests r
        LEFT JOIN centers c ON c.id = r.center_id
        WHERE r.deleted_at IS NULL
          AND (r.assigned_organization_id = ANY(${scope.organizationIds}::uuid[])
               OR (r.assigned_organization_id IS NULL AND c.organization_id = ANY(${scope.organizationIds}::uuid[])))
        GROUP BY 1 ORDER BY 2 DESC`;
}

import { canChangeCenterStatus } from '../center-ownership/center-status.policy.js';
import {
  buildFinanceSummary,
  loadFinanceSnapshot,
} from './dashboard-finance.js';

const REQUEST_STATUSES = [
  'new',
  'in_review',
  'delivered',
  'rejected',
  'cancelled',
];

// Ownership is only ever the explicit `organization_id`; names, managed_by or
// locations are never used to infer it.
export function centerScopeWhere(scope) {
  if (scope.platformAdmin)
    return {
      OR: [
        { organizationId: { not: null } },
        { assistanceRequests: { some: {} } },
      ],
    };
  return { organizationId: { in: scope.organizationIds ?? [] } };
}

export function createDashboardService(
  prisma,
  { now = () => new Date() } = {},
) {
  return {
    // Aggregates only, scoped by center ownership (dashboard-finance.js).
    async finance(scope) {
      const snapshot = await loadFinanceSnapshot(prisma, scope);
      return buildFinanceSummary(snapshot, scope, now());
    },
    async centers(scope) {
      const where = centerScopeWhere(scope);
      const [centers, counts] = await prisma.$transaction([
        prisma.center.findMany({
          where,
          select: {
            id: true,
            name: true,
            centerType: true,
            governorate: true,
            city: true,
            latitude: true,
            longitude: true,
            operationalStatus: true,
            statusNote: true,
            statusUpdatedAt: true,
            organization: { select: { id: true, name: true } },
          },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
        }),
        prisma.assistanceRequest.groupBy({
          by: ['centerId', 'status'],
          where: { center: where },
          _count: { _all: true },
        }),
      ]);
      const byCenter = new Map();
      for (const row of counts) {
        const entry =
          byCenter.get(row.centerId) ??
          Object.fromEntries(REQUEST_STATUSES.map((status) => [status, 0]));
        entry[row.status] = row._count._all;
        byCenter.set(row.centerId, entry);
      }
      return centers.map((center) => {
        const byStatus =
          byCenter.get(center.id) ??
          Object.fromEntries(REQUEST_STATUSES.map((status) => [status, 0]));
        const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
        return {
          id: center.id,
          name: center.name,
          type: center.centerType,
          operationalStatus: center.operationalStatus,
          statusNote: center.statusNote,
          statusUpdatedAt: center.statusUpdatedAt.toISOString(),
          location: {
            governorate: center.governorate,
            city: center.city,
            latitude: Number(center.latitude),
            longitude: Number(center.longitude),
          },
          organization: center.organization,
          canChangeStatus: canChangeCenterStatus(scope, {
            organizationId: center.organization?.id ?? null,
          }),
          requests: {
            total,
            open: byStatus.new + byStatus.in_review,
            byStatus,
          },
        };
      });
    },
    async summary(scope) {
      const where = scope.platformAdmin
        ? { deletedAt: null }
        : {
            deletedAt: null,
            OR: [
              { assignedOrganizationId: { in: scope.organizationIds } },
              {
                assignedOrganizationId: null,
                center: { organizationId: { in: scope.organizationIds } },
              },
            ],
          };
      const openAtUnavailableWhere = {
        AND: [
          where,
          { status: { in: ['new', 'in_review'] } },
          { center: { operationalStatus: { not: 'active' } } },
        ],
      };
      const [
        total,
        statuses,
        needs,
        priorities,
        recent,
        governorates,
        openAtUnavailableCenters,
        daily,
        openAtUnassignedCenters,
        pendingTriage,
      ] = await prisma.$transaction([
        prisma.assistanceRequest.count({ where }),
        prisma.assistanceRequest.groupBy({
          by: ['status'],
          where,
          _count: { _all: true },
        }),
        prisma.assistanceRequest.groupBy({
          by: ['aiNeedType'],
          where,
          _count: { _all: true },
        }),
        prisma.assistanceRequest.groupBy({
          by: ['aiPriorityScore'],
          where,
          _count: { _all: true },
          orderBy: { aiPriorityScore: 'desc' },
        }),
        prisma.requestStatusHistory.findMany({
          where: { request: where },
          select: {
            id: true,
            toStatus: true,
            actorType: true,
            createdAt: true,
            request: { select: { id: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 10,
        }),
        governorateCounts(prisma, scope),
        prisma.assistanceRequest.count({ where: openAtUnavailableWhere }),
        dailyCounts(prisma, scope),
        // Requests at centers no organization owns reach no NGO team; only
        // platform administrators can see (and fix) them.
        prisma.assistanceRequest.count({
          where: scope.platformAdmin
            ? {
                deletedAt: null,
                status: { in: ['new', 'in_review'] },
                assignedOrganizationId: null,
                OR: [{ centerId: null }, { center: { organizationId: null } }],
              }
            : { id: { in: [] } },
        }),
        // Requests received without a center (no verified aid center was
        // available); only platform administrators can route them.
        prisma.assistanceRequest.count({
          where: scope.platformAdmin
            ? { status: 'new', centerId: null }
            : { id: { in: [] } },
        }),
      ]);
      return {
        total,
        byStatus: Object.fromEntries(
          statuses.map((row) => [row.status, row._count._all]),
        ),
        byNeedType: needs.map((row) => ({
          needType: row.aiNeedType ?? 'unknown',
          count: row._count._all,
        })),
        byPriorityScore: priorities.map((row) => ({
          score: row.aiPriorityScore,
          count: row._count._all,
        })),
        // governorate null: pending triage (no center yet).
        byGovernorate: governorates.map((row) => ({
          governorate: row.governorate ?? null,
          count: Number(row.count),
        })),
        byDay: daily.map((row) => ({ day: row.day, count: Number(row.count) })),
        dailyWindowDays: DAILY_WINDOW_DAYS,
        openAtUnavailableCenters,
        openAtUnassignedCenters,
        pendingTriage,
        recentActivity: recent.map((row) => ({
          id: row.id,
          requestId: row.request.id,
          status: row.toStatus,
          actorType: row.actorType,
          createdAt: row.createdAt,
        })),
      };
    },
  };
}

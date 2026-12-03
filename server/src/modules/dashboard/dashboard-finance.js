import { fromPiasters, toPiasters } from '../../lib/money.js';
import { NEED_TYPES } from '../donations/donations.schemas.js';

// Organization and platform financial summary (GET /dashboard/finance).
//
// Scope follows ownership only (`centers.organization_id`), exactly like the
// rest of the dashboard:
//   - expenses: requests delivered at the scope's centers;
//   - donations: platform administrators see all donations; organization
//     staff see the donations earmarked for their own centers (the only
//     donations that belong to an organization). Donor identity is never
//     part of this summary, for any role: names stay on GET /donations.

const REQUEST_STATUSES = [
  'new',
  'in_review',
  'delivered',
  'rejected',
  'cancelled',
];
const OPERATIONAL_STATUSES = [
  'active',
  'temporarily_closed',
  'damaged',
  'permanently_unavailable',
];

export function financeScopeWhere(scope) {
  const centers = scope.platformAdmin
    ? {}
    : { organizationId: { in: scope.organizationIds ?? [] } };
  return {
    centers,
    requests: scope.platformAdmin ? {} : { center: centers },
    donations: scope.platformAdmin ? {} : { earmarkCenter: centers },
  };
}

export async function loadFinanceSnapshot(prisma, scope) {
  const where = financeScopeWhere(scope);
  const withExpense = { ...where.requests, amountSpent: { not: null } };
  const [
    requestsByStatus,
    expenses,
    expensesByNeedType,
    expensesByCenter,
    donations,
    donationsByCenter,
    donationsByNeedType,
    donationsByEarmark,
    centersByStatus,
  ] = await prisma.$transaction(
    [
      prisma.assistanceRequest.groupBy({
        by: ['status'],
        where: where.requests,
        _count: { _all: true },
        orderBy: { status: 'asc' },
      }),
      prisma.assistanceRequest.aggregate({
        where: withExpense,
        _sum: { amountSpent: true },
        _count: { _all: true },
      }),
      prisma.assistanceRequest.groupBy({
        by: ['aiNeedType'],
        where: withExpense,
        _sum: { amountSpent: true },
        orderBy: { aiNeedType: 'asc' },
      }),
      prisma.assistanceRequest.groupBy({
        by: ['centerId'],
        where: withExpense,
        _sum: { amountSpent: true },
        _count: { _all: true },
        orderBy: { centerId: 'asc' },
      }),
      prisma.donation.aggregate({
        where: where.donations,
        _sum: { amount: true },
        _count: { _all: true },
      }),
      prisma.donation.groupBy({
        by: ['earmarkCenterId'],
        where: { ...where.donations, earmarkCenterId: { not: null } },
        _sum: { amount: true },
        _count: { _all: true },
        orderBy: { earmarkCenterId: 'asc' },
      }),
      prisma.donation.groupBy({
        by: ['earmarkNeedType'],
        where: where.donations,
        _sum: { amount: true },
        _count: { _all: true },
        orderBy: { earmarkNeedType: 'asc' },
      }),
      // Whether each donation names a need type and/or a center.
      prisma.donation.groupBy({
        by: ['earmarkNeedType', 'earmarkCenterId'],
        where: where.donations,
        _sum: { amount: true },
        _count: { _all: true },
        orderBy: [{ earmarkNeedType: 'asc' }, { earmarkCenterId: 'asc' }],
      }),
      prisma.center.groupBy({
        by: ['centerType', 'operationalStatus'],
        where: where.centers,
        _count: { _all: true },
        orderBy: [{ centerType: 'asc' }, { operationalStatus: 'asc' }],
      }),
    ],
    { isolationLevel: 'RepeatableRead' },
  );
  const centerIds = [
    ...new Set([
      ...expensesByCenter.map((row) => row.centerId),
      ...donationsByCenter.map((row) => row.earmarkCenterId),
    ]),
  ];
  const centers = centerIds.length
    ? await prisma.center.findMany({
        where: { id: { in: centerIds } },
        select: { id: true, name: true, city: true, governorate: true },
      })
    : [];
  return {
    requestsByStatus,
    expenses,
    expensesByNeedType,
    expensesByCenter,
    donations,
    donationsByCenter,
    donationsByNeedType,
    donationsByEarmark,
    centersByStatus,
    centers,
  };
}

const money = (piasters) => fromPiasters(piasters);

// Average in whole piasters (half away from zero), never a float division
// of amounts in pounds.
export function averagePiasters(totalPiasters, count) {
  if (!count) return null;
  return Math.round(totalPiasters / count);
}

export function buildFinanceSummary(snapshot, scope, now = new Date()) {
  const byStatus = Object.fromEntries(
    REQUEST_STATUSES.map((status) => [status, 0]),
  );
  for (const row of snapshot.requestsByStatus)
    byStatus[row.status] = row._count._all;
  const totalRequests = Object.values(byStatus).reduce((a, b) => a + b, 0);

  const expenseTotal = toPiasters(snapshot.expenses._sum.amountSpent);
  const withExpense = snapshot.expenses._count._all;
  const centersById = new Map(snapshot.centers.map((row) => [row.id, row]));
  const centerSummary = (id) => {
    const center = centersById.get(id);
    return {
      centerId: id,
      centerName: center?.name ?? null,
      city: center?.city ?? null,
      governorate: center?.governorate ?? null,
    };
  };

  const spentByNeed = Object.fromEntries(NEED_TYPES.map((type) => [type, 0]));
  for (const row of snapshot.expensesByNeedType) {
    const key = row.aiNeedType ?? 'unclassified';
    spentByNeed[key] =
      (spentByNeed[key] ?? 0) + toPiasters(row._sum.amountSpent);
  }

  const earmarkedByNeed = Object.fromEntries(
    NEED_TYPES.map((type) => [type, { amount: 0, count: 0 }]),
  );
  for (const row of snapshot.donationsByNeedType) {
    if (row.earmarkNeedType === null) continue;
    earmarkedByNeed[row.earmarkNeedType] = {
      amount: toPiasters(row._sum.amount),
      count: row._count._all,
    };
  }

  const funding = {
    general: { amount: 0, count: 0 },
    earmarked: { amount: 0, count: 0 },
    earmarkedToNeedType: { amount: 0, count: 0 },
    earmarkedToCenter: { amount: 0, count: 0 },
  };
  const add = (bucket, row) => {
    bucket.amount += toPiasters(row._sum.amount);
    bucket.count += row._count._all;
  };
  for (const row of snapshot.donationsByEarmark) {
    const toNeed = row.earmarkNeedType !== null;
    const toCenter = row.earmarkCenterId !== null;
    add(toNeed || toCenter ? funding.earmarked : funding.general, row);
    if (toNeed) add(funding.earmarkedToNeedType, row);
    if (toCenter) add(funding.earmarkedToCenter, row);
  }

  const centersByType = {};
  const centersByOperationalStatus = Object.fromEntries(
    OPERATIONAL_STATUSES.map((status) => [status, 0]),
  );
  for (const row of snapshot.centersByStatus) {
    centersByType[row.centerType] =
      (centersByType[row.centerType] ?? 0) + row._count._all;
    centersByOperationalStatus[row.operationalStatus] =
      (centersByOperationalStatus[row.operationalStatus] ?? 0) +
      row._count._all;
  }

  const average = averagePiasters(expenseTotal, withExpense);
  return {
    currency: 'EGP',
    generatedAt: now.toISOString(),
    scope: scope.platformAdmin ? 'platform' : 'organizations',
    // What the donation figures cover for this account.
    donationsBasis: scope.platformAdmin
      ? 'all_donations'
      : 'donations_earmarked_to_own_centers',
    requests: {
      total: totalRequests,
      byStatus,
      delivered: byStatus.delivered,
      withRecordedExpense: withExpense,
      // Delivered before expenses were recorded (no amount on file).
      deliveredWithoutExpense: Math.max(0, byStatus.delivered - withExpense),
    },
    expenses: {
      total: money(expenseTotal),
      averagePerDelivered: average === null ? null : money(average),
      averageBasis: 'requests_with_recorded_expense',
      byNeedType: Object.entries(spentByNeed).map(([needType, amount]) => ({
        needType,
        amount: money(amount),
      })),
      byCenter: snapshot.expensesByCenter
        .map((row) => ({
          ...centerSummary(row.centerId),
          amount: money(toPiasters(row._sum.amountSpent)),
          deliveredRequests: row._count._all,
        }))
        .sort((a, b) => b.amount - a.amount),
    },
    donations: {
      total: money(toPiasters(snapshot.donations._sum.amount)),
      count: snapshot.donations._count._all,
      funding: Object.fromEntries(
        Object.entries(funding).map(([key, bucket]) => [
          key,
          { amount: money(bucket.amount), count: bucket.count },
        ]),
      ),
      earmarkedByNeedType: Object.entries(earmarkedByNeed).map(
        ([needType, bucket]) => ({
          needType,
          amount: money(bucket.amount),
          count: bucket.count,
        }),
      ),
      byCenter: snapshot.donationsByCenter
        .map((row) => ({
          ...centerSummary(row.earmarkCenterId),
          amount: money(toPiasters(row._sum.amount)),
          count: row._count._all,
        }))
        .sort((a, b) => b.amount - a.amount),
    },
    centers: {
      total: Object.values(centersByType).reduce((a, b) => a + b, 0),
      byType: centersByType,
      byOperationalStatus: centersByOperationalStatus,
    },
  };
}

import { Prisma } from '../../generated/prisma/index.js';

// Aggregates only: no query here selects a donor name, a request text, a
// tracking digest, a priority or any single request or donation.
export function createStatsRepository(prisma) {
  return {
    // One consistent snapshot, so incoming, expenses and every breakdown
    // agree with each other.
    async snapshot() {
      const [
        incoming,
        expenses,
        expensesByNeedType,
        expensesByCenter,
        requestsByNeedTypeAndStatus,
        donationsByDay,
        donationsByChannel,
        earmarkedByNeedType,
        donationsByEarmark,
        centersByTypeAndStatus,
      ] = await prisma.$transaction(
        [
          prisma.donation.aggregate({
            _sum: { amount: true },
            _count: { _all: true },
          }),
          prisma.assistanceRequest.aggregate({
            where: { amountSpent: { not: null } },
            _sum: { amountSpent: true },
            _count: { _all: true },
          }),
          prisma.assistanceRequest.groupBy({
            by: ['aiNeedType'],
            where: { amountSpent: { not: null } },
            _sum: { amountSpent: true },
            orderBy: { aiNeedType: 'asc' },
          }),
          prisma.assistanceRequest.groupBy({
            by: ['centerId'],
            where: { amountSpent: { not: null } },
            _sum: { amountSpent: true },
            orderBy: { centerId: 'asc' },
          }),
          prisma.assistanceRequest.groupBy({
            by: ['aiNeedType', 'status'],
            _count: { _all: true },
            orderBy: [{ aiNeedType: 'asc' }, { status: 'asc' }],
          }),
          // Days in Cairo time (plan: dates are UTC, shown in Cairo time).
          prisma.$queryRaw(Prisma.sql`
            SELECT to_char(("created_at" AT TIME ZONE 'Africa/Cairo')::date, 'YYYY-MM-DD') AS "day",
                   SUM("amount") AS "amount",
                   COUNT(*)::int AS "count"
            FROM "donations"
            GROUP BY 1
            ORDER BY 1`),
          prisma.donation.groupBy({
            by: ['channel'],
            _sum: { amount: true },
            _count: { _all: true },
            orderBy: { channel: 'asc' },
          }),
          prisma.donation.groupBy({
            by: ['earmarkNeedType'],
            _sum: { amount: true },
            orderBy: { earmarkNeedType: 'asc' },
          }),
          // Only whether a donation names a need type and/or a center.
          prisma.$queryRaw(Prisma.sql`
            SELECT ("earmark_need_type" IS NOT NULL) AS "toNeedType",
                   ("earmark_center_id" IS NOT NULL) AS "toCenter",
                   SUM("amount") AS "amount",
                   COUNT(*)::int AS "count"
            FROM "donations"
            GROUP BY 1, 2`),
          prisma.center.groupBy({
            by: ['centerType', 'operationalStatus'],
            where: { isDemonstration: false },
            _count: { _all: true },
            orderBy: [{ centerType: 'asc' }, { operationalStatus: 'asc' }],
          }),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
      const centerIds = expensesByCenter.map((row) => row.centerId);
      const centers = centerIds.length
        ? await prisma.center.findMany({
            where: { id: { in: centerIds } },
            select: { id: true, name: true, city: true, governorate: true },
          })
        : [];
      return {
        incoming,
        expenses,
        expensesByNeedType,
        expensesByCenter,
        requestsByNeedTypeAndStatus,
        donationsByDay,
        donationsByChannel,
        earmarkedByNeedType,
        donationsByEarmark,
        centersByTypeAndStatus,
        centers,
      };
    },
  };
}

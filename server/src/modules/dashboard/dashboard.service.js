export function createDashboardService(prisma) {
  return {
    async summary(scope) {
      const where = scope.platformAdmin
        ? {}
        : { center: { organizationId: { in: scope.organizationIds } } };
      const [total, statuses, needs, priorities, recent] =
        await prisma.$transaction([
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

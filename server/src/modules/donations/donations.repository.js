const centerSummarySelect = {
  id: true,
  name: true,
  city: true,
  governorate: true,
};

const donationSelect = {
  id: true,
  sourceId: true,
  amount: true,
  channel: true,
  donorType: true,
  donorName: true,
  country: true,
  earmarkNeedType: true,
  inKindDescription: true,
  createdAt: true,
  earmarkCenter: { select: centerSummarySelect },
};

function buildWhere(filters) {
  const where = {};
  if (filters.channel) where.channel = filters.channel;
  if (filters.donorType) where.donorType = filters.donorType;
  if (filters.earmarkNeedType)
    where.earmarkNeedType =
      filters.earmarkNeedType === 'general' ? null : filters.earmarkNeedType;
  if (filters.earmarkCenterId) where.earmarkCenterId = filters.earmarkCenterId;
  if (filters.anonymous === 'true') where.donorName = null;
  if (filters.anonymous === 'false') where.donorName = { not: null };
  if (filters.createdFrom || filters.createdTo) {
    where.createdAt = {};
    if (filters.createdFrom)
      where.createdAt.gte = new Date(filters.createdFrom);
    if (filters.createdTo) where.createdAt.lte = new Date(filters.createdTo);
  }
  return where;
}

export function createDonationsRepository(prisma) {
  return {
    // Donations may be earmarked for an aid center (the same centers that
    // receive requests); any other center type is not a valid earmark.
    findEarmarkCenter(id) {
      return prisma.center.findFirst({
        where: { id, centerType: 'aid_center' },
        select: { id: true, name: true },
      });
    },

    create(data) {
      return prisma.donation.create({
        data,
        select: donationSelect,
      });
    },

    async list(filters) {
      const where = buildWhere(filters);
      const [rows, total, sum] = await prisma.$transaction([
        prisma.donation.findMany({
          where,
          select: donationSelect,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (filters.page - 1) * filters.pageSize,
          take: filters.pageSize,
        }),
        prisma.donation.count({ where }),
        prisma.donation.aggregate({ where, _sum: { amount: true } }),
      ]);
      return { rows, total, totalAmount: sum._sum.amount };
    },
  };
}

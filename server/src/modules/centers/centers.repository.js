const centerSelect = {
  id: true,
  name: true,
  centerType: true,
  latitude: true,
  longitude: true,
  governorate: true,
  city: true,
  phoneRaw: true,
  phonePublic: true,
  source: true,
  managedBy: true,
  operationalStatus: true,
  statusNote: true,
  statusUpdatedAt: true,
};

// Public reads never include demonstration records (synthetic aid centers).
function buildWhere(filters) {
  const where = { isDemonstration: false };
  if (filters.search) {
    where.OR = [
      { name: { contains: filters.search, mode: 'insensitive' } },
      { city: { contains: filters.search, mode: 'insensitive' } },
    ];
  }
  if (filters.governorate) where.governorate = filters.governorate;
  if (filters.city) where.city = filters.city;
  if (filters.type) where.centerType = filters.type;
  if (filters.status) where.operationalStatus = filters.status;
  if (filters.minLat !== undefined) {
    where.latitude = { gte: filters.minLat, lte: filters.maxLat };
  }
  if (filters.minLng !== undefined) {
    where.longitude = { gte: filters.minLng, lte: filters.maxLng };
  }
  return where;
}

export function createCentersRepository(prismaClient) {
  return {
    async list(filters) {
      const where = buildWhere(filters);
      const skip = (filters.page - 1) * filters.pageSize;
      const [total, rows] = await Promise.all([
        prismaClient.center.count({ where }),
        prismaClient.center.findMany({
          where,
          select: centerSelect,
          orderBy: [
            { governorate: 'asc' },
            { city: 'asc' },
            { name: 'asc' },
            { id: 'asc' },
          ],
          skip,
          take: filters.pageSize,
        }),
      ]);
      return { rows, total };
    },

    findById(id) {
      return prismaClient.center.findFirst({
        where: { id, isDemonstration: false },
        select: centerSelect,
      });
    },
  };
}

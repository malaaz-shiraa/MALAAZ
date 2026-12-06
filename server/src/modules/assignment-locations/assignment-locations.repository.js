const locationSelect = {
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
  isDemonstration: true,
  organizationId: true,
};

function whereFor(filters, organizationId) {
  const where = {
    // A verified operational destination is a real (non-demonstration)
    // record that is currently active. Center type describes the service;
    // it is not a verification flag. Keep this predicate shared by public
    // intake and staff reassignment through this repository.
    isDemonstration: false,
    operationalStatus: 'active',
    ...(organizationId === undefined ? {} : { organizationId }),
  };
  if (filters.search) {
    where.OR = [
      { name: { contains: filters.search, mode: 'insensitive' } },
      { city: { contains: filters.search, mode: 'insensitive' } },
      { governorate: { contains: filters.search, mode: 'insensitive' } },
    ];
  }
  if (filters.governorate) where.governorate = filters.governorate;
  if (filters.type) where.centerType = filters.type;
  return where;
}

export function createAssignmentLocationsRepository(prismaClient) {
  return {
    async list(filters, organizationId) {
      const where = whereFor(filters, organizationId);
      const skip = (filters.page - 1) * filters.pageSize;
      const [total, rows] = await Promise.all([
        prismaClient.center.count({ where }),
        prismaClient.center.findMany({
          where,
          select: locationSelect,
          orderBy: [
            { governorate: 'asc' },
            { centerType: 'asc' },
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
        where: {
          id,
          isDemonstration: false,
          operationalStatus: 'active',
        },
        select: { id: true, organizationId: true },
      });
    },
  };
}

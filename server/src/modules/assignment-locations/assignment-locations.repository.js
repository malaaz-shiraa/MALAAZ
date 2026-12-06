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
  verificationStatus: true,
  supportedNeedTypes: true,
  operationalStatus: true,
  statusNote: true,
  statusUpdatedAt: true,
  isDemonstration: true,
  organizationId: true,
  organization: { select: { id: true, name: true } },
};

const NEED_ALLOWED_TYPES = {
  water: ['water_point', 'aid_center'],
  medical: ['hospital', 'clinic', 'aid_center'],
  food: ['aid_center'],
  shelter: ['aid_center'],
  other: ['aid_center'],
};

function whereFor(filters, organizationId) {
  const where = {
    // Publicly discoverable and assignable destinations must be non-demo,
    // verified, geographically valid, and operationally active.
    // Organization affiliation is optional and must NOT block visibility.
    isDemonstration: false,
    verificationStatus: 'verified',
    operationalStatus: 'active',
    governorate: { not: '' },
    city: { not: '' },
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
  if (filters.needType) {
    where.supportedNeedTypes = { has: filters.needType };
    if (!filters.type && NEED_ALLOWED_TYPES[filters.needType]) {
      where.centerType = { in: NEED_ALLOWED_TYPES[filters.needType] };
    }
  }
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
          verificationStatus: 'verified',
          operationalStatus: 'active',
          governorate: { not: '' },
          city: { not: '' },
        },
        select: {
          id: true,
          name: true,
          centerType: true,
          verificationStatus: true,
          operationalStatus: true,
          isDemonstration: true,
          supportedNeedTypes: true,
          governorate: true,
          city: true,
          latitude: true,
          longitude: true,
          organizationId: true,
        },
      });
    },
  };
}

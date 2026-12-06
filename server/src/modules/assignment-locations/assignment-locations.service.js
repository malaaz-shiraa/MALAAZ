function toDto(location) {
  const verificationStatus = location.verificationStatus ?? null;
  const supportedNeedTypes = location.supportedNeedTypes ?? [];
  return {
    id: location.id,
    name: location.name,
    type: location.centerType,
    location: {
      latitude: Number(location.latitude),
      longitude: Number(location.longitude),
      governorate: location.governorate,
      city: location.city,
    },
    phone: location.phonePublic === false ? null : location.phoneRaw,
    managedBy: location.managedBy,
    source: location.source,
    verificationStatus,
    supportedNeedTypes,
    operationalStatus: location.operationalStatus,
    statusNote: location.statusNote,
    statusUpdatedAt: location.statusUpdatedAt?.toISOString?.() ?? null,
    isDemonstration: location.isDemonstration,
    organizationId: location.organizationId,
    organization: location.organization
      ? { id: location.organization.id, name: location.organization.name }
      : null,
  };
}

export function createAssignmentLocationsService(repository) {
  return {
    async list({ organizationId, ...filters }) {
      const { rows, total } = await repository.list(filters, organizationId);
      return {
        data: rows.map(toDto),
        meta: {
          page: filters.page,
          pageSize: filters.pageSize,
          total,
          totalPages: Math.ceil(total / filters.pageSize),
        },
      };
    },

    findById(id, source) {
      if (source?.findAssignmentLocation)
        return source.findAssignmentLocation(id);
      if (source?.findAssignableCenter) return source.findAssignableCenter(id);
      if (source?.findEligibleCenter) return source.findEligibleCenter(id);
      return repository.findById(id);
    },
  };
}

export function createRepositoryAssignmentLocationsAdapter(repository) {
  return {
    async list({ organizationId }) {
      const rows = await repository.listEligibleCenters(organizationId);
      return {
        data: rows.map(({ centerType, ...location }) => ({
          ...location,
          type: centerType,
          verificationStatus: location.verificationStatus ?? null,
          supportedNeedTypes: location.supportedNeedTypes ?? [],
        })),
        meta: {
          page: 1,
          pageSize: rows.length,
          total: rows.length,
          totalPages: 1,
        },
      };
    },
    findById(id, source = repository) {
      if (source.findAssignmentLocation)
        return source.findAssignmentLocation(id);
      if (source.findAssignableCenter) return source.findAssignableCenter(id);
      return source.findEligibleCenter(id);
    },
  };
}

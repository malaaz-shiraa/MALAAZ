export function toCenterDto(center) {
  return {
    id: center.id,
    name: center.name,
    type: center.centerType,
    location: {
      latitude: Number(center.latitude),
      longitude: Number(center.longitude),
      governorate: center.governorate,
      city: center.city,
    },
    phone: center.phoneRaw,
    managedBy: center.managedBy,
    operationalStatus: center.operationalStatus,
    statusNote: center.statusNote,
    statusUpdatedAt: center.statusUpdatedAt.toISOString(),
  };
}

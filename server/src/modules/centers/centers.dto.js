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
    // An unverified phone (phone_public false) is kept but never published.
    phone: center.phonePublic === false ? null : center.phoneRaw,
    managedBy: center.managedBy,
    // 'osm' rows are OpenStreetMap data (ODbL attribution in the client).
    source: center.source,
    operationalStatus: center.operationalStatus,
    statusNote: center.statusNote,
    statusUpdatedAt: center.statusUpdatedAt.toISOString(),
  };
}

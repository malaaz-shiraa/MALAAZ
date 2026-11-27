const EARTH_RADIUS_KM = 6371;

const toRadians = (degrees) => (degrees * Math.PI) / 180;

export function distanceInKilometers(from, to) {
  const latitudeDelta = toRadians(to.latitude - from.latitude);
  const longitudeDelta = toRadians(to.longitude - from.longitude);
  const startLatitude = toRadians(from.latitude);
  const endLatitude = toRadians(to.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(startLatitude) *
      Math.cos(endLatitude) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(haversine));
}

export function findNearestActiveAidCenter(centers, position) {
  return centers
    .filter(
      (center) =>
        center.type === 'aid_center' && center.operationalStatus === 'active',
    )
    .map((center) => ({
      center,
      distance: distanceInKilometers(position, center.location),
    }))
    .sort((first, second) => first.distance - second.distance)[0];
}

export function formatDistance(distance) {
  return distance < 1
    ? `${Math.round(distance * 1000)} متر`
    : `${distance.toFixed(1)} كم`;
}

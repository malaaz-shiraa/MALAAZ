import { centerTypeLabels } from '../lib/labels.js';

export function assignmentGovernorates(locations) {
  return [...new Set(locations.map((location) => location.governorate))].sort(
    (left, right) => left.localeCompare(right, 'ar'),
  );
}

export function filterAssignmentLocations(
  locations,
  { search = '', type = '', governorate = '' } = {},
) {
  const normalizedSearch = search.trim().toLocaleLowerCase('ar');
  return locations.filter((location) => {
    const matchesSearch =
      !normalizedSearch ||
      [
        location.name,
        location.city,
        location.governorate,
        location.type,
        centerTypeLabels[location.type],
      ]
        .filter(Boolean)
        .some((value) =>
          String(value).toLocaleLowerCase('ar').includes(normalizedSearch),
        );
    return (
      matchesSearch &&
      (!type || location.type === type) &&
      (!governorate || location.governorate === governorate)
    );
  });
}

export function normalizeTrackingCode(value) {
  return value.trim().toUpperCase().replace(/[\s-]/g, '');
}

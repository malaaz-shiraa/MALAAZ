import { ApiError } from '../lib/api-error.js';

export function getTrackingHmacKeyV1() {
  const key = process.env.MALAZ_IMPORT_TRACKING_HMAC_KEY;
  if (Buffer.byteLength(key ?? '', 'utf8') < 32) {
    throw new ApiError(
      503,
      'TRACKING_UNAVAILABLE',
      'Tracking service is temporarily unavailable',
    );
  }
  return { keyVersion: 1, key };
}

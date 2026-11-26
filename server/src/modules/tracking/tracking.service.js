import { createHmac, timingSafeEqual } from 'node:crypto';

import { ApiError, notFound } from '../../lib/api-error.js';
import { normalizeTrackingCode } from '../../security/tracking-code.js';

export function legacyTrackingKeyProvider() {
  const key = process.env.MALAZ_IMPORT_TRACKING_HMAC_KEY;
  if (Buffer.byteLength(key ?? '', 'utf8') < 32) {
    throw new ApiError(
      503,
      'TRACKING_UNAVAILABLE',
      'Tracking lookup is temporarily unavailable',
    );
  }
  return [{ keyVersion: 1, formatVersion: 1, key }];
}

export function createTrackingService(
  repository,
  { keyProvider = legacyTrackingKeyProvider } = {},
) {
  return {
    async lookup(rawCode) {
      const normalized = normalizeTrackingCode(rawCode);
      if (!/^MZ\d{4}$/.test(normalized)) {
        throw new ApiError(
          400,
          'INVALID_TRACKING_CODE',
          'Tracking code format is invalid',
        );
      }
      const candidates = keyProvider().map((entry) => ({
        ...entry,
        digest: createHmac('sha256', entry.key)
          .update(normalized, 'utf8')
          .digest(),
      }));
      const request = await repository.findCandidate(candidates);
      if (!request) throw notFound('Tracking code was not found');
      const candidate = candidates.find(
        ({ keyVersion }) => keyVersion === request.trackingHmacKeyVersion,
      );
      if (
        !candidate ||
        candidate.digest.length !== request.trackingCodeDigest.length ||
        !timingSafeEqual(candidate.digest, request.trackingCodeDigest)
      ) {
        throw notFound('Tracking code was not found');
      }
      return {
        status: request.status,
        updatedAt: request.updatedAt.toISOString(),
        center: {
          id: request.center.id,
          name: request.center.name,
          city: request.center.city,
          governorate: request.center.governorate,
          operationalStatus: request.center.operationalStatus,
        },
      };
    },
  };
}

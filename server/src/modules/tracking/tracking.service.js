import { createHmac, timingSafeEqual } from 'node:crypto';

import { ApiError, notFound } from '../../lib/api-error.js';
import { normalizeTrackingCode } from '../../security/tracking-code.js';
import { getTrackingHmacKeyV1 } from '../../security/tracking-keys.js';

export function supportedTrackingKeyProvider() {
  const key = getTrackingHmacKeyV1();
  return [
    { ...key, formatVersion: 1 },
    { ...key, formatVersion: 2 },
  ];
}

export function createTrackingService(
  repository,
  { keyProvider = supportedTrackingKeyProvider } = {},
) {
  return {
    async lookup(rawCode) {
      const normalized = normalizeTrackingCode(rawCode);
      const formatVersion = /^MZ\d{4}$/.test(normalized)
        ? 1
        : /^MZ[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{12}$/.test(normalized)
          ? 2
          : null;
      if (!formatVersion) {
        throw new ApiError(
          400,
          'INVALID_TRACKING_CODE',
          'Tracking code format is invalid',
        );
      }
      const candidates = keyProvider()
        .filter((entry) => entry.formatVersion === formatVersion)
        .map((entry) => ({
          ...entry,
          digest: createHmac('sha256', entry.key)
            .update(normalized, 'utf8')
            .digest(),
        }));
      if (candidates.length === 0) {
        throw new ApiError(
          503,
          'TRACKING_UNAVAILABLE',
          'Tracking lookup is temporarily unavailable',
        );
      }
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
        submittedAt: request.createdAt?.toISOString() ?? null,
        updatedAt: request.updatedAt.toISOString(),
        // Imported rows record the state a legacy request was migrated in,
        // stamped with its creation time; that is not when the state was
        // reached, so it is flagged and never shown as a stage time.
        history: (request.statusHistory ?? []).map((entry) => ({
          status: entry.toStatus,
          at: entry.createdAt.toISOString(),
          ...(entry.actorType === 'import' ? { imported: true } : {}),
        })),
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

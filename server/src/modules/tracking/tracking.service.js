import { createHmac, timingSafeEqual } from 'node:crypto';

import { ApiError, notFound } from '../../lib/api-error.js';
import { normalizeTrackingCode } from '../../security/tracking-code.js';
import { createTrackingLookupGuard } from '../../security/tracking-lookup-guard.js';
import { getTrackingHmacKeyV1 } from '../../security/tracking-keys.js';

export function supportedTrackingKeyProvider() {
  const key = getTrackingHmacKeyV1();
  return [
    { ...key, formatVersion: 1 },
    { ...key, formatVersion: 2 },
    { ...key, formatVersion: 3 },
  ];
}

const ALPHABET = '[0123456789ABCDEFGHJKMNPQRSTVWXYZ]';
const V2 = new RegExp(`^MZ${ALPHABET}{12}$`);
const V3 = new RegExp(`^MZ${ALPHABET}{4}$`);

// v1: imported "MZ-1234"; v2: "MZ-XXXX-XXXX-XXXX"; v3: short "MZ-XXXX"
// (never all digits, so it cannot be confused with v1).
export function trackingFormatOf(normalized) {
  if (/^MZ\d{4}$/.test(normalized)) return 1;
  if (V3.test(normalized)) return 3;
  if (V2.test(normalized)) return 2;
  return null;
}

const timeOf = (entry) =>
  entry.createdAt ? entry.createdAt.getTime() : Number.POSITIVE_INFINITY;

// Chronological order. Entries recorded at the same instant are ordered by
// following the status chain (an entry whose fromStatus is the previous
// status comes next), falling back to the stable repository order. Entries
// without a timestamp keep their relative order at the end.
export function orderStatusHistory(entries) {
  const sorted = entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => timeOf(a.entry) - timeOf(b.entry) || a.index - b.index)
    .map(({ entry }) => entry);
  const ordered = [];
  let previous = null;
  for (let start = 0; start < sorted.length;) {
    let end = start + 1;
    while (end < sorted.length && timeOf(sorted[end]) === timeOf(sorted[start]))
      end += 1;
    const group = sorted.slice(start, end);
    while (group.length) {
      const next = group.findIndex((entry) => entry.fromStatus === previous);
      const [entry] = group.splice(next === -1 ? 0 : next, 1);
      ordered.push(entry);
      previous = entry.toStatus;
    }
    start = end;
  }
  return ordered;
}

export function createTrackingService(
  repository,
  {
    keyProvider = supportedTrackingKeyProvider,
    shortCodeGuard = createTrackingLookupGuard(),
  } = {},
) {
  return {
    async lookup(rawCode, { client = 'unknown' } = {}) {
      const normalized = normalizeTrackingCode(rawCode);
      const formatVersion = trackingFormatOf(normalized);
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
      // Short codes are guessable: they pass the enumeration guard first.
      if (formatVersion === 3) {
        const wait = shortCodeGuard.check(client);
        if (wait > 0)
          throw new ApiError(
            429,
            'TRACKING_TEMPORARILY_LIMITED',
            'Too many unknown tracking codes; please retry later',
            { retryAfterSeconds: wait },
          );
      }
      const request = await repository.findCandidate(candidates);
      if (!request) {
        if (formatVersion === 3) shortCodeGuard.recordFailure(client);
        throw notFound('Tracking code was not found');
      }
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
        history: orderStatusHistory(request.statusHistory ?? []).map(
          (entry) => ({
            status: entry.toStatus,
            at: entry.createdAt ? entry.createdAt.toISOString() : null,
            ...(entry.actorType === 'import' ? { imported: true } : {}),
          }),
        ),
        // Pending triage: received without a center; MALAZ staff route it.
        pendingTriage: !request.center,
        center: request.center
          ? {
              id: request.center.id,
              name: request.center.name,
              city: request.center.city,
              governorate: request.center.governorate,
              operationalStatus: request.center.operationalStatus,
            }
          : null,
      };
    },
  };
}

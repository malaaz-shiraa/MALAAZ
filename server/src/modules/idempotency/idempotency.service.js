import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

import { env } from '../../config/env.js';
import { ApiError, conflict } from '../../lib/api-error.js';
import { deriveTrackingCode } from '../../security/deterministic-tracking-code.js';
import { shortTrackingCandidates } from '../../security/short-tracking-code.js';

export const IDEMPOTENCY_RETRY_DAYS = 30;
export const IDEMPOTENCY_RETENTION_DAYS = 90;
export const OFFLINE_QUEUE_EXPIRATION_DAYS = 7;

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function normalizeIdempotencyKey(value) {
  const normalized =
    typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!UUID_V4_PATTERN.test(normalized)) {
    throw new ApiError(
      400,
      'INVALID_IDEMPOTENCY_KEY',
      'Idempotency-Key must be a valid UUID v4',
    );
  }
  return normalized;
}

function decodeSecret(value) {
  return Buffer.from(value, 'base64');
}

function defaultIdempotencyKeyProvider(version) {
  if (
    !env.MALAZ_IDEMPOTENCY_HMAC_SECRET ||
    !env.MALAZ_IDEMPOTENCY_HMAC_KEY_VERSION ||
    (version !== undefined &&
      version !== env.MALAZ_IDEMPOTENCY_HMAC_KEY_VERSION)
  ) {
    throw new ApiError(
      503,
      'IDEMPOTENCY_KEY_UNAVAILABLE',
      'Idempotency service is temporarily unavailable',
    );
  }
  return {
    key: decodeSecret(env.MALAZ_IDEMPOTENCY_HMAC_SECRET),
    keyVersion: env.MALAZ_IDEMPOTENCY_HMAC_KEY_VERSION,
  };
}

function defaultTrackingDerivationKeyProvider(version) {
  if (
    !env.MALAZ_TRACKING_DERIVATION_HMAC_SECRET ||
    !env.MALAZ_TRACKING_DERIVATION_KEY_VERSION ||
    (version !== undefined &&
      version !== env.MALAZ_TRACKING_DERIVATION_KEY_VERSION)
  ) {
    throw new ApiError(
      503,
      'TRACKING_DERIVATION_KEY_UNAVAILABLE',
      'Request recovery is temporarily unavailable',
    );
  }
  return {
    key: decodeSecret(env.MALAZ_TRACKING_DERIVATION_HMAC_SECRET),
    keyVersion: env.MALAZ_TRACKING_DERIVATION_KEY_VERSION,
  };
}

// A pending-triage request (no center) fingerprints with a marker that can
// never equal a UUID, so it is never "the same request" as a routed one.
function fingerprintPayload(centerId, text) {
  return createHash('sha256')
    .update('MALAZ:citizen-request-payload:v1\0', 'utf8')
    .update(centerId ? centerId.toLowerCase() : 'pending-triage', 'utf8')
    .update('\0', 'utf8')
    .update(String(Buffer.byteLength(text, 'utf8')), 'utf8')
    .update('\0', 'utf8')
    .update(text, 'utf8')
    .digest();
}

// The donation fields that define "the same donation", in a fixed order,
// after validation (so equivalent bodies fingerprint the same).
const DONATION_FINGERPRINT_FIELDS = [
  'amount',
  'channel',
  'donor_type',
  'donor_name',
  'country',
  'earmark_need_type',
  'earmark_center_id',
  'in_kind_description',
];

function fingerprintDonation(body) {
  const hash = createHash('sha256').update(
    'MALAZ:donation-payload:v1\0',
    'utf8',
  );
  for (const field of DONATION_FINGERPRINT_FIELDS) {
    const value = body[field] ?? null;
    // Amounts are compared in piasters, so 100 and 100.00 are one amount.
    const text =
      value === null
        ? '\u0000null'
        : field === 'amount'
          ? String(Math.round(Number(value) * 100))
          : field === 'earmark_center_id'
            ? String(value).toLowerCase()
            : String(value);
    hash
      .update(field, 'utf8')
      .update('\0', 'utf8')
      .update(String(Buffer.byteLength(text, 'utf8')), 'utf8')
      .update('\0', 'utf8')
      .update(text, 'utf8');
  }
  return hash.digest();
}

function sameBuffer(first, second) {
  return (
    first.length === second.length &&
    timingSafeEqual(Buffer.from(first), second)
  );
}

export function createIdempotencyService({
  idempotencyKeyProvider = defaultIdempotencyKeyProvider,
  trackingDerivationKeyProvider = defaultTrackingDerivationKeyProvider,
  now = () => new Date(),
} = {}) {
  return {
    prepare({ rawKey, centerId, text }) {
      const normalizedKey = normalizeIdempotencyKey(rawKey);
      const idempotencyKey = idempotencyKeyProvider();
      const trackingKey = trackingDerivationKeyProvider();
      const keyDigest = createHmac('sha256', idempotencyKey.key)
        .update(`MALAZ:idempotency-key:v${idempotencyKey.keyVersion}\0`, 'utf8')
        .update(normalizedKey, 'utf8')
        .digest();
      const createdAt = now();
      return {
        normalizedKey,
        keyDigest,
        keyVersion: idempotencyKey.keyVersion,
        payloadFingerprint: fingerprintPayload(centerId, text),
        trackingDerivationKeyVersion: trackingKey.keyVersion,
        trackingCode: deriveTrackingCode({
          idempotencyKey: normalizedKey,
          key: trackingKey.key,
          keyVersion: trackingKey.keyVersion,
        }),
        // Short-format candidates (used only when that format is enabled).
        shortTrackingCodes: shortTrackingCandidates({
          idempotencyKey: normalizedKey,
          key: trackingKey.key,
          keyVersion: trackingKey.keyVersion,
        }),
        expiresAt: new Date(
          createdAt.getTime() + IDEMPOTENCY_RETRY_DAYS * 24 * 60 * 60 * 1000,
        ),
      };
    },

    replay(record, prepared) {
      if (
        record.keyVersion !== prepared.keyVersion ||
        !sameBuffer(record.payloadFingerprint, prepared.payloadFingerprint)
      ) {
        throw conflict(
          'IDEMPOTENCY_PAYLOAD_MISMATCH',
          'Idempotency-Key was already used for a different request',
        );
      }
      if (now().getTime() > record.expiresAt.getTime()) {
        throw conflict(
          'IDEMPOTENCY_RETRY_EXPIRED',
          'The retry window for this submission has expired',
        );
      }
      const trackingKey = trackingDerivationKeyProvider(
        record.trackingDerivationKeyVersion,
      );
      return {
        trackingCode: deriveTrackingCode({
          idempotencyKey: prepared.normalizedKey,
          key: trackingKey.key,
          keyVersion: record.trackingDerivationKeyVersion,
        }),
        // For a short-format request the caller picks the candidate whose
        // digest matches the stored one.
        shortTrackingCodes: shortTrackingCandidates({
          idempotencyKey: prepared.normalizedKey,
          key: trackingKey.key,
          keyVersion: record.trackingDerivationKeyVersion,
        }),
        request: record.request,
      };
    },

    // Donations (POST /donations): same key handling as requests, under a
    // separate HMAC domain so a request key and a donation key never collide.
    prepareDonation({ rawKey, body }) {
      const normalizedKey = normalizeIdempotencyKey(rawKey);
      const idempotencyKey = idempotencyKeyProvider();
      const keyDigest = createHmac('sha256', idempotencyKey.key)
        .update(
          `MALAZ:donation-idempotency-key:v${idempotencyKey.keyVersion}\0`,
          'utf8',
        )
        .update(normalizedKey, 'utf8')
        .digest();
      const createdAt = now();
      return {
        keyDigest,
        keyVersion: idempotencyKey.keyVersion,
        payloadFingerprint: fingerprintDonation(body),
        expiresAt: new Date(
          createdAt.getTime() + IDEMPOTENCY_RETRY_DAYS * 24 * 60 * 60 * 1000,
        ),
      };
    },

    // The stored donation for a retried submission, or a conflict when the
    // key was used for a different donation or its retry window has passed.
    replayDonation(record, prepared) {
      if (
        record.keyVersion !== prepared.keyVersion ||
        !sameBuffer(record.payloadFingerprint, prepared.payloadFingerprint)
      ) {
        throw conflict(
          'IDEMPOTENCY_PAYLOAD_MISMATCH',
          'Idempotency-Key was already used for a different donation',
        );
      }
      if (now().getTime() > record.expiresAt.getTime()) {
        throw conflict(
          'IDEMPOTENCY_RETRY_EXPIRED',
          'The retry window for this donation has expired',
        );
      }
      return record.donation;
    },

    retentionCutoff() {
      return new Date(
        now().getTime() - IDEMPOTENCY_RETENTION_DAYS * 24 * 60 * 60 * 1000,
      );
    },
  };
}

export function createDefaultIdempotencyService() {
  return createIdempotencyService();
}

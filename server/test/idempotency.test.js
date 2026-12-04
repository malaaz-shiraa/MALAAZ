import { describe, expect, it, vi } from 'vitest';

import {
  createIdempotencyService,
  IDEMPOTENCY_RETENTION_DAYS,
  IDEMPOTENCY_RETRY_DAYS,
  OFFLINE_QUEUE_EXPIRATION_DAYS,
} from '../src/modules/idempotency/index.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';

const centerId = '11111111-1111-4111-8111-111111111111';
const requestId = '22222222-2222-4222-8222-222222222222';
const idempotencyKey = '123e4567-e89b-42d3-a456-426614174000';
const text = 'نحتاج مياه شرب';
const lookupKey = Buffer.alloc(32, 7);
const idempotencySecret = Buffer.alloc(32, 11);
const trackingSecret = Buffer.alloc(32, 22);
const createdAt = new Date('2026-11-27T00:00:00Z');

function idempotencyService({
  clock = createdAt,
  idempotencyKey = idempotencySecret,
  trackingKey = trackingSecret,
  trackingVersion = 1,
} = {}) {
  return createIdempotencyService({
    idempotencyKeyProvider: () => ({ keyVersion: 1, key: idempotencyKey }),
    trackingDerivationKeyProvider: (version) => {
      if (version !== undefined && version !== trackingVersion) {
        throw new Error('unexpected key version');
      }
      return { keyVersion: trackingVersion, key: trackingKey };
    },
    now: () => clock,
  });
}

function recordFrom(prepared, overrides = {}) {
  return {
    keyVersion: prepared.keyVersion,
    payloadFingerprint: prepared.payloadFingerprint,
    trackingDerivationKeyVersion: prepared.trackingDerivationKeyVersion,
    expiresAt: prepared.expiresAt,
    request: { id: requestId, status: 'new', createdAt },
    ...overrides,
  };
}

describe('idempotency cryptography and lifecycle', () => {
  it('derives stable digests, fingerprints, and tracking codes', () => {
    const service = idempotencyService();
    const first = service.prepare({ rawKey: idempotencyKey, centerId, text });
    const second = service.prepare({ rawKey: idempotencyKey, centerId, text });

    expect(first.keyDigest).toEqual(second.keyDigest);
    expect(first.keyDigest).toHaveLength(32);
    expect(first.payloadFingerprint).toEqual(second.payloadFingerprint);
    expect(first.trackingCode).toBe(second.trackingCode);
    expect(first.trackingCode).toMatch(
      /^MZ-[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{4}-[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{4}-[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{4}$/,
    );
    expect(JSON.stringify(first)).not.toContain(text);
  });

  it('uses separate derivation keys and payload binding', () => {
    const first = idempotencyService().prepare({
      rawKey: idempotencyKey,
      centerId,
      text,
    });
    const differentTrackingKey = idempotencyService({
      trackingKey: Buffer.alloc(32, 23),
    }).prepare({ rawKey: idempotencyKey, centerId, text });
    const differentText = idempotencyService().prepare({
      rawKey: idempotencyKey,
      centerId,
      text: `${text} اليوم`,
    });
    const differentCenter = idempotencyService().prepare({
      rawKey: idempotencyKey,
      centerId: requestId,
      text,
    });

    expect(differentTrackingKey.trackingCode).not.toBe(first.trackingCode);
    expect(differentTrackingKey.keyDigest).toEqual(first.keyDigest);
    expect(differentText.payloadFingerprint).not.toEqual(
      first.payloadFingerprint,
    );
    expect(differentCenter.payloadFingerprint).not.toEqual(
      first.payloadFingerprint,
    );
  });

  it('rejects invalid keys, payload reuse, and expired retries safely', () => {
    const service = idempotencyService();
    expect(() =>
      service.prepare({ rawKey: 'weak-key', centerId, text }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_IDEMPOTENCY_KEY' }));

    const prepared = service.prepare({
      rawKey: idempotencyKey,
      centerId,
      text,
    });
    const modified = service.prepare({
      rawKey: idempotencyKey,
      centerId,
      text: `${text} اليوم`,
    });
    expect(() => service.replay(recordFrom(prepared), modified)).toThrow(
      expect.objectContaining({ code: 'IDEMPOTENCY_PAYLOAD_MISMATCH' }),
    );

    const expiredService = idempotencyService({
      clock: new Date('2026-12-28T00:00:01Z'),
    });
    expect(() => expiredService.replay(recordFrom(prepared), prepared)).toThrow(
      expect.objectContaining({ code: 'IDEMPOTENCY_RETRY_EXPIRED' }),
    );
  });

  it('keeps retry, retention, and browser queue windows distinct', () => {
    const service = idempotencyService();
    expect(IDEMPOTENCY_RETRY_DAYS).toBe(30);
    expect(IDEMPOTENCY_RETENTION_DAYS).toBe(90);
    expect(OFFLINE_QUEUE_EXPIRATION_DAYS).toBe(7);
    expect(service.retentionCutoff().toISOString()).toBe(
      '2026-08-29T00:00:00.000Z',
    );
  });
});

describe('request retry behavior', () => {
  it('recovers the exact response after the first HTTP response is lost', async () => {
    const service = idempotencyService();
    const prepared = service.prepare({
      rawKey: idempotencyKey,
      centerId,
      text,
    });
    const transaction = {
      findIdempotencyRecord: vi.fn().mockResolvedValue(recordFrom(prepared)),
    };
    const repository = {
      transaction: vi.fn((operation) => operation(transaction)),
    };
    const aiService = { assessRequest: vi.fn() };
    const requests = createRequestsService(repository, {
      idempotencyService: service,
      aiService,
      trackingKeyProvider: () => ({ keyVersion: 1, key: lookupKey }),
    });

    const result = await requests.submitPublic({
      centerId,
      text,
      idempotencyKey,
    });

    expect(result).toEqual({
      replayed: true,
      data: {
        tracking_code: prepared.trackingCode,
        status: 'new',
        pending_triage: false,
        created_at: createdAt.toISOString(),
        urgent: false,
      },
    });
    expect(aiService.assessRequest).not.toHaveBeenCalled();
  });
});

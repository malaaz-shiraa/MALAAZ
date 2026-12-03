import { createHmac } from 'node:crypto';

import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { createFixedWindowRateLimiter } from '../src/middleware/rate-limit.js';
import { createDefaultAiService } from '../src/modules/ai/index.js';
import { createGuideRepository } from '../src/modules/guide/guide.repository.js';
import { createGuideService } from '../src/modules/guide/guide.service.js';
import { createIdempotencyService } from '../src/modules/idempotency/index.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';
import { createTrackingService } from '../src/modules/tracking/tracking.service.js';
import { normalizeTrackingCode } from '../src/security/tracking-code.js';
import { generateTrackingCode } from '../src/security/tracking-code-generator.js';

const centerId = '11111111-1111-4111-8111-111111111111';
const requestId = '22222222-2222-4222-8222-222222222222';
const key = 'test-only-key-material-of-at-least-32-bytes';
const trackingCode = 'MZ-0123-4567-89AB';
const idempotencyKey = '123e4567-e89b-42d3-a456-426614174000';
const idempotencySecret = Buffer.alloc(32, 1);
const derivationSecret = Buffer.alloc(32, 2);

function publicApp(requestsService) {
  return createApp({
    requestsService,
    centersService: { list: vi.fn(), get: vi.fn() },
    trackingService: { lookup: vi.fn() },
    guideService: { list: vi.fn(), get: vi.fn() },
    submissionRateLimiter: (_request, _response, next) => next(),
  });
}

function successfulTransaction() {
  return {
    findEligibleCenter: vi.fn().mockResolvedValue({ id: centerId }),
    createPublicRequest: vi.fn().mockResolvedValue({
      id: requestId,
      status: 'new',
      createdAt: new Date('2026-11-27T00:00:00Z'),
    }),
    createStatusHistory: vi.fn().mockResolvedValue({}),
    createAiAssessments: vi.fn().mockResolvedValue({ count: 2 }),
    findIdempotencyRecord: vi.fn().mockResolvedValue(null),
    findRequestByTrackingDigest: vi.fn().mockResolvedValue(null),
    createIdempotencyRecord: vi.fn().mockResolvedValue({}),
  };
}

function createPublicService(
  transaction,
  transactionImplementation,
  extraRepository = {},
  aiSpy = {},
) {
  const repository = {
    transaction:
      transactionImplementation ?? ((operation) => operation(transaction)),
    ...extraRepository,
  };
  return createRequestsService(repository, {
    aiService: aiSpy.service ?? {
      assessRequest: vi.fn().mockReturnValue({
        classification: {
          needType: 'medical',
          peopleCount: 3,
          provider: 'mock_classification',
          providerVersion: '1',
          providerMode: 'mock',
        },
        priority: {
          priorityScore: 72,
          priorityReason: 'mock reason',
          provider: 'mock_priority',
          providerVersion: '1',
          providerMode: 'mock',
        },
      }),
    },
    trackingKeyProvider: () => ({ keyVersion: 1, key }),
    idempotencyService: createIdempotencyService({
      idempotencyKeyProvider: () => ({
        keyVersion: 1,
        key: idempotencySecret,
      }),
      trackingDerivationKeyProvider: () => ({
        keyVersion: 1,
        key: derivationSecret,
      }),
      now: () => new Date('2026-11-27T00:00:00Z'),
    }),
  });
}

describe('AI call placement (real provider readiness)', () => {
  it('assesses once, before the transaction, even when the transaction retries', async () => {
    const order = [];
    const assessment = {
      classification: {
        needType: 'water',
        peopleCount: 2,
        provider: 'm',
        providerVersion: '1',
        providerMode: 'mock',
      },
      priority: {
        priorityScore: 51,
        priorityReason: 'r',
        provider: 'm',
        providerVersion: '1',
        providerMode: 'mock',
      },
    };
    const ai = {
      assessRequest: vi.fn(async () => {
        order.push('ai');
        return assessment;
      }),
    };
    const transaction = successfulTransaction();
    let attempts = 0;
    const service = createPublicService(
      transaction,
      async (operation) => {
        order.push('transaction');
        attempts += 1;
        if (attempts === 1)
          throw Object.assign(new Error('serialization'), { code: 'P2034' });
        return operation(transaction);
      },
      { findIdempotencyRecord: vi.fn().mockResolvedValue(null) },
      { service: ai },
    );
    const result = await service.submitPublic({
      centerId,
      text: 'نحتاج مياه لشخصين',
      idempotencyKey,
    });
    expect(result.data.tracking_code).toMatch(/^MZ-/);
    expect(ai.assessRequest).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['ai', 'transaction', 'transaction']);
  });

  it('does not call the AI again when the submission is a replay', async () => {
    const ai = { assessRequest: vi.fn() };
    const service = createPublicService(
      successfulTransaction(),
      () => Promise.reject(new Error('stop after the pre-check')),
      { findIdempotencyRecord: vi.fn().mockResolvedValue({ id: 'existing' }) },
      { service: ai },
    );
    await expect(
      service.submitPublic({ centerId, text: 'نص', idempotencyKey }),
    ).rejects.toThrow('stop after the pre-check');
    expect(ai.assessRequest).not.toHaveBeenCalled();
  });
});

describe('public request submission', () => {
  it('accepts only center_id and Arabic text', async () => {
    const service = {
      submitPublic: vi.fn().mockResolvedValue({
        replayed: false,
        data: { tracking_code: trackingCode },
      }),
    };
    const app = publicApp(service);
    const response = await request(app)
      .post('/api/v1/requests')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        center_id: centerId,
        text: 'نحتاج إلى دواء لثلاثة أشخاص',
      });

    expect(response.status).toBe(201);
    expect(service.submitPublic).toHaveBeenCalledWith({
      centerId,
      text: 'نحتاج إلى دواء لثلاثة أشخاص',
      idempotencyKey,
    });
    expect(response.headers['idempotency-replayed']).toBe('false');
  });

  it('rejects a missing idempotency key before service execution', async () => {
    const service = { submitPublic: vi.fn() };
    const response = await request(publicApp(service))
      .post('/api/v1/requests')
      .send({ center_id: centerId, text: 'نحتاج مساعدة' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(service.submitPublic).not.toHaveBeenCalled();
  });

  it('rejects citizen classification and GPS fields', async () => {
    const service = { submitPublic: vi.fn() };
    const app = publicApp(service);
    const response = await request(app)
      .post('/api/v1/requests')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        center_id: centerId,
        text: 'نحتاج مساعدة',
        need_type: 'food',
        latitude: 30.1,
        longitude: 31.2,
      });

    expect(response.status).toBe(400);
    expect(service.submitPublic).not.toHaveBeenCalled();
  });

  it('rate-limits repeated public submissions', async () => {
    const service = {
      submitPublic: vi.fn().mockResolvedValue({
        replayed: false,
        data: { tracking_code: trackingCode },
      }),
    };
    const app = createApp({
      requestsService: service,
      centersService: { list: vi.fn(), get: vi.fn() },
      trackingService: { lookup: vi.fn() },
      guideService: { list: vi.fn(), get: vi.fn() },
      submissionRateLimiter: createFixedWindowRateLimiter({ limit: 1 }),
    });
    const body = { center_id: centerId, text: 'نحتاج مساعدة' };

    expect(
      (
        await request(app)
          .post('/api/v1/requests')
          .set('Idempotency-Key', idempotencyKey)
          .send(body)
      ).status,
    ).toBe(201);
    const limited = await request(app)
      .post('/api/v1/requests')
      .set('Idempotency-Key', idempotencyKey)
      .send(body);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });

  it('creates request, initial history, and two assessments atomically', async () => {
    const transaction = successfulTransaction();
    const service = createPublicService(transaction);

    const result = await service.submitPublic({
      centerId,
      text: 'نحتاج دواء لعدد 3 أشخاص',
      idempotencyKey,
    });

    expect(result.data.tracking_code).toMatch(/^MZ-/);
    const requestData = transaction.createPublicRequest.mock.calls[0][0];
    expect(requestData).toMatchObject({
      centerId,
      trackingCodeVersion: 2,
      trackingHmacKeyVersion: 1,
      aiNeedType: 'medical',
      aiPeopleCount: 3,
      aiPriorityScore: 72,
      status: 'new',
    });
    expect(requestData.trackingCodeDigest).toEqual(
      createHmac('sha256', key)
        .update(normalizeTrackingCode(result.data.tracking_code))
        .digest(),
    );
    expect(JSON.stringify(requestData)).not.toContain(
      result.data.tracking_code,
    );
    expect(transaction.createStatusHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId,
        fromStatus: null,
        toStatus: 'new',
        actorType: 'system',
      }),
    );
    expect(transaction.createAiAssessments).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          assessmentKind: 'classification',
          providerMode: 'mock',
        }),
        expect.objectContaining({
          assessmentKind: 'priority',
          providerMode: 'mock',
        }),
      ]),
    );
    expect(transaction.createIdempotencyRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        keyDigest: expect.any(Buffer),
        payloadFingerprint: expect.any(Buffer),
        requestId,
      }),
    );
  });

  it('rejects an inactive or non-aid center without writing', async () => {
    const transaction = successfulTransaction();
    transaction.findEligibleCenter.mockResolvedValue(null);
    const service = createPublicService(transaction);

    await expect(
      service.submitPublic({ centerId, text: 'نحتاج مساعدة', idempotencyKey }),
    ).rejects.toMatchObject({ code: 'CENTER_NOT_ELIGIBLE' });
    expect(transaction.createPublicRequest).not.toHaveBeenCalled();
  });

  it('propagates a failed atomic transaction and returns no tracking code', async () => {
    const transaction = successfulTransaction();
    transaction.createStatusHistory.mockRejectedValue(new Error('failed'));
    let rolledBack = false;
    const service = createPublicService(transaction, async (operation) => {
      try {
        return await operation(transaction);
      } catch (error) {
        rolledBack = true;
        throw error;
      }
    });

    await expect(
      service.submitPublic({ centerId, text: 'نحتاج مساعدة', idempotencyKey }),
    ).rejects.toThrow('failed');
    expect(rolledBack).toBe(true);
  });
});

describe('guide and new tracking format', () => {
  it('uses separate deterministic mock providers with explicit provenance', () => {
    const result = createDefaultAiService().assessRequest(
      'نحتاج دواء لعدد 3 أشخاص',
    );

    expect(result.classification).toMatchObject({
      needType: 'medical',
      peopleCount: 3,
      providerMode: 'mock',
    });
    expect(result.priority).toMatchObject({
      providerMode: 'mock',
      priorityScore: expect.any(Number),
      priorityReason: expect.any(String),
    });
  });

  it('generates approved Crockford Base32 tracking codes', () => {
    const codes = new Set(Array.from({ length: 20 }, generateTrackingCode));
    expect(codes.size).toBe(20);
    for (const code of codes) {
      expect(code).toMatch(
        /^MZ-[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{4}-[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{4}-[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{4}$/,
      );
    }
  });

  it('serves all canonical guide articles in source order with review state', async () => {
    const service = createGuideService(createGuideRepository());
    const articles = await service.list({});

    // Audited guide (2 Dec 2026): 31 articles, all reviewed, including the
    // maternal-health category.
    expect(articles).toHaveLength(31);
    expect(
      articles.filter(({ reviewStatus }) => reviewStatus === 'approved'),
    ).toHaveLength(31);
    expect(
      articles.filter(({ category }) => category === 'maternal'),
    ).toHaveLength(5);
    expect(articles[0]).toMatchObject({
      id: 'gd_numbers_01',
      reviewStatus: 'approved',
    });
  });

  it('tracks a newly generated format-version 2 code without exposing private data', async () => {
    const digest = createHmac('sha256', key)
      .update(normalizeTrackingCode(trackingCode))
      .digest();
    const service = createTrackingService(
      {
        findCandidate: vi.fn().mockResolvedValue({
          trackingCodeDigest: digest,
          trackingHmacKeyVersion: 1,
          status: 'new',
          updatedAt: new Date('2026-11-27T00:00:00Z'),
          center: {
            id: centerId,
            name: 'مركز ملاذ',
            city: 'القاهرة',
            governorate: 'القاهرة',
            operationalStatus: 'active',
          },
        }),
      },
      {
        keyProvider: () => [{ keyVersion: 1, formatVersion: 2, key }],
      },
    );

    const result = await service.lookup(trackingCode);
    expect(result).toEqual(
      expect.objectContaining({ status: 'new', center: expect.any(Object) }),
    );
    expect(result).not.toHaveProperty('trackingCodeDigest');
  });

  it('returns chronological status history with times only, never staff notes', async () => {
    const digest = createHmac('sha256', key)
      .update(normalizeTrackingCode(trackingCode))
      .digest();
    const service = createTrackingService(
      {
        findCandidate: vi.fn().mockResolvedValue({
          trackingCodeDigest: digest,
          trackingHmacKeyVersion: 1,
          status: 'rejected',
          createdAt: new Date('2026-11-27T08:00:00Z'),
          updatedAt: new Date('2026-11-28T09:00:00Z'),
          statusHistory: [
            {
              toStatus: 'new',
              createdAt: new Date('2026-11-27T08:00:00Z'),
              reason: 'internal',
              changedByStaffId: 'staff',
            },
            {
              toStatus: 'rejected',
              createdAt: new Date('2026-11-28T09:00:00Z'),
              reason: 'internal note about the household',
            },
          ],
          center: {
            id: centerId,
            name: 'مركز ملاذ',
            city: 'القاهرة',
            governorate: 'القاهرة',
            operationalStatus: 'active',
          },
        }),
      },
      { keyProvider: () => [{ keyVersion: 1, formatVersion: 2, key }] },
    );
    const result = await service.lookup(trackingCode);
    expect(result.submittedAt).toBe('2026-11-27T08:00:00.000Z');
    expect(result.history).toEqual([
      { status: 'new', at: '2026-11-27T08:00:00.000Z' },
      { status: 'rejected', at: '2026-11-28T09:00:00.000Z' },
    ]);
    expect(JSON.stringify(result)).not.toContain('internal');
    expect(JSON.stringify(result)).not.toContain('staff');
  });

  it('flags imported legacy history so its time is not presented as a stage time', async () => {
    const digest = createHmac('sha256', key)
      .update(normalizeTrackingCode(trackingCode))
      .digest();
    const service = createTrackingService(
      {
        findCandidate: vi.fn().mockResolvedValue({
          trackingCodeDigest: digest,
          trackingHmacKeyVersion: 1,
          status: 'delivered',
          createdAt: new Date('2026-11-14T17:52:00Z'),
          updatedAt: new Date('2026-11-15T22:52:00Z'),
          statusHistory: [
            {
              toStatus: 'delivered',
              createdAt: new Date('2026-11-14T17:52:00Z'),
              actorType: 'import',
            },
          ],
          center: {
            id: centerId,
            name: 'مركز ملاذ',
            city: 'القاهرة',
            governorate: 'القاهرة',
            operationalStatus: 'active',
          },
        }),
      },
      { keyProvider: () => [{ keyVersion: 1, formatVersion: 2, key }] },
    );
    const result = await service.lookup(trackingCode);
    expect(result.history).toEqual([
      { status: 'delivered', at: '2026-11-14T17:52:00.000Z', imported: true },
    ]);
    expect(JSON.stringify(result)).not.toContain('actorType');
  });
});

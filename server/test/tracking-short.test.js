import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { createIdempotencyService } from '../src/modules/idempotency/index.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';
import {
  createTrackingService,
  trackingFormatOf,
} from '../src/modules/tracking/tracking.service.js';
import { trackingLookupBodySchema } from '../src/modules/tracking/tracking.schemas.js';
import {
  deriveShortTrackingCode,
  SHORT_CODE_ATTEMPTS,
  SHORT_CODE_SPACE,
  shortTrackingCandidates,
  TRACKING_ALPHABET,
} from '../src/security/short-tracking-code.js';
import { normalizeTrackingCode } from '../src/security/tracking-code.js';
import { createTrackingLookupGuard } from '../src/security/tracking-lookup-guard.js';

const key = Buffer.alloc(32, 22);
const lookupKey = Buffer.alloc(32, 7);
const SHORT = /^MZ-[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{4}$/;
const uuid = (n) => `123e4567-e89b-42d3-a456-${String(n).padStart(12, '0')}`;

describe('short tracking codes: generation', () => {
  it('has the documented alphabet and space (no O, I, L or U)', () => {
    expect(TRACKING_ALPHABET).toHaveLength(32);
    expect(TRACKING_ALPHABET).not.toMatch(/[OILU]/);
    expect(SHORT_CODE_SPACE).toBe(1_038_576);
  });

  it('derives MZ-XXXX codes that are stable per submission and never all digits', () => {
    const first = deriveShortTrackingCode({
      idempotencyKey: uuid(1),
      key,
      keyVersion: 1,
      attempt: 0,
    });
    expect(first).toMatch(SHORT);
    expect(
      deriveShortTrackingCode({
        idempotencyKey: uuid(1),
        key,
        keyVersion: 1,
        attempt: 0,
      }),
    ).toBe(first);
    const candidates = shortTrackingCandidates({
      idempotencyKey: uuid(1),
      key,
      keyVersion: 1,
    });
    expect(candidates.length).toBeGreaterThan(1);
    expect(candidates.length).toBeLessThanOrEqual(SHORT_CODE_ATTEMPTS);
    expect(new Set(candidates).size).toBe(candidates.length);
    for (let n = 0; n < 3000; n += 1) {
      const code = deriveShortTrackingCode({
        idempotencyKey: uuid(n),
        key,
        keyVersion: 1,
        attempt: 0,
      });
      if (code) expect(code).not.toMatch(/^MZ-\d{4}$/);
    }
  });

  it('spreads codes evenly (HMAC of a random key with a server secret)', () => {
    const counts = new Map();
    for (let n = 0; n < 8000; n += 1) {
      const code = deriveShortTrackingCode({
        idempotencyKey: uuid(n),
        key,
        keyVersion: 1,
        attempt: 0,
      });
      if (code) counts.set(code[3], (counts.get(code[3]) ?? 0) + 1);
    }
    expect(counts.size).toBe(32);
    const values = [...counts.values()];
    expect(Math.min(...values)).toBeGreaterThan(150);
    expect(Math.max(...values)).toBeLessThan(350);
    // A different server secret gives unrelated codes.
    expect(
      deriveShortTrackingCode({
        idempotencyKey: uuid(1),
        key: Buffer.alloc(32, 9),
        keyVersion: 1,
        attempt: 0,
      }),
    ).not.toBe(
      deriveShortTrackingCode({
        idempotencyKey: uuid(1),
        key,
        keyVersion: 1,
        attempt: 0,
      }),
    );
  });
});

describe('tracking code input', () => {
  it.each([
    ['mz-7k29', 'MZ7K29'],
    [' MZ 7K29 ', 'MZ7K29'],
    ['MZ–7K29', 'MZ7K29'],
    ['MZ—7K29', 'MZ7K29'],
    ['7k29', 'MZ7K29'],
    ['MZ-٧K٢٩', 'MZ7K29'],
    ['MZ-۷K۲۹', 'MZ7K29'],
    ['mz-oi2l', 'MZ0121'],
    ['MZ-7K9D-4Q2H-X8PM', 'MZ7K9D4Q2HX8PM'],
    ['MZ-1234', 'MZ1234'],
  ])('normalizes %s', (raw, expected) => {
    expect(normalizeTrackingCode(raw)).toBe(expected);
  });

  it('tells the three formats apart', () => {
    expect(trackingFormatOf('MZ1234')).toBe(1);
    expect(trackingFormatOf('MZ7K29')).toBe(3);
    expect(trackingFormatOf('MZ7K9D4Q2HX8PM')).toBe(2);
    for (const bad of ['MZ7K2', 'MZ7K29X', 'MZU7K2', 'MZ', 'XY7K29'])
      expect(trackingFormatOf(normalizeTrackingCode(bad))).toBeNull();
  });

  it('accepts Arabic digits and dash variants at the API boundary, nothing else', () => {
    expect(
      trackingLookupBodySchema.safeParse({ trackingCode: 'MZ–٧K٢٩' }).success,
    ).toBe(true);
    expect(
      trackingLookupBodySchema.safeParse({ trackingCode: 'MZ-7K29;DROP' })
        .success,
    ).toBe(false);
    expect(
      trackingLookupBodySchema.safeParse({ trackingCode: 'MZ-7K29', extra: 1 })
        .success,
    ).toBe(false);
  });
});

// In-memory repository with the same contract as the Prisma one.
function memoryRepository() {
  const requests = [];
  const records = new Map();
  const tx = {
    findIdempotencyRecord: async (digest) =>
      records.get(digest.toString('hex')) ?? null,
    findRequestByTrackingDigest: async (digest) =>
      requests.find((r) => r.trackingCodeDigest.equals(digest)) ?? null,
    findEligibleCenter: async (id) => ({ id }),
    createPublicRequest: async (data) => {
      if (
        requests.some((r) =>
          r.trackingCodeDigest.equals(data.trackingCodeDigest),
        )
      )
        throw Object.assign(new Error('unique'), {
          code: 'P2002',
          meta: { target: ['tracking_code_digest'] },
        });
      const request = {
        id: `r${requests.length}`,
        status: 'new',
        createdAt: new Date(),
        aiPriorityReason: 'x',
        ...data,
      };
      requests.push(request);
      return request;
    },
    createStatusHistory: async () => {},
    createAiAssessments: async () => {},
    createIdempotencyRecord: async (data) => {
      const request = requests.find((r) => r.id === data.requestId);
      records.set(data.keyDigest.toString('hex'), { ...data, request });
    },
  };
  return {
    requests,
    repository: {
      transaction: (op) => op(tx),
      findIdempotencyRecord: tx.findIdempotencyRecord,
    },
  };
}

const ai = {
  assessRequest: vi.fn(async () => ({
    classification: {
      needType: 'water',
      peopleCount: null,
      provider: 'p',
      providerVersion: '1',
      providerMode: 'mock',
    },
    priority: {
      priorityScore: 45,
      priorityReason: 'احتياج مياه',
      provider: 'p',
      providerVersion: '1',
      providerMode: 'mock',
    },
  })),
};
const idempotency = createIdempotencyService({
  idempotencyKeyProvider: () => ({ keyVersion: 1, key: Buffer.alloc(32, 11) }),
  trackingDerivationKeyProvider: () => ({ keyVersion: 1, key }),
});
const service = (repository, trackingCodeFormat) =>
  createRequestsService(repository, {
    aiService: ai,
    idempotencyService: idempotency,
    trackingKeyProvider: () => ({ keyVersion: 1, key: lookupKey }),
    trackingCodeFormat,
  });
const digestOf = (code) =>
  createHmac('sha256', lookupKey)
    .update(normalizeTrackingCode(code), 'utf8')
    .digest();
const centerId = '11111111-1111-4111-8111-111111111111';

describe('short tracking codes: submission', () => {
  it('issues MZ-XXXX (version 3) and replays exactly the same code', async () => {
    const { repository, requests } = memoryRepository();
    const requestsService = service(repository, 'short');
    const first = await requestsService.submitPublic({
      centerId,
      text: 'محتاجين مياه',
      idempotencyKey: uuid(42),
    });
    expect(first.data.tracking_code).toMatch(SHORT);
    expect(requests[0]).toMatchObject({ trackingCodeVersion: 3 });
    expect(
      requests[0].trackingCodeDigest.equals(digestOf(first.data.tracking_code)),
    ).toBe(true);
    expect(JSON.stringify(requests[0])).not.toContain(first.data.tracking_code);
    const again = await requestsService.submitPublic({
      centerId,
      text: 'محتاجين مياه',
      idempotencyKey: uuid(42),
    });
    expect(again).toMatchObject({
      replayed: true,
      data: { tracking_code: first.data.tracking_code },
    });
    expect(requests).toHaveLength(1);
  });

  it('skips candidates already in use and never overwrites a request', async () => {
    const { repository, requests } = memoryRepository();
    const [taken0, taken1, free] = shortTrackingCandidates({
      idempotencyKey: uuid(7),
      key,
      keyVersion: 1,
    });
    for (const code of [taken0, taken1])
      requests.push({
        id: code,
        trackingCodeDigest: digestOf(code),
        trackingCodeVersion: 3,
        text: 'earlier',
      });
    const result = await service(repository, 'short').submitPublic({
      centerId,
      text: 'محتاجين أكل',
      idempotencyKey: uuid(7),
    });
    expect(result.data.tracking_code).toBe(free);
    expect(requests.filter((r) => r.text === 'earlier')).toHaveLength(2);
    const replay = await service(repository, 'short').submitPublic({
      centerId,
      text: 'محتاجين أكل',
      idempotencyKey: uuid(7),
    });
    expect(replay.data.tracking_code).toBe(free);
  });

  it('gives up after the bounded attempts instead of looping', async () => {
    const { repository, requests } = memoryRepository();
    for (const code of shortTrackingCandidates({
      idempotencyKey: uuid(8),
      key,
      keyVersion: 1,
    }))
      requests.push({
        id: code,
        trackingCodeDigest: digestOf(code),
        trackingCodeVersion: 3,
      });
    await expect(
      service(repository, 'short').submitPublic({
        centerId,
        text: 'محتاجين أكل',
        idempotencyKey: uuid(8),
      }),
    ).rejects.toMatchObject({ status: 503, code: 'TRACKING_CODE_UNAVAILABLE' });
  });

  it('keeps the long format by default', async () => {
    const { repository, requests } = memoryRepository();
    const result = await service(repository, undefined).submitPublic({
      centerId,
      text: 'محتاجين مياه',
      idempotencyKey: uuid(9),
    });
    expect(result.data.tracking_code).toMatch(
      /^MZ-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/,
    );
    expect(requests[0].trackingCodeVersion).toBe(2);
  });
});

describe('short tracking codes: lookup and enumeration guard', () => {
  const stored = (code, version) => ({
    trackingCodeDigest: digestOf(code),
    trackingHmacKeyVersion: 1,
    trackingCodeVersion: version,
    status: 'new',
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    statusHistory: [],
    center: {
      id: 'c',
      name: 'مركز',
      city: 'x',
      governorate: 'y',
      operationalStatus: 'active',
    },
  });
  const lookupService = (rows, guard) =>
    createTrackingService(
      {
        findCandidate: async (candidates) =>
          rows.find((row) =>
            candidates.some(
              (c) =>
                c.digest.equals(row.trackingCodeDigest) &&
                c.formatVersion === row.trackingCodeVersion,
            ),
          ) ?? null,
      },
      {
        keyProvider: () =>
          [1, 2, 3].map((formatVersion) => ({
            key: lookupKey,
            keyVersion: 1,
            formatVersion,
          })),
        shortCodeGuard: guard,
      },
    );

  it('finds short, long and legacy codes, in any accepted spelling, without the request text', async () => {
    const tracking = lookupService(
      [
        stored('MZ-7K29', 3),
        stored('MZ-7K9D-4Q2H-X8PM', 2),
        stored('MZ-1234', 1),
      ],
      createTrackingLookupGuard(),
    );
    for (const code of [
      'mz-7k29',
      '7K29',
      'MZ–٧K٢٩',
      'MZ 7K9D 4Q2H X8PM',
      'mz-1234',
    ]) {
      const result = await tracking.lookup(code, { client: 'a' });
      expect(Object.keys(result).sort()).toEqual([
        'center',
        'history',
        'pendingTriage',
        'status',
        'submittedAt',
        'updatedAt',
      ]);
    }
    await expect(
      tracking.lookup('MZ-7K2', { client: 'a' }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_TRACKING_CODE' });
  });

  it('limits wrong short codes per client, then globally, without blocking long codes', async () => {
    let time = 0;
    const guard = createTrackingLookupGuard({
      globalFailures: 8,
      clientFailures: 3,
      windowMs: 60_000,
      cooldownMs: 60_000,
      now: () => time,
    });
    const tracking = lookupService(
      [stored('MZ-7K29', 3), stored('MZ-7K9D-4Q2H-X8PM', 2)],
      guard,
    );
    const miss = (client) => tracking.lookup('MZ-ZZZZ', { client });
    for (let i = 0; i < 3; i += 1)
      await expect(miss('a')).rejects.toMatchObject({ status: 404 });
    await expect(miss('a')).rejects.toMatchObject({
      status: 429,
      code: 'TRACKING_TEMPORARILY_LIMITED',
    });
    // Many addresses: the global budget stops short-code lookups for everyone.
    for (const client of ['b', 'c', 'd', 'e', 'f'])
      await miss(client).catch(() => {});
    await expect(
      tracking.lookup('MZ-7K29', { client: 'new' }),
    ).rejects.toMatchObject({ status: 429 });
    // Long codes keep working; after the cooldown short ones work again.
    await expect(
      tracking.lookup('MZ-7K9D-4Q2H-X8PM', { client: 'new' }),
    ).resolves.toMatchObject({ status: 'new' });
    time += 61_000;
    await expect(
      tracking.lookup('MZ-7K29', { client: 'new' }),
    ).resolves.toMatchObject({ status: 'new' });
  });

  it('does not count successful lookups as failures', async () => {
    const guard = createTrackingLookupGuard({
      globalFailures: 2,
      clientFailures: 2,
    });
    const tracking = lookupService([stored('MZ-7K29', 3)], guard);
    for (let i = 0; i < 10; i += 1)
      await tracking.lookup('MZ-7K29', { client: 'a' });
    expect(guard.check('a')).toBe(0);
  });
});

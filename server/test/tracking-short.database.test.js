import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { disconnectDatabase, prisma } from '../src/database/prisma.js';
import { createIdempotencyService } from '../src/modules/idempotency/index.js';
import { createRequestsRepository } from '../src/modules/requests/requests.repository.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';
import { createTrackingRepository } from '../src/modules/tracking/tracking.repository.js';
import { createTrackingService } from '../src/modules/tracking/tracking.service.js';
import { shortTrackingCandidates } from '../src/security/short-tracking-code.js';
import { normalizeTrackingCode } from '../src/security/tracking-code.js';
import { createTrackingLookupGuard } from '../src/security/tracking-lookup-guard.js';
import {
  assertRehearsalDatabase,
  REQUEST_HISTORY_TRIGGERS,
  withTriggersDisabled,
} from './helpers/database-triggers.js';

// Opt-in, rehearsal database only: short codes against the real unique
// constraint, exact replay, and compatibility with long codes.
const enabled = process.env.MALAZ_RUN_TRACKING_SHORT_DATABASE_TESTS === '1';
const marker = randomUUID().slice(0, 8);
const lookupKey = Buffer.alloc(32, 71);
const derivationKey = Buffer.alloc(32, 72);
const ai = {
  assessRequest: async () => ({
    classification: {
      needType: 'water',
      peopleCount: null,
      provider: 'test',
      providerVersion: '1',
      providerMode: 'mock',
    },
    priority: {
      priorityScore: 45,
      priorityReason: 'احتياج مياه',
      provider: 'test',
      providerVersion: '1',
      providerMode: 'mock',
    },
  }),
};
const idempotency = createIdempotencyService({
  idempotencyKeyProvider: () => ({ keyVersion: 1, key: Buffer.alloc(32, 73) }),
  trackingDerivationKeyProvider: () => ({ keyVersion: 1, key: derivationKey }),
});
const requests = (format) =>
  createRequestsService(createRequestsRepository(prisma), {
    aiService: ai,
    idempotencyService: idempotency,
    trackingKeyProvider: () => ({ keyVersion: 1, key: lookupKey }),
    trackingCodeFormat: format,
  });
const tracking = createTrackingService(createTrackingRepository(prisma), {
  keyProvider: () =>
    [1, 2, 3].map((formatVersion) => ({
      key: lookupKey,
      keyVersion: 1,
      formatVersion,
    })),
  shortCodeGuard: createTrackingLookupGuard({
    globalFailures: 3,
    clientFailures: 3,
  }),
});
let center;

describe.skipIf(!enabled)('short tracking codes on PostgreSQL', () => {
  beforeAll(async () => {
    await assertRehearsalDatabase(prisma);
    center = await prisma.center.create({
      data: {
        sourceId: `short_code_${marker}`,
        name: `Short code QA ${marker}`,
        centerType: 'aid_center',
        latitude: 30.05,
        longitude: 31.24,
        governorate: 'القاهرة',
        city: 'القاهرة',
        source: 'isolated_test',
        operationalStatus: 'active',
      },
    });
  });
  afterAll(async () => {
    if (center) {
      await withTriggersDisabled(prisma, REQUEST_HISTORY_TRIGGERS, async () => {
        const ids = (
          await prisma.assistanceRequest.findMany({
            where: { centerId: center.id },
            select: { id: true },
          })
        ).map((r) => r.id);
        await prisma.idempotencyRecord.deleteMany({
          where: { requestId: { in: ids } },
        });
        await prisma.assistanceRequest.deleteMany({
          where: { id: { in: ids } },
        });
      });
      await prisma.center.delete({ where: { id: center.id } });
    }
    await disconnectDatabase();
  });

  it('skips a candidate already stored, never overwrites it, and replays exactly', async () => {
    const key = randomUUID();
    const [first, second] = shortTrackingCandidates({
      idempotencyKey: key,
      key: derivationKey,
      keyVersion: 1,
    });
    // An existing request already holds the first candidate.
    const blocker = await requests('short').submitPublic({
      centerId: center.id,
      text: `blocker ${marker}`,
      idempotencyKey: randomUUID(),
    });
    await prisma.assistanceRequest.updateMany({
      where: { requestText: `blocker ${marker}` },
      data: {
        trackingCodeDigest: createHmac('sha256', lookupKey)
          .update(normalizeTrackingCode(first), 'utf8')
          .digest(),
      },
    });
    const result = await requests('short').submitPublic({
      centerId: center.id,
      text: `short ${marker}`,
      idempotencyKey: key,
    });
    expect(result.data.tracking_code).toBe(second);
    const blockerRow = await prisma.assistanceRequest.findFirst({
      where: { requestText: `blocker ${marker}` },
    });
    expect(blockerRow.trackingCodeVersion).toBe(3);
    const again = await requests('short').submitPublic({
      centerId: center.id,
      text: `short ${marker}`,
      idempotencyKey: key,
    });
    expect(again).toMatchObject({
      replayed: true,
      data: { tracking_code: second },
    });
    expect(
      await prisma.assistanceRequest.count({
        where: { requestText: `short ${marker}` },
      }),
    ).toBe(1);
    expect(blocker.data.tracking_code).toMatch(/^MZ-[0-9A-Z]{4}$/);
  });

  it('looks up short and long codes side by side', async () => {
    const short = await requests('short').submitPublic({
      centerId: center.id,
      text: `s2 ${marker}`,
      idempotencyKey: randomUUID(),
    });
    const long = await requests('long').submitPublic({
      centerId: center.id,
      text: `l2 ${marker}`,
      idempotencyKey: randomUUID(),
    });
    expect(long.data.tracking_code).toMatch(
      /^MZ-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/,
    );
    await expect(
      tracking.lookup(short.data.tracking_code.toLowerCase(), { client: 'a' }),
    ).resolves.toMatchObject({ status: 'new' });
    await expect(
      tracking.lookup(long.data.tracking_code, { client: 'a' }),
    ).resolves.toMatchObject({ status: 'new' });
  });

  it('rejects unknown short codes and then pauses short lookups', async () => {
    for (let i = 0; i < 3; i += 1)
      await expect(
        tracking.lookup('MZ-ZZZZ', { client: `x${i}` }),
      ).rejects.toMatchObject({ status: 404 });
    await expect(
      tracking.lookup('MZ-ZZZY', { client: 'y' }),
    ).rejects.toMatchObject({ status: 429 });
  });
});

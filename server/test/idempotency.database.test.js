import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { disconnectDatabase, prisma } from '../src/database/prisma.js';
import { createDefaultAiService } from '../src/modules/ai/index.js';
import { createIdempotencyService } from '../src/modules/idempotency/index.js';
import { createRequestsRepository } from '../src/modules/requests/requests.repository.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';
import {
  REQUEST_HISTORY_TRIGGERS,
  withTriggersDisabled,
} from './helpers/database-triggers.js';

const runDatabaseTests =
  process.env.MALAZ_RUN_IDEMPOTENCY_DATABASE_TESTS === '1';
// Unique per run, like every other database suite. With a fixed center and
// fixed keys, two overlapping runs (or the leftovers of an interrupted one)
// shared the same rows: one run replayed the other's submissions and
// deleted its requests in cleanup.
const marker = randomUUID().slice(0, 8);
const sourceId = `test_idempotency_${marker}`;
const firstKey = randomUUID();
const secondKey = randomUUID();
const thirdKey = randomUUID();
let centerId;

function requestsService() {
  return createRequestsService(createRequestsRepository(prisma), {
    aiService: createDefaultAiService(),
    trackingKeyProvider: () => ({ keyVersion: 1, key: Buffer.alloc(32, 31) }),
    idempotencyService: createIdempotencyService({
      idempotencyKeyProvider: () => ({
        keyVersion: 1,
        key: Buffer.alloc(32, 32),
      }),
      trackingDerivationKeyProvider: () => ({
        keyVersion: 1,
        key: Buffer.alloc(32, 33),
      }),
    }),
  });
}

async function removeTestRequests() {
  const requests = await prisma.assistanceRequest.findMany({
    where: { centerId },
    select: { id: true },
  });
  const requestIds = requests.map(({ id }) => id);
  if (requestIds.length > 0) {
    await prisma.idempotencyRecord.deleteMany({
      where: { requestId: { in: requestIds } },
    });
    // Deleting a request cascades to its (append-only) status history.
    await withTriggersDisabled(prisma, REQUEST_HISTORY_TRIGGERS, () =>
      prisma.assistanceRequest.deleteMany({
        where: { id: { in: requestIds } },
      }),
    );
  }
}

describe.skipIf(!runDatabaseTests)('PostgreSQL idempotency concurrency', () => {
  beforeAll(async () => {
    const database = await prisma.$queryRaw`SELECT current_database() AS name`;
    if (database[0]?.name !== 'malaz_migration_rehearsal') {
      throw new Error(
        'Idempotency database tests require the rehearsal database',
      );
    }
    const center = await prisma.center.create({
      data: {
        sourceId,
        name: `Idempotency Test Center ${marker}`,
        centerType: 'aid_center',
        latitude: 30.0444,
        longitude: 31.2357,
        governorate: 'القاهرة',
        city: 'القاهرة',
        source: 'isolated_test',
        managedBy: 'MALAZ tests',
        operationalStatus: 'active',
      },
      select: { id: true },
    });
    centerId = center.id;
  });

  afterEach(removeTestRequests);

  afterAll(async () => {
    if (centerId) {
      await removeTestRequests();
      await prisma.center.delete({ where: { id: centerId } });
    }
    await disconnectDatabase();
  });

  it('creates exactly one request for simultaneous identical keys', async () => {
    const service = requestsService();
    const input = {
      centerId,
      text: 'نحتاج مياه لثلاثة أشخاص',
      idempotencyKey: firstKey,
    };

    const results = await Promise.all([
      service.submitPublic(input),
      service.submitPublic(input),
    ]);

    expect(results.map(({ replayed }) => replayed).sort()).toEqual([
      false,
      true,
    ]);
    expect(results[0].data).toEqual(results[1].data);
    expect(await prisma.assistanceRequest.count({ where: { centerId } })).toBe(
      1,
    );
    const request = await prisma.assistanceRequest.findFirstOrThrow({
      where: { centerId },
      select: {
        id: true,
        _count: { select: { statusHistory: true, aiAssessments: true } },
      },
    });
    expect(request._count).toEqual({ statusHistory: 1, aiAssessments: 2 });
    expect(
      await prisma.idempotencyRecord.count({
        where: { requestId: request.id },
      }),
    ).toBe(1);
  });

  it('creates independent requests for simultaneous different keys', async () => {
    const service = requestsService();
    const common = { centerId, text: 'نحتاج غذاء' };

    const results = await Promise.all([
      service.submitPublic({ ...common, idempotencyKey: secondKey }),
      service.submitPublic({ ...common, idempotencyKey: thirdKey }),
    ]);

    expect(results.every(({ replayed }) => !replayed)).toBe(true);
    expect(results[0].data.tracking_code).not.toBe(
      results[1].data.tracking_code,
    );
    expect(await prisma.assistanceRequest.count({ where: { centerId } })).toBe(
      2,
    );
    // Scoped to this test's center: the isolated database may also hold
    // records from other (e.g. demo) use.
    expect(
      await prisma.idempotencyRecord.count({
        where: { request: { centerId } },
      }),
    ).toBe(2);
  });

  it('rolls back fully when AI assessment fails', async () => {
    const service = createRequestsService(createRequestsRepository(prisma), {
      aiService: {
        assessRequest() {
          throw new Error('controlled AI failure');
        },
      },
      trackingKeyProvider: () => ({ keyVersion: 1, key: Buffer.alloc(32, 31) }),
      idempotencyService: createIdempotencyService({
        idempotencyKeyProvider: () => ({
          keyVersion: 1,
          key: Buffer.alloc(32, 32),
        }),
        trackingDerivationKeyProvider: () => ({
          keyVersion: 1,
          key: Buffer.alloc(32, 33),
        }),
      }),
    });

    await expect(
      service.submitPublic({
        centerId,
        text: 'نحتاج دواء',
        idempotencyKey: firstKey,
      }),
    ).rejects.toThrow('controlled AI failure');
    expect(await prisma.assistanceRequest.count({ where: { centerId } })).toBe(
      0,
    );
    // Scoped to this test's center: the isolated database may also hold
    // records from other (e.g. demo) use.
    expect(
      await prisma.idempotencyRecord.count({
        where: { request: { centerId } },
      }),
    ).toBe(0);
  });
});

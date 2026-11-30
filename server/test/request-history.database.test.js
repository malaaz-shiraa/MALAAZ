import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Prisma } from '../src/generated/prisma/index.js';
import { disconnectDatabase, prisma } from '../src/database/prisma.js';
import { createDefaultAiService } from '../src/modules/ai/index.js';
import { createIdempotencyService } from '../src/modules/idempotency/index.js';
import { createRequestsRepository } from '../src/modules/requests/requests.repository.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';
import {
  assertRehearsalDatabase,
  REQUEST_HISTORY_TRIGGERS,
  withTriggersDisabled,
} from './helpers/database-triggers.js';

// Opt-in, and only against the isolated rehearsal database.
const enabled = process.env.MALAZ_RUN_REQUEST_HISTORY_DATABASE_TESTS === '1';
const marker = randomUUID().slice(0, 8);
const created = { staff: [], organizations: [], centers: [], requests: [] };
let orgA;
let orgB;
let centerA1;
let centerA2;
let adminA;
let operatorA;
let adminB;
let platform;

const service = createRequestsService(createRequestsRepository(prisma), {
  aiService: createDefaultAiService(),
  trackingKeyProvider: () => ({ keyVersion: 1, key: Buffer.alloc(32, 41) }),
  idempotencyService: createIdempotencyService({
    idempotencyKeyProvider: () => ({
      keyVersion: 1,
      key: Buffer.alloc(32, 42),
    }),
    trackingDerivationKeyProvider: () => ({
      keyVersion: 1,
      key: Buffer.alloc(32, 43),
    }),
  }),
});

const member = (staff, role, organization) => ({
  staffUserId: staff.id,
  platformAdmin: false,
  organizationIds: [organization.id],
  organizations: [{ id: organization.id, name: organization.name, role }],
});

async function staffUser(label, isPlatformAdmin = false) {
  const row = await prisma.staffUser.create({
    data: {
      usernameNormalized: `history.${label}.${marker}`,
      displayName: label,
      passwordHash: 'test-only-noncredential',
      isPlatformAdmin,
    },
  });
  created.staff.push(row.id);
  return row;
}

async function center(label, organizationId) {
  const row = await prisma.center.create({
    data: {
      sourceId: `request_history_${label}_${marker}`,
      name: `Request history QA ${label}`,
      centerType: 'aid_center',
      latitude: 30.05,
      longitude: 31.24,
      governorate: 'القاهرة',
      city: 'القاهرة',
      source: 'isolated_test',
      operationalStatus: 'active',
      organizationId,
    },
  });
  created.centers.push(row.id);
  return row;
}

async function newRequest(centerRow) {
  const result = await service.submitPublic({
    centerId: centerRow.id,
    text: `request history QA ${marker}`,
    idempotencyKey: randomUUID(),
  });
  const row = await prisma.assistanceRequest.findFirst({
    where: { centerId: centerRow.id },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  created.requests.push(row.id);
  // A known previous score for the priority-override path.
  await prisma.assistanceRequest.update({
    where: { id: row.id },
    data: { aiPriorityScore: 40 },
  });
  expect(result.data).toBeDefined();
  return row.id;
}

const historyCounts = async (requestId) => ({
  status: await prisma.requestStatusHistory.count({ where: { requestId } }),
  assignment: await prisma.requestAssignmentHistory.count({
    where: { requestId },
  }),
  overrides: await prisma.requestPriorityOverride.count({
    where: { requestId },
  }),
});

async function cleanup() {
  await withTriggersDisabled(prisma, REQUEST_HISTORY_TRIGGERS, async () => {
    await prisma.idempotencyRecord.deleteMany({
      where: { requestId: { in: created.requests } },
    });
    await prisma.assistanceRequest.deleteMany({
      where: { id: { in: created.requests } },
    });
  });
  await prisma.center.deleteMany({ where: { id: { in: created.centers } } });
  await prisma.organization.deleteMany({
    where: { id: { in: created.organizations } },
  });
  await prisma.staffUser.deleteMany({ where: { id: { in: created.staff } } });
}

describe.skipIf(!enabled)('PostgreSQL request history and scoping', () => {
  beforeAll(async () => {
    await assertRehearsalDatabase(prisma);
    orgA = await prisma.organization.create({
      data: { name: `History A ${marker}` },
    });
    orgB = await prisma.organization.create({
      data: { name: `History B ${marker}` },
    });
    created.organizations.push(orgA.id, orgB.id);
    centerA1 = await center('a1', orgA.id);
    centerA2 = await center('a2', orgA.id);
    adminA = member(await staffUser('admin.a'), 'ngo_admin', orgA);
    operatorA = member(await staffUser('operator.a'), 'ngo_operator', orgA);
    adminB = member(await staffUser('admin.b'), 'ngo_admin', orgB);
    const platformUser = await staffUser('platform', true);
    platform = {
      staffUserId: platformUser.id,
      platformAdmin: true,
      organizationIds: [],
      organizations: [],
    };
  });

  afterAll(async () => {
    if (orgA) await cleanup();
    await disconnectDatabase();
  });

  it('still records history through the normal workflow', async () => {
    const id = await newRequest(centerA1);
    const before = await historyCounts(id);
    await service.changeStatus({
      id,
      nextStatus: 'in_review',
      actor: operatorA,
    });
    await service.reassign({
      id,
      centerId: centerA2.id,
      reason: 'closer center',
      actor: adminA,
    });
    await service.overridePriority({
      id,
      score: 90,
      reason: 'medical urgency',
      actor: adminA,
    });
    expect(await historyCounts(id)).toEqual({
      status: before.status + 1,
      assignment: before.assignment + 1,
      overrides: before.overrides + 1,
    });
  });

  it('answers another organization exactly like a missing request', async () => {
    const id = await newRequest(centerA1);
    const before = await historyCounts(id);
    const missing = randomUUID();
    const attempts = [
      (target) =>
        service.changeStatus({
          id: target,
          nextStatus: 'in_review',
          actor: adminB,
        }),
      (target) => service.reject({ id: target, reason: 'x', actor: adminB }),
      (target) => service.cancel({ id: target, reason: 'x', actor: adminB }),
      (target) =>
        service.reassign({
          id: target,
          centerId: centerA2.id,
          reason: 'x',
          actor: adminB,
        }),
      (target) =>
        service.overridePriority({
          id: target,
          score: 1,
          reason: 'x',
          actor: adminB,
        }),
      (target) => service.listEligibleCenters(target, adminB),
      (target) => service.get(target, adminB),
    ];
    for (const attempt of attempts) {
      const foreign = await attempt(id).catch((error) => error);
      const absent = await attempt(missing).catch((error) => error);
      expect(foreign).toMatchObject({ status: 404, code: 'NOT_FOUND' });
      expect(absent).toMatchObject({ status: 404, code: 'NOT_FOUND' });
      expect(foreign.message).toBe(absent.message);
    }
    expect(await historyCounts(id)).toEqual(before);
    // The platform administrator still reaches every request.
    await expect(
      service.changeStatus({ id, nextStatus: 'in_review', actor: platform }),
    ).resolves.toMatchObject({ status: 'in_review' });
  });

  it('rejects UPDATE, DELETE and TRUNCATE on every request history table', async () => {
    const id = await newRequest(centerA1);
    await service.changeStatus({ id, nextStatus: 'in_review', actor: adminA });
    await service.reassign({
      id,
      centerId: centerA2.id,
      reason: 'move',
      actor: adminA,
    });
    await service.overridePriority({
      id,
      score: 70,
      reason: 'raise',
      actor: adminA,
    });
    const immutable = /request history is immutable/;
    const status = await prisma.requestStatusHistory.findFirst({
      where: { requestId: id },
    });
    const assignment = await prisma.requestAssignmentHistory.findFirst({
      where: { requestId: id },
    });
    const override = await prisma.requestPriorityOverride.findFirst({
      where: { requestId: id },
    });

    await expect(
      prisma.requestStatusHistory.update({
        where: { id: status.id },
        data: { reason: 'tampered' },
      }),
    ).rejects.toThrow(immutable);
    await expect(
      prisma.requestStatusHistory.delete({ where: { id: status.id } }),
    ).rejects.toThrow(immutable);
    await expect(
      prisma.requestAssignmentHistory.update({
        where: { id: assignment.id },
        data: { reason: 'tampered' },
      }),
    ).rejects.toThrow(immutable);
    await expect(
      prisma.requestAssignmentHistory.delete({ where: { id: assignment.id } }),
    ).rejects.toThrow(immutable);
    await expect(
      prisma.requestPriorityOverride.update({
        where: { id: override.id },
        data: { newScore: 1 },
      }),
    ).rejects.toThrow(immutable);
    await expect(
      prisma.requestPriorityOverride.delete({ where: { id: override.id } }),
    ).rejects.toThrow(immutable);
    for (const table of [
      'request_status_history',
      'request_assignment_history',
      'request_priority_overrides',
    ]) {
      await expect(
        prisma.$executeRaw`DELETE FROM ${Prisma.raw(`"${table}"`)} WHERE request_id = ${id}::uuid`,
      ).rejects.toThrow(immutable);
      await expect(
        prisma.$executeRawUnsafe(`TRUNCATE "${table}"`),
      ).rejects.toThrow(immutable);
    }
  });

  it('refuses to delete a request together with its history', async () => {
    const id = await newRequest(centerA1);
    // The idempotency record RESTRICTs deletion on its own; remove it so the
    // only thing standing in the way is the history trigger.
    await prisma.idempotencyRecord.deleteMany({ where: { requestId: id } });
    await expect(
      prisma.assistanceRequest.delete({ where: { id } }),
    ).rejects.toThrow(/request history is immutable/);
    expect(await prisma.assistanceRequest.count({ where: { id } })).toBe(1);
  });
});

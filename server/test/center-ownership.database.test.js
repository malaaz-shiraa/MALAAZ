import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, prisma } from '../src/database/prisma.js';
import { createCenterOwnershipService } from '../src/modules/center-ownership/center-ownership.service.js';

const enabled = process.env.MALAZ_RUN_OWNERSHIP_DATABASE_TESTS === '1';
const marker = randomUUID();
let actor;
let firstOrganization;
let secondOrganization;
let center;
const service = createCenterOwnershipService(prisma);
const actorContext = () => ({ staffUserId: actor.id, platformAdmin: true });

async function cleanup() {
  if (!actor) return;
  await prisma.$executeRawUnsafe(
    'ALTER TABLE administrative_audit_logs DISABLE TRIGGER administrative_audit_logs_immutable',
  );
  await prisma.$executeRawUnsafe(
    'ALTER TABLE center_ownership_history DISABLE TRIGGER center_ownership_history_immutable',
  );
  try {
    await prisma.administrativeAuditLog.deleteMany({
      where: { actorStaffId: actor.id },
    });
    await prisma.centerOwnershipHistory.deleteMany({
      where: { changedByStaffId: actor.id },
    });
    if (center) await prisma.center.deleteMany({ where: { id: center.id } });
    await prisma.organization.deleteMany({
      where: {
        id: {
          in: [firstOrganization?.id, secondOrganization?.id].filter(Boolean),
        },
      },
    });
    await prisma.staffUser.deleteMany({ where: { id: actor.id } });
  } finally {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE center_ownership_history ENABLE TRIGGER center_ownership_history_immutable',
    );
    await prisma.$executeRawUnsafe(
      'ALTER TABLE administrative_audit_logs ENABLE TRIGGER administrative_audit_logs_immutable',
    );
  }
}

describe.skipIf(!enabled)('PostgreSQL center ownership workflow', () => {
  beforeAll(async () => {
    const database = await prisma.$queryRaw`SELECT current_database() AS name`;
    if (database[0]?.name !== 'malaz_migration_rehearsal')
      throw new Error(
        'Ownership database tests require the rehearsal database',
      );
    actor = await prisma.staffUser.create({
      data: {
        usernameNormalized: `ownership.${marker}`,
        displayName: 'Ownership QA',
        passwordHash: 'test-only-noncredential',
        isPlatformAdmin: true,
      },
    });
    firstOrganization = await prisma.organization.create({
      data: { name: `Ownership A ${marker}` },
    });
    secondOrganization = await prisma.organization.create({
      data: { name: `Ownership B ${marker}` },
    });
    center = await prisma.center.create({
      data: {
        sourceId: `ownership_${marker}`,
        name: 'Ownership QA Center',
        centerType: 'aid_center',
        latitude: 30.0444,
        longitude: 31.2357,
        governorate: 'القاهرة',
        city: 'القاهرة',
        source: 'isolated_test',
        operationalStatus: 'active',
      },
    });
  });
  afterAll(async () => {
    await cleanup();
    await disconnectDatabase();
  });

  it('assigns, changes, and removes ownership with immutable audit history', async () => {
    await service.change({
      centerId: center.id,
      organizationId: firstOrganization.id,
      reason: 'Initial explicit assignment',
      actor: actorContext(),
    });
    await service.change({
      centerId: center.id,
      organizationId: secondOrganization.id,
      reason: 'Approved ownership change',
      actor: actorContext(),
    });
    const result = await service.change({
      centerId: center.id,
      organizationId: null,
      reason: 'Approved ownership removal',
      actor: actorContext(),
    });
    expect(result.organization).toBeNull();
    expect(result.history).toHaveLength(3);
    expect(
      await prisma.administrativeAuditLog.count({
        where: { actorStaffId: actor.id, action: 'center_ownership_changed' },
      }),
    ).toBe(3);
    await expect(
      prisma.centerOwnershipHistory.update({
        where: { id: result.history[0].id },
        data: { reason: 'tampered' },
      }),
    ).rejects.toThrow(/immutable/);
  });

  it('rolls back when the target organization does not exist', async () => {
    const before = await prisma.centerOwnershipHistory.count({
      where: { centerId: center.id },
    });
    await expect(
      service.change({
        centerId: center.id,
        organizationId: randomUUID(),
        reason: 'Must fail',
        actor: actorContext(),
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      await prisma.centerOwnershipHistory.count({
        where: { centerId: center.id },
      }),
    ).toBe(before);
    expect(
      (
        await prisma.center.findUnique({
          where: { id: center.id },
          select: { organizationId: true },
        })
      ).organizationId,
    ).toBeNull();
  });

  it('rejects no-op and concurrent ownership changes', async () => {
    await service.change({
      centerId: center.id,
      organizationId: firstOrganization.id,
      reason: 'Concurrency baseline',
      actor: actorContext(),
    });
    await expect(
      service.change({
        centerId: center.id,
        organizationId: firstOrganization.id,
        reason: 'No-op',
        actor: actorContext(),
      }),
    ).rejects.toMatchObject({ status: 409 });
    await service.change({
      centerId: center.id,
      organizationId: null,
      reason: 'Reset before race',
      actor: actorContext(),
    });
    const outcomes = await Promise.allSettled([
      service.change({
        centerId: center.id,
        organizationId: firstOrganization.id,
        reason: 'Concurrent A',
        actor: actorContext(),
      }),
      service.change({
        centerId: center.id,
        organizationId: secondOrganization.id,
        reason: 'Concurrent B',
        actor: actorContext(),
      }),
    ]);
    expect(
      outcomes.filter(({ status }) => status === 'fulfilled'),
    ).toHaveLength(1);
    expect(outcomes.filter(({ status }) => status === 'rejected')).toHaveLength(
      1,
    );
  });
});

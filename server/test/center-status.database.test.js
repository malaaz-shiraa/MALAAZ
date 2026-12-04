import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { disconnectDatabase, prisma } from '../src/database/prisma.js';
import { createCenterOwnershipService } from '../src/modules/center-ownership/center-ownership.service.js';
import { createRequestsRepository } from '../src/modules/requests/requests.repository.js';

// Opt-in, and only against the isolated rehearsal database.
const enabled = process.env.MALAZ_RUN_CENTER_STATUS_DATABASE_TESTS === '1';
const marker = randomUUID();
const service = createCenterOwnershipService(prisma);
const eligibility = createRequestsRepository(prisma);
const created = { staff: [], organizations: [], centers: [] };
let orgA;
let orgB;
let centerA;
let centerB;
let adminA;
let imported;

const actor = (staff, role, organization) => ({
  staffUserId: staff.id,
  platformAdmin: false,
  organizationIds: [organization.id],
  organizations: [{ id: organization.id, name: organization.name, role }],
});

async function staffUser(label) {
  const user = await prisma.staffUser.create({
    data: {
      usernameNormalized: `${label}.${marker}`,
      displayName: label,
      passwordHash: 'test-only-noncredential',
    },
  });
  created.staff.push(user.id);
  return user;
}

async function center(label, organizationId) {
  const row = await prisma.center.create({
    data: {
      sourceId: `center_status_${label}_${marker}`,
      name: `Center status QA ${label}`,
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

async function cleanup() {
  const triggers = [
    ['administrative_audit_logs', 'administrative_audit_logs_immutable'],
    ['center_status_history', 'center_status_history_immutable'],
  ];
  for (const [table, trigger] of triggers)
    await prisma.$executeRawUnsafe(
      `ALTER TABLE ${table} DISABLE TRIGGER ${trigger}`,
    );
  try {
    await prisma.administrativeAuditLog.deleteMany({
      where: { actorStaffId: { in: created.staff } },
    });
    await prisma.centerStatusHistory.deleteMany({
      where: {
        centerId: { in: created.centers },
      },
    });
    if (imported) {
      await prisma.centerStatusHistory.deleteMany({
        where: {
          centerId: imported.id,
          changedByStaffId: { in: created.staff },
        },
      });
      await prisma.center.update({
        where: { id: imported.id },
        data: {
          organizationId: imported.organizationId,
          operationalStatus: 'active',
          statusNote: imported.statusNote,
          isDemonstration: imported.isDemonstration,
        },
      });
    }
    await prisma.center.deleteMany({ where: { id: { in: created.centers } } });
    await prisma.staffMembership.deleteMany({
      where: { staffUserId: { in: created.staff } },
    });
    await prisma.organization.deleteMany({
      where: { id: { in: created.organizations } },
    });
    await prisma.staffUser.deleteMany({ where: { id: { in: created.staff } } });
  } finally {
    for (const [table, trigger] of triggers)
      await prisma.$executeRawUnsafe(
        `ALTER TABLE ${table} ENABLE TRIGGER ${trigger}`,
      );
  }
}

describe.skipIf(!enabled)('PostgreSQL center status policy', () => {
  beforeAll(async () => {
    const database = await prisma.$queryRaw`SELECT current_database() AS name`;
    if (database[0]?.name !== 'malaz_migration_rehearsal')
      throw new Error(
        'Center status database tests require the rehearsal database',
      );
    orgA = await prisma.organization.create({
      data: { name: `Status A ${marker}` },
    });
    orgB = await prisma.organization.create({
      data: { name: `Status B ${marker}` },
    });
    created.organizations.push(orgA.id, orgB.id);
    centerA = await center('a', orgA.id);
    centerB = await center('b', orgB.id);
    adminA = await staffUser('status.admin.a');
    // An imported aid center that holds requests, temporarily owned by the
    // test organization. The baseline's aid centers are demonstration
    // records (never eligible), so it is treated as a verified center for
    // this suite. Everything is restored in cleanup.
    imported = await prisma.center.findFirst({
      where: {
        centerType: 'aid_center',
        operationalStatus: 'active',
        source: { not: 'isolated_test' },
        assistanceRequests: { some: {} },
      },
      select: {
        id: true,
        organizationId: true,
        statusNote: true,
        isDemonstration: true,
      },
    });
    await prisma.center.update({
      where: { id: imported.id },
      data: { organizationId: orgA.id, isDemonstration: false },
    });
  });
  afterAll(async () => {
    if (orgA) await cleanup();
    await disconnectDatabase();
  });

  it('closes a center holding requests without touching those requests', async () => {
    const snapshot = async () => ({
      requests: await prisma.assistanceRequest.findMany({
        where: { centerId: imported.id },
        select: {
          id: true,
          status: true,
          centerId: true,
          aiPriorityScore: true,
        },
        orderBy: { id: 'asc' },
      }),
      assessments: await prisma.aiAssessment.count({
        where: { request: { centerId: imported.id } },
      }),
      history: await prisma.requestStatusHistory.count({
        where: { request: { centerId: imported.id } },
      }),
    });
    const before = await snapshot();
    expect(before.requests.length).toBeGreaterThan(0);
    await service.changeStatus({
      centerId: imported.id,
      status: 'temporarily_closed',
      expectedStatus: 'active',
      reason: 'Temporarily closed for QA',
      actor: actor(adminA, 'ngo_admin', orgA),
    });
    expect(await eligibility.findEligibleCenter(imported.id)).toBeNull();
    expect(await snapshot()).toEqual(before);
    // Still readable by the owning organization's staff.
    expect(
      await prisma.assistanceRequest.count({
        where: { centerId: imported.id, center: { organizationId: orgA.id } },
      }),
    ).toBe(before.requests.length);
    await service.changeStatus({
      centerId: imported.id,
      status: 'active',
      expectedStatus: 'temporarily_closed',
      reason: 'Reopened after QA',
      actor: actor(adminA, 'ngo_admin', orgA),
    });
    expect(await eligibility.findEligibleCenter(imported.id)).not.toBeNull();
    expect(await snapshot()).toEqual(before);
  });

  it('lets an NGO admin change an owned center atomically with history and audit', async () => {
    await service.changeStatus({
      centerId: centerA.id,
      status: 'damaged',
      expectedStatus: 'active',
      reason: 'Building damaged',
      actor: actor(adminA, 'ngo_admin', orgA),
    });
    const row = await prisma.center.findUnique({ where: { id: centerA.id } });
    expect(row.operationalStatus).toBe('damaged');
    expect(row.statusNote).toBe('Building damaged');
    expect(
      await prisma.centerStatusHistory.count({
        where: {
          centerId: centerA.id,
          toStatus: 'damaged',
          changedByStaffId: adminA.id,
        },
      }),
    ).toBe(1);
    const audit = await prisma.administrativeAuditLog.findFirst({
      where: { targetId: centerA.id, action: 'center_status_changed' },
    });
    expect(audit).toMatchObject({
      organizationId: orgA.id,
      actorStaffId: adminA.id,
    });
    expect(audit.metadata).toMatchObject({
      fromStatus: 'active',
      toStatus: 'damaged',
    });
  });

  it('makes an inactive center ineligible and a reactivated one eligible again', async () => {
    expect(await eligibility.findEligibleCenter(centerA.id)).toBeNull();
    await service.changeStatus({
      centerId: centerA.id,
      status: 'active',
      expectedStatus: 'damaged',
      reason: 'Repairs completed',
      actor: actor(adminA, 'ngo_admin', orgA),
    });
    expect(await eligibility.findEligibleCenter(centerA.id)).toMatchObject({
      id: centerA.id,
    });
  });

  it('rejects other organizations, operators and viewers without writing', async () => {
    const before = await prisma.centerStatusHistory.count({
      where: { centerId: { in: [centerA.id, centerB.id] } },
    });
    for (const attempt of [
      { center: centerB, as: actor(adminA, 'ngo_admin', orgA) },
      { center: centerA, as: actor(adminA, 'ngo_operator', orgA) },
      { center: centerA, as: actor(adminA, 'ngo_viewer', orgA) },
      { center: { id: randomUUID() }, as: actor(adminA, 'ngo_admin', orgA) },
    ])
      await expect(
        service.changeStatus({
          centerId: attempt.center.id,
          status: 'temporarily_closed',
          expectedStatus: 'active',
          reason: 'Must fail',
          actor: attempt.as,
        }),
      ).rejects.toMatchObject({ status: 403, code: 'CENTER_STATUS_FORBIDDEN' });
    expect(
      await prisma.centerStatusHistory.count({
        where: { centerId: { in: [centerA.id, centerB.id] } },
      }),
    ).toBe(before);
    expect(
      (await prisma.center.findUnique({ where: { id: centerB.id } }))
        .operationalStatus,
    ).toBe('active');
  });

  it('rejects UPDATE and DELETE on status history at the database level', async () => {
    const entry = await prisma.centerStatusHistory.findFirst({
      where: { centerId: centerA.id },
    });
    await expect(
      prisma.centerStatusHistory.update({
        where: { id: entry.id },
        data: { statusNote: 'tampered' },
      }),
    ).rejects.toThrow(/immutable/);
    await expect(
      prisma.centerStatusHistory.delete({ where: { id: entry.id } }),
    ).rejects.toThrow(/immutable/);
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE center_status_history SET to_status = 'active' WHERE id = '${entry.id}'`,
      ),
    ).rejects.toThrow(/immutable/);
  });

  it('lets exactly one of two concurrent conflicting changes succeed', async () => {
    const admin = actor(adminA, 'ngo_admin', orgA);
    const historyBefore = await prisma.centerStatusHistory.count({
      where: { centerId: centerA.id },
    });
    const results = await Promise.allSettled([
      service.changeStatus({
        centerId: centerA.id,
        status: 'damaged',
        expectedStatus: 'active',
        reason: 'Race 1',
        actor: admin,
      }),
      service.changeStatus({
        centerId: centerA.id,
        status: 'temporarily_closed',
        expectedStatus: 'active',
        reason: 'Race 2',
        actor: admin,
      }),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason.status).toBe(409);
    expect(
      await prisma.centerStatusHistory.count({
        where: { centerId: centerA.id },
      }),
    ).toBe(historyBefore + 1);
  });

  it('returns the scoped status view only to members of the owning organization', async () => {
    const detail = await service.statusDetail(
      centerA.id,
      actor(adminA, 'ngo_viewer', orgA),
    );
    expect(detail.canChangeStatus).toBe(false);
    expect(detail.statusHistory.length).toBeGreaterThan(0);
    await expect(
      service.statusDetail(centerB.id, actor(adminA, 'ngo_admin', orgA)),
    ).rejects.toMatchObject({ status: 404 });
  });
});

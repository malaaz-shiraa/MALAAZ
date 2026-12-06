import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { disconnectDatabase, prisma } from '../src/database/prisma.js';
import { createDefaultAiService } from '../src/modules/ai/index.js';
import { createCenterOwnershipService } from '../src/modules/center-ownership/center-ownership.service.js';
import { createCentersRepository } from '../src/modules/centers/centers.repository.js';
import { createCentersService } from '../src/modules/centers/centers.service.js';
import { createIdempotencyService } from '../src/modules/idempotency/index.js';
import { createRequestsRepository } from '../src/modules/requests/requests.repository.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';
import { createTrackingRepository } from '../src/modules/tracking/tracking.repository.js';
import { createTrackingService } from '../src/modules/tracking/tracking.service.js';
import {
  assertRehearsalDatabase,
  REQUEST_HISTORY_TRIGGERS,
  withTriggersDisabled,
} from './helpers/database-triggers.js';

// Public-launch safety against real PostgreSQL (migration
// 20261204130000_public_launch_safety): demonstration centers, unpublished
// phones, pending-triage requests and audited center management.
// Opt-in, and only against the isolated rehearsal database.
const enabled = process.env.MALAZ_RUN_PUBLIC_LAUNCH_DATABASE_TESTS === '1';
const marker = randomUUID().slice(0, 8);
const created = { staff: [], organizations: [], centers: [], requests: [] };
const trackingKey = Buffer.alloc(32, 51);
let organization;
let realCenter;
let demoCenter;
let platform;
let admin;

const requests = createRequestsService(createRequestsRepository(prisma), {
  aiService: createDefaultAiService(),
  trackingKeyProvider: () => ({ keyVersion: 1, key: trackingKey }),
  idempotencyService: createIdempotencyService({
    idempotencyKeyProvider: () => ({
      keyVersion: 1,
      key: Buffer.alloc(32, 52),
    }),
    trackingDerivationKeyProvider: () => ({
      keyVersion: 1,
      key: Buffer.alloc(32, 53),
    }),
  }),
});
const tracking = createTrackingService(createTrackingRepository(prisma), {
  keyProvider: () => [{ keyVersion: 1, formatVersion: 2, key: trackingKey }],
});
const centers = createCentersService(createCentersRepository(prisma));
const management = createCenterOwnershipService(prisma);

async function staffUser(label, isPlatformAdmin = false) {
  const row = await prisma.staffUser.create({
    data: {
      usernameNormalized: `launch.${label}.${marker}`,
      displayName: label,
      passwordHash: 'test-only-noncredential',
      isPlatformAdmin,
    },
  });
  created.staff.push(row.id);
  return row;
}

async function center(label, data = {}) {
  const row = await prisma.center.create({
    data: {
      sourceId: `public_launch_${label}_${marker}`,
      name: `Launch QA ${label} ${marker}`,
      centerType: 'aid_center',
      latitude: 30.05,
      longitude: 31.24,
      governorate: 'القاهرة',
      city: 'القاهرة',
      source: 'isolated_test',
      operationalStatus: 'active',
      ...data,
    },
  });
  created.centers.push(row.id);
  return row;
}

async function submit(centerId) {
  const result = await requests.submitPublic({
    centerId,
    text: `public launch QA ${marker} ${randomUUID()}`,
    idempotencyKey: randomUUID(),
  });
  const row = await prisma.assistanceRequest.findFirst({
    where: { requestText: { contains: marker } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, centerId: true },
  });
  created.requests.push(row.id);
  return { result, row };
}

async function cleanup() {
  await withTriggersDisabled(
    prisma,
    [
      ...REQUEST_HISTORY_TRIGGERS,
      ['administrative_audit_logs', 'administrative_audit_logs_immutable'],
      ['center_status_history', 'center_status_history_immutable'],
    ],
    async () => {
      await prisma.idempotencyRecord.deleteMany({
        where: { requestId: { in: created.requests } },
      });
      await prisma.assistanceRequest.deleteMany({
        where: { id: { in: created.requests } },
      });
      await prisma.administrativeAuditLog.deleteMany({
        where: { actorStaffId: { in: created.staff } },
      });
      await prisma.centerStatusHistory.deleteMany({
        where: { centerId: { in: created.centers } },
      });
      await prisma.center.deleteMany({
        where: { id: { in: created.centers } },
      });
      await prisma.staffMembership.deleteMany({
        where: { staffUserId: { in: created.staff } },
      });
      await prisma.organization.deleteMany({
        where: { id: { in: created.organizations } },
      });
      await prisma.staffUser.deleteMany({
        where: { id: { in: created.staff } },
      });
    },
  );
}

describe.skipIf(!enabled)('PostgreSQL public launch safety', () => {
  beforeAll(async () => {
    await assertRehearsalDatabase(prisma);
    organization = await prisma.organization.create({
      data: { name: `Launch ${marker}` },
    });
    created.organizations.push(organization.id);
    realCenter = await center('real', {
      organizationId: organization.id,
      verificationStatus: 'verified',
      supportedNeedTypes: ['food', 'water', 'medical', 'shelter', 'other'],
      phoneRaw: '01001234567',
      phonePublic: false,
    });
    demoCenter = await center('demo', {
      isDemonstration: true,
      organizationId: organization.id,
    });
    const platformUser = await staffUser('platform', true);
    platform = {
      staffUserId: platformUser.id,
      platformAdmin: true,
      organizationIds: [],
      organizations: [],
    };
    const adminUser = await staffUser('admin');
    admin = {
      staffUserId: adminUser.id,
      platformAdmin: false,
      organizationIds: [organization.id],
      organizations: [
        { id: organization.id, name: organization.name, role: 'ngo_admin' },
      ],
    };
  });

  afterAll(async () => {
    if (organization) await cleanup();
    await disconnectDatabase();
  });

  it('imported datasets flag the demonstration centers and private phones', async () => {
    // The rehearsal database holds the imported dataset (tests/database/run.sh).
    const imported = await prisma.center.count({
      where: { source: { in: ['manual', 'osm'] } },
    });
    if (imported === 0) return;
    expect(
      await prisma.center.count({
        where: { isDemonstration: true, source: 'manual' },
      }),
    ).toBe(12);
    expect(
      await prisma.center.count({
        where: { phonePublic: false, source: 'osm' },
      }),
    ).toBe(29);
  });

  it('never publishes demonstration centers or unpublished phones', async () => {
    const list = await centers.list({
      page: 1,
      pageSize: 100,
      search: marker,
    });
    expect(list.data.map((row) => row.id)).toEqual([realCenter.id]);
    expect(list.data[0].phone).toBeNull();
    await expect(centers.get(demoCenter.id)).rejects.toMatchObject({
      status: 404,
    });
    // The phone is kept, not deleted.
    const stored = await prisma.center.findUnique({
      where: { id: realCenter.id },
      select: { phoneRaw: true },
    });
    expect(stored.phoneRaw).toBe('01001234567');
  });

  it('never routes a citizen request to a demonstration center', async () => {
    await expect(
      requests.submitPublic({
        centerId: demoCenter.id,
        text: `public launch QA ${marker}`,
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'CENTER_NOT_ELIGIBLE' });
    const eligible = await prisma.center.findMany({
      where: { id: { in: [demoCenter.id, realCenter.id] } },
      select: { id: true },
    });
    expect(eligible).toHaveLength(2);
  });

  it('receives a request without a center for triage and routes it later', async () => {
    const { result, row } = await submit(null);
    expect(result.data.pending_triage).toBe(true);
    expect(row.centerId).toBeNull();

    // Citizen view: pending triage, no center, no internal detail.
    const view = await tracking.lookup(result.data.tracking_code);
    expect(view).toMatchObject({
      status: 'new',
      pendingTriage: true,
      center: null,
    });

    // Organization staff never see it; platform administrators do.
    await expect(requests.get(row.id, admin)).rejects.toMatchObject({
      status: 404,
    });
    const queue = await requests.list(
      { page: 1, pageSize: 100, pendingTriage: true },
      platform,
    );
    expect(queue.data.some((item) => item.id === row.id)).toBe(true);

    // It cannot be accepted before it has a center (service and CHECK).
    await expect(
      requests.changeStatus({
        id: row.id,
        nextStatus: 'in_review',
        actor: platform,
      }),
    ).rejects.toMatchObject({ code: 'CENTER_ASSIGNMENT_REQUIRED' });
    await expect(
      prisma.assistanceRequest.update({
        where: { id: row.id },
        data: { status: 'in_review' },
      }),
    ).rejects.toThrow(/assistance_requests_center_required_check/);
    // Staff assignment only uses verified, active, non-demonstration centers;
    // demonstration centers cannot receive assignments.
    await expect(
      requests.reassign({
        id: row.id,
        centerId: demoCenter.id,
        reason: 'must reject demo center',
        actor: platform,
      }),
    ).rejects.toMatchObject({ code: 'CENTER_NOT_ELIGIBLE' });

    await requests.reassign({
      id: row.id,
      centerId: realCenter.id,
      reason: 'routed after triage',
      actor: platform,
    });
    const history = await prisma.requestAssignmentHistory.findMany({
      where: { requestId: row.id },
      select: { previousCenterId: true, newCenterId: true },
    });
    expect(history).toEqual([
      { previousCenterId: null, newCenterId: realCenter.id },
    ]);
    // Now the owning organization sees it, and the code still works.
    expect((await requests.get(row.id, admin)).center.id).toBe(realCenter.id);
    expect(
      (await tracking.lookup(result.data.tracking_code)).pendingTriage,
    ).toBe(false);
  });

  it('returns a rejected triage request to triage when reopened', async () => {
    const { row } = await submit(null);
    await requests.reject({ id: row.id, reason: 'duplicate', actor: platform });
    const reopened = await requests.reopen({
      id: row.id,
      reason: 'not a duplicate',
      actor: platform,
    });
    expect(reopened.status).toBe('new');
  });

  it('creates and edits verified centers with an audit trail', async () => {
    const createdCenter = await management.create(
      {
        name: `Launch QA created ${marker}`,
        type: 'clinic',
        governorate: 'الجيزة',
        city: 'الدقي',
        latitude: 30.038,
        longitude: 31.211,
        phone: '0233334444',
        phonePublic: true,
        managedBy: null,
      },
      platform,
    );
    created.centers.push(createdCenter.id);
    expect(createdCenter).toMatchObject({
      type: 'clinic',
      isDemonstration: false,
      source: 'staff',
      operationalStatus: 'active',
    });
    const updated = await management.update(
      createdCenter.id,
      {
        city: 'المهندسين',
        phone: '0233335555',
        expectedUpdatedAt: createdCenter.updatedAt,
        reason: 'verified by phone',
      },
      platform,
    );
    expect(updated.city).toBe('المهندسين');
    // A stale version is refused.
    await expect(
      management.update(
        createdCenter.id,
        {
          city: 'الدقي',
          expectedUpdatedAt: createdCenter.updatedAt,
          reason: 'stale',
        },
        platform,
      ),
    ).rejects.toMatchObject({ code: 'CONCURRENT_CENTER_CHANGE' });
    // Demonstration records are read-only.
    const demo = await management.get(demoCenter.id);
    await expect(
      management.update(
        demoCenter.id,
        {
          name: 'real now',
          expectedUpdatedAt: demo.updatedAt,
          reason: 'x',
        },
        platform,
      ),
    ).rejects.toMatchObject({ code: 'DEMONSTRATION_CENTER_READ_ONLY' });

    const audit = await prisma.administrativeAuditLog.findMany({
      where: { targetId: createdCenter.id },
      orderBy: { createdAt: 'asc' },
      select: { action: true, metadata: true },
    });
    expect(audit.map((entry) => entry.action)).toEqual([
      'center_created',
      'center_updated',
    ]);
    // Phone numbers are never copied into the immutable audit log.
    expect(JSON.stringify(audit)).not.toMatch(/0233335555|0233334444/);
    expect(audit[1].metadata.changes.phone).toEqual({ changed: true });
  });
});

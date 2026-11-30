import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { digestSecret } from '../src/middleware/authorization.js';
import { createCenterOwnershipService } from '../src/modules/center-ownership/center-ownership.service.js';

const orgA = '11111111-1111-4111-8111-111111111111';
const orgB = '22222222-2222-4222-8222-222222222222';
const centerId = '33333333-3333-4333-8333-333333333333';
const staffId = '44444444-4444-4444-8444-444444444444';
const csrf = 'csrf-proof';
const path = `/api/v1/centers/${centerId}/status`;

const actorFor = (role, organizationId = orgA) =>
  role === 'platform_admin'
    ? {
        staffUserId: staffId,
        platformAdmin: true,
        roles: ['platform_admin'],
        permissions: ['platform:admin', 'dashboard:read'],
        organizationIds: [],
        organizations: [],
      }
    : {
        staffUserId: staffId,
        platformAdmin: false,
        roles: [role],
        permissions: ['dashboard:read', 'requests:read'],
        organizationIds: [organizationId],
        organizations: [{ id: organizationId, name: 'منظمة', role }],
      };

function appAs(actor, centerOwnershipService) {
  return createApp({
    staffAuthenticator: (req, _res, next) => {
      if (actor) req.auth = { ...actor, csrfDigest: digestSecret(csrf) };
      next();
    },
    centerOwnershipService,
  });
}
const withCsrf = (req) =>
  req.set('Cookie', `malaz_staff_csrf=${csrf}`).set('X-CSRF-Token', csrf);

describe('staff center status route', () => {
  const service = () => ({
    list: vi.fn(),
    get: vi.fn(),
    change: vi.fn(),
    changeStatus: vi.fn().mockResolvedValue(undefined),
    statusDetail: vi.fn().mockResolvedValue({ id: centerId }),
  });

  it('requires an authenticated staff session', async () => {
    const value = service();
    const response = await withCsrf(
      request(appAs(null, value)).patch(path),
    ).send({ status: 'damaged', expectedStatus: 'active', reason: 'x' });
    expect(response.status).toBe(401);
    expect(value.changeStatus).not.toHaveBeenCalled();
  });

  it('rejects a mutation without CSRF proof', async () => {
    const value = service();
    const response = await request(appAs(actorFor('ngo_admin'), value))
      .patch(path)
      .send({ status: 'damaged', expectedStatus: 'active', reason: 'تضرر' });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('CSRF_INVALID');
    expect(value.changeStatus).not.toHaveBeenCalled();
  });

  it.each([
    [{ status: 'damaged', expectedStatus: 'active' }],
    [{ status: 'active', expectedStatus: 'damaged', reason: '   ' }],
    [{ status: 'archived', expectedStatus: 'active', reason: 'x' }],
    [{ status: 'damaged', reason: 'x' }],
    [
      {
        status: 'damaged',
        expectedStatus: 'active',
        reason: 'x',
        organizationId: orgB,
      },
    ],
  ])('rejects an invalid body %j', async (body) => {
    const value = service();
    const response = await withCsrf(
      request(appAs(actorFor('ngo_admin'), value)).patch(path),
    ).send(body);
    expect(response.status).toBe(400);
    expect(value.changeStatus).not.toHaveBeenCalled();
  });

  it('passes the session actor and trimmed reason to the service', async () => {
    const value = service();
    const actor = actorFor('ngo_admin');
    const response = await withCsrf(
      request(appAs(actor, value)).patch(path),
    ).send({
      status: 'temporarily_closed',
      expectedStatus: 'active',
      reason: '  صيانة  ',
    });
    expect(response.status).toBe(200);
    expect(value.changeStatus).toHaveBeenCalledWith({
      centerId,
      status: 'temporarily_closed',
      expectedStatus: 'active',
      reason: 'صيانة',
      actor: expect.objectContaining({ organizationIds: [orgA] }),
    });
    expect(response.headers['cache-control']).toBe('no-store');
  });
});

// Service rules with a fake transaction client.
function fakePrisma(center) {
  const writes = { updates: [], history: [], audit: [] };
  const tx = {
    center: {
      findUnique: vi.fn().mockResolvedValue(center),
      updateMany: vi.fn((args) => {
        writes.updates.push(args);
        return Promise.resolve({ count: 1 });
      }),
    },
    centerStatusHistory: {
      create: vi.fn((args) => {
        writes.history.push(args);
        return Promise.resolve({ id: 'h1' });
      }),
    },
    administrativeAuditLog: {
      create: vi.fn((args) => {
        writes.audit.push(args);
        return Promise.resolve({});
      }),
    },
  };
  return {
    writes,
    prisma: { $transaction: (fn) => fn(tx) },
  };
}

describe('center status service authorization and audit', () => {
  const ownedByA = {
    id: centerId,
    operationalStatus: 'active',
    organizationId: orgA,
  };

  it('lets an NGO admin change an owned center and writes history and audit', async () => {
    const { prisma, writes } = fakePrisma(ownedByA);
    await createCenterOwnershipService(prisma).changeStatus({
      centerId,
      status: 'damaged',
      expectedStatus: 'active',
      reason: 'تضرر المبنى',
      actor: actorFor('ngo_admin'),
    });
    expect(writes.updates[0].where).toEqual({
      id: centerId,
      operationalStatus: 'active',
      organizationId: orgA,
    });
    expect(writes.history[0].data).toMatchObject({
      fromStatus: 'active',
      toStatus: 'damaged',
      statusNote: 'تضرر المبنى',
      changedByStaffId: staffId,
    });
    expect(writes.audit[0].data).toMatchObject({
      action: 'center_status_changed',
      targetType: 'center',
      targetId: centerId,
      organizationId: orgA,
      metadata: {
        historyId: 'h1',
        fromStatus: 'active',
        toStatus: 'damaged',
        reason: 'تضرر المبنى',
      },
    });
  });

  it.each([
    ['ngo_operator', orgA],
    ['ngo_viewer', orgA],
    ['ngo_admin', orgB],
  ])('forbids %s of %s without writing anything', async (role, org) => {
    const { prisma, writes } = fakePrisma(ownedByA);
    await expect(
      createCenterOwnershipService(prisma).changeStatus({
        centerId,
        status: 'damaged',
        expectedStatus: 'active',
        reason: 'x',
        actor: actorFor(role, org),
      }),
    ).rejects.toMatchObject({ status: 403, code: 'CENTER_STATUS_FORBIDDEN' });
    expect(writes.updates).toHaveLength(0);
    expect(writes.history).toHaveLength(0);
    expect(writes.audit).toHaveLength(0);
  });

  it('answers a missing center exactly like a foreign one for NGO staff', async () => {
    const { prisma } = fakePrisma(null);
    await expect(
      createCenterOwnershipService(prisma).changeStatus({
        centerId,
        status: 'damaged',
        expectedStatus: 'active',
        reason: 'x',
        actor: actorFor('ngo_admin'),
      }),
    ).rejects.toMatchObject({ status: 403, code: 'CENTER_STATUS_FORBIDDEN' });
  });

  it('reports a concurrent change as a conflict', async () => {
    const { prisma } = fakePrisma(ownedByA);
    const service = createCenterOwnershipService({
      $transaction: () =>
        Promise.reject(Object.assign(new Error('x'), { code: 'P2034' })),
    });
    await expect(
      service.changeStatus({
        centerId,
        status: 'damaged',
        expectedStatus: 'active',
        reason: 'x',
        actor: actorFor('ngo_admin'),
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CONCURRENT_CENTER_STATUS_CHANGE',
    });
    expect(prisma).toBeDefined();
  });

  it('keeps permanently unavailable terminal for everyone', async () => {
    const { prisma } = fakePrisma({
      ...ownedByA,
      operationalStatus: 'permanently_unavailable',
    });
    await expect(
      createCenterOwnershipService(prisma).changeStatus({
        centerId,
        status: 'active',
        expectedStatus: 'permanently_unavailable',
        reason: 'x',
        actor: actorFor('platform_admin'),
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CENTER_STATUS_TRANSITION_NOT_ALLOWED',
    });
  });

  it('rejects a stale decision without writing anything', async () => {
    const { prisma, writes } = fakePrisma({
      ...ownedByA,
      operationalStatus: 'damaged',
    });
    await expect(
      createCenterOwnershipService(prisma).changeStatus({
        centerId,
        status: 'temporarily_closed',
        expectedStatus: 'active',
        reason: 'x',
        actor: actorFor('ngo_admin'),
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CONCURRENT_CENTER_STATUS_CHANGE',
    });
    expect(writes.updates).toHaveLength(0);
  });

  it('answers unauthorized callers with 403 even when their status is stale', async () => {
    const { prisma } = fakePrisma({
      ...ownedByA,
      operationalStatus: 'damaged',
    });
    await expect(
      createCenterOwnershipService(prisma).changeStatus({
        centerId,
        status: 'active',
        expectedStatus: 'active',
        reason: 'x',
        actor: actorFor('ngo_admin', orgB),
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('retries transient serialization aborts before reporting a conflict', async () => {
    let calls = 0;
    const service = createCenterOwnershipService({
      $transaction: () => {
        calls += 1;
        return Promise.reject(Object.assign(new Error('x'), { code: 'P2034' }));
      },
    });
    await expect(
      service.changeStatus({
        centerId,
        status: 'damaged',
        expectedStatus: 'active',
        reason: 'x',
        actor: actorFor('ngo_admin'),
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(calls).toBe(3);
  });
});

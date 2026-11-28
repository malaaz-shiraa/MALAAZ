import { createHmac } from 'node:crypto';

import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { notFound } from '../src/lib/api-error.js';
import { createFixedWindowRateLimiter } from '../src/middleware/rate-limit.js';
import { createCentersRepository } from '../src/modules/centers/centers.repository.js';
import { createCentersService } from '../src/modules/centers/centers.service.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';
import { createTrackingService } from '../src/modules/tracking/tracking.service.js';

const id = '11111111-1111-4111-8111-111111111111';
const secondId = '22222222-2222-4222-8222-222222222222';
const staffId = '33333333-3333-4333-8333-333333333333';

function staffAuthenticator(request_, _response, next) {
  request_.auth = {
    staffUserId: staffId,
    platformAdmin: true,
    organizationIds: [],
    permissions: ['requests:read'],
  };
  next();
}

function fakeServices() {
  return {
    centersService: {
      list: vi.fn().mockResolvedValue({ data: [], meta: {} }),
      get: vi.fn().mockResolvedValue({ id }),
    },
    requestsService: {
      list: vi.fn().mockResolvedValue({ data: [], meta: {} }),
      get: vi.fn().mockResolvedValue({ id }),
      changeStatus: vi.fn().mockResolvedValue({ id, status: 'in_review' }),
      reject: vi.fn(),
      cancel: vi.fn(),
      reopen: vi.fn(),
      reassign: vi.fn(),
      overridePriority: vi.fn(),
    },
    trackingService: {
      lookup: vi.fn().mockResolvedValue({ status: 'new' }),
    },
  };
}

describe('API routing and validation', () => {
  let services;

  beforeEach(() => {
    services = fakeServices();
  });

  it('parses center listing filters and pagination', async () => {
    const app = createApp(services);
    const response = await request(app).get(
      '/api/v1/centers?page=2&pageSize=10&type=aid_center&status=active&governorate=%D8%A7%D9%84%D8%AC%D9%8A%D8%B2%D8%A9&minLat=29&maxLat=31&minLng=30&maxLng=32',
    );

    expect(response.status).toBe(200);
    expect(services.centersService.list).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 2,
        pageSize: 10,
        type: 'aid_center',
        status: 'active',
        minLat: 29,
        maxLat: 31,
      }),
    );
  });

  it('returns center details and propagates not-found safely', async () => {
    services.centersService.get.mockRejectedValue(notFound('Center not found'));
    const app = createApp(services);
    const response = await request(app).get(`/api/v1/centers/${id}`);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('rejects invalid bounds and pagination limits', async () => {
    const app = createApp(services);
    const bounds = await request(app).get(
      '/api/v1/centers?minLat=31&maxLat=29',
    );
    const pagination = await request(app).get('/api/v1/centers?pageSize=101');

    expect(bounds.status).toBe(400);
    expect(pagination.status).toBe(400);
    expect(services.centersService.list).not.toHaveBeenCalled();
  });

  it('keeps request APIs closed without a trusted staff context', async () => {
    const app = createApp(services);
    const response = await request(app).get('/api/v1/requests');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('STAFF_AUTH_REQUIRED');
    expect(services.requestsService.list).not.toHaveBeenCalled();
  });

  it('parses authenticated request filters', async () => {
    const app = createApp({ ...services, staffAuthenticator });
    const response = await request(app).get(
      `/api/v1/requests?status=new&needType=food&centerId=${id}&prioritySort=desc&createdFrom=2026-01-01T00:00:00Z`,
    );

    expect(response.status).toBe(200);
    expect(services.requestsService.list).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'new',
        needType: 'food',
        centerId: id,
        prioritySort: 'desc',
      }),
      expect.objectContaining({ staffUserId: staffId, platformAdmin: true }),
    );
  });

  it('keeps workflow mutations closed while policy is pending', async () => {
    const app = createApp({ ...services, staffAuthenticator });
    const response = await request(app)
      .patch(`/api/v1/requests/${id}/status`)
      .send({ status: 'in_review' });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('WORKFLOW_POLICY_PENDING');
    expect(services.requestsService.changeStatus).not.toHaveBeenCalled();
  });

  it('does not echo malformed sensitive JSON input', async () => {
    const app = createApp(services);
    const response = await request(app)
      .post('/api/v1/tracking/lookup')
      .set('content-type', 'application/json')
      .send('{"trackingCode":"MZ-9999"');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_JSON');
    expect(JSON.stringify(response.body)).not.toContain('MZ-9999');
  });

  it('rate-limits public tracking lookups', async () => {
    const app = createApp({
      ...services,
      trackingRateLimiter: createFixedWindowRateLimiter({ limit: 1 }),
    });
    const first = await request(app)
      .post('/api/v1/tracking/lookup')
      .send({ trackingCode: 'MZ-1234' });
    const second = await request(app)
      .post('/api/v1/tracking/lookup')
      .send({ trackingCode: 'MZ-1234' });

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
  });
});

describe('service DTO and workflow behavior', () => {
  it('uses a stable unique ordering for paginated center discovery', async () => {
    const prismaClient = {
      center: {
        count: vi.fn().mockResolvedValue(495),
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const repository = createCentersRepository(prismaClient);

    await repository.list({ page: 2, pageSize: 100 });

    expect(prismaClient.center.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 100,
        take: 100,
        orderBy: [
          { governorate: 'asc' },
          { city: 'asc' },
          { name: 'asc' },
          { id: 'asc' },
        ],
      }),
    );
  });

  it('maps centers without returning persistence-only fields', async () => {
    const service = createCentersService({
      list: vi.fn().mockResolvedValue({
        total: 1,
        rows: [
          {
            id,
            name: 'Center',
            centerType: 'aid_center',
            latitude: '30.1',
            longitude: '31.2',
            governorate: 'القاهرة',
            city: 'القاهرة',
            phoneRaw: null,
            managedBy: 'NGO',
            operationalStatus: 'active',
            statusNote: null,
            statusUpdatedAt: new Date('2026-01-01T00:00:00Z'),
            sourceId: 'ctr_001',
          },
        ],
      }),
    });
    const result = await service.list({ page: 1, pageSize: 25 });

    expect(result.data[0]).not.toHaveProperty('sourceId');
    expect(result.data[0].location.latitude).toBe(30.1);
  });

  it('excludes request text from lists but includes it in protected details', async () => {
    const row = {
      id,
      requestText: 'sensitive',
      sourceGovernorate: 'القاهرة',
      status: 'new',
      aiNeedType: 'food',
      aiPeopleCount: null,
      aiPriorityScore: 10,
      aiPriorityReason: 'reason',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      center: {
        id: secondId,
        name: 'Center',
        city: 'Giza',
        governorate: 'الجيزة',
        operationalStatus: 'active',
      },
      priorityOverrides: [],
      trackingCodeDigest: Buffer.alloc(32),
    };
    const service = createRequestsService({
      list: vi.fn().mockResolvedValue({ rows: [row], total: 1 }),
      findById: vi.fn().mockResolvedValue(row),
    });

    const list = await service.list({ page: 1, pageSize: 25 });
    const detail = await service.get(id);
    expect(list.data[0]).not.toHaveProperty('requestText');
    expect(list.data[0]).not.toHaveProperty('trackingCodeDigest');
    expect(detail.requestText).toBe('sensitive');
    expect(detail).not.toHaveProperty('trackingCodeDigest');
  });

  it('writes a status history event atomically', async () => {
    const transaction = {
      findActiveStaff: vi.fn().mockResolvedValue({ id: staffId }),
      findMutationState: vi.fn().mockResolvedValue({ id, status: 'new' }),
      updateStatusIfCurrent: vi.fn().mockResolvedValue({ count: 1 }),
      createStatusHistory: vi.fn().mockResolvedValue({}),
    };
    const repository = {
      transaction: vi.fn((operation) => operation(transaction)),
    };
    const service = createRequestsService(repository, { authorize: vi.fn() });

    await service.changeStatus({
      id,
      nextStatus: 'in_review',
      actor: { staffUserId: staffId },
    });
    expect(transaction.createStatusHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: id,
        fromStatus: 'new',
        toStatus: 'in_review',
        actorType: 'staff',
      }),
    );
  });

  it('rejects unapproved status transitions before writing', async () => {
    const transaction = {
      findActiveStaff: vi.fn().mockResolvedValue({ id: staffId }),
      findMutationState: vi.fn().mockResolvedValue({ id, status: 'delivered' }),
      updateStatusIfCurrent: vi.fn(),
      createStatusHistory: vi.fn(),
    };
    const service = createRequestsService(
      { transaction: (operation) => operation(transaction) },
      { authorize: vi.fn() },
    );

    await expect(
      service.changeStatus({
        id,
        nextStatus: 'in_review',
        actor: { staffUserId: staffId },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION' });
    expect(transaction.updateStatusIfCurrent).not.toHaveBeenCalled();
    expect(transaction.createStatusHistory).not.toHaveBeenCalled();
  });

  it('creates assignment history for an eligible center', async () => {
    const transaction = {
      findActiveStaff: vi.fn().mockResolvedValue({ id: staffId }),
      findMutationState: vi.fn().mockResolvedValue({
        id,
        status: 'new',
        centerId: id,
      }),
      findEligibleCenter: vi.fn().mockResolvedValue({ id: secondId }),
      updateCenterIfCurrent: vi.fn().mockResolvedValue({ count: 1 }),
      createAssignmentHistory: vi.fn().mockResolvedValue({}),
    };
    const service = createRequestsService(
      { transaction: (operation) => operation(transaction) },
      { authorize: vi.fn(), canReassign: () => true },
    );

    await service.reassign({
      id,
      centerId: secondId,
      reason: 'Operational reassignment',
      actor: { staffUserId: staffId },
    });
    expect(transaction.createAssignmentHistory).toHaveBeenCalledWith({
      requestId: id,
      previousCenterId: id,
      newCenterId: secondId,
      staffUserId: staffId,
      reason: 'Operational reassignment',
    });
  });

  it('records priority overrides without changing the AI recommendation', async () => {
    const transaction = {
      findActiveStaff: vi.fn().mockResolvedValue({ id: staffId }),
      findMutationState: vi.fn().mockResolvedValue({
        id,
        aiPriorityScore: 10,
        priorityOverrides: [],
      }),
      createPriorityOverride: vi.fn().mockResolvedValue({}),
    };
    const service = createRequestsService(
      { transaction: (operation) => operation(transaction) },
      { authorize: vi.fn() },
    );

    await service.overridePriority({
      id,
      score: 20,
      reason: 'Reviewed impact',
      actor: { staffUserId: staffId },
    });
    expect(transaction.createPriorityOverride).toHaveBeenCalledWith(
      expect.objectContaining({ previousScore: 10, newScore: 20 }),
    );
  });

  it('propagates transaction failure so the transaction owner can roll back', async () => {
    let rolledBack = false;
    const repository = {
      transaction: async (operation) => {
        try {
          return await operation({
            findActiveStaff: vi.fn().mockResolvedValue({ id: staffId }),
            findMutationState: vi.fn().mockResolvedValue({ id, status: 'new' }),
            updateStatusIfCurrent: vi.fn().mockResolvedValue({ count: 1 }),
            createStatusHistory: vi.fn().mockRejectedValue(new Error('failed')),
          });
        } catch (error) {
          rolledBack = true;
          throw error;
        }
      },
    };
    const service = createRequestsService(repository, { authorize: vi.fn() });

    await expect(
      service.changeStatus({
        id,
        nextStatus: 'in_review',
        actor: { staffUserId: staffId },
      }),
    ).rejects.toThrow('failed');
    expect(rolledBack).toBe(true);
  });

  it('returns only public-safe tracking fields', async () => {
    const key = 'test-only-key-material-of-at-least-32-bytes';
    const digest = createHmac('sha256', key).update('MZ1234').digest();
    const repository = {
      findCandidate: vi.fn().mockResolvedValue({
        trackingCodeDigest: digest,
        trackingHmacKeyVersion: 1,
        status: 'new',
        updatedAt: new Date('2026-01-01T00:00:00Z'),
        requestText: 'must not escape',
        center: {
          id,
          name: 'Center',
          city: 'Giza',
          governorate: 'الجيزة',
          operationalStatus: 'active',
        },
      }),
    };
    const service = createTrackingService(repository, {
      keyProvider: () => [{ keyVersion: 1, formatVersion: 1, key }],
    });

    const result = await service.lookup('mz-1234');
    expect(result).not.toHaveProperty('requestText');
    expect(result).not.toHaveProperty('trackingCodeDigest');
    expect(result).toEqual(
      expect.objectContaining({
        status: 'new',
        center: {
          id,
          name: 'Center',
          city: 'Giza',
          governorate: 'الجيزة',
          operationalStatus: 'active',
        },
      }),
    );
  });
});

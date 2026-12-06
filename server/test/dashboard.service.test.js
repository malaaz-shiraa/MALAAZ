import { describe, expect, it, vi } from 'vitest';

import request from 'supertest';

import { createApp } from '../src/app.js';
import {
  centerScopeWhere,
  createDashboardService,
} from '../src/modules/dashboard/dashboard.service.js';

function fakePrisma() {
  const calls = { count: [], raw: [] };
  const prisma = {
    assistanceRequest: {
      count: vi.fn((args) => {
        calls.count.push(args);
        return Promise.resolve(calls.count.length === 1 ? 10 : 3);
      }),
      groupBy: vi.fn(() => Promise.resolve([])),
    },
    requestStatusHistory: { findMany: vi.fn(() => Promise.resolve([])) },
    $queryRaw: vi.fn((strings, ...values) => {
      calls.raw.push({ sql: strings.join('?'), values });
      return Promise.resolve([
        { governorate: 'الجيزة', day: '2026-11-29', count: 4 },
      ]);
    }),
    $transaction: (operations) => Promise.all(operations),
  };
  return { prisma, calls };
}

describe('dashboard summary scoping', () => {
  it('scopes organization staff by organization in every aggregate', async () => {
    const { prisma, calls } = fakePrisma();
    const organizationIds = ['11111111-1111-4111-8111-111111111111'];
    const summary = await createDashboardService(prisma).summary({
      platformAdmin: false,
      organizationIds,
    });
    for (const { sql, values } of calls.raw) {
      expect(sql).toContain('organization_id = ANY');
      expect(values).toContainEqual(organizationIds);
    }
    // The unassigned-center count never matches anything for NGO staff.
    expect(calls.count.at(-1).where).toEqual({ id: { in: [] } });
    expect(summary.byGovernorate).toEqual([
      { governorate: 'الجيزة', count: 4 },
    ]);
    expect(summary.byDay).toEqual([{ day: '2026-11-29', count: 4 }]);
  });

  it('counts open requests at unowned centers only for platform admins', async () => {
    const { prisma, calls } = fakePrisma();
    await createDashboardService(prisma).summary({
      platformAdmin: true,
      organizationIds: [],
    });
    expect(calls.raw.every(({ sql }) => !sql.includes('ANY'))).toBe(true);
    expect(calls.count.at(-2).where).toEqual({
      deletedAt: null,
      status: { in: ['new', 'in_review'] },
      assignedOrganizationId: null,
      OR: [{ centerId: null }, { center: { organizationId: null } }],
    });
    // Requests received without a center (pending triage).
    expect(calls.count.at(-1).where).toEqual({
      status: 'new',
      centerId: null,
    });
  });
});

describe('organization center map aggregate', () => {
  const orgA = '11111111-1111-4111-8111-111111111111';

  it('limits NGO staff to centers explicitly owned by their organizations', () => {
    expect(
      centerScopeWhere({ platformAdmin: false, organizationIds: [orgA] }),
    ).toEqual({ organizationId: { in: [orgA] } });
    // No active membership means no centers at all, never "everything".
    expect(
      centerScopeWhere({ platformAdmin: false, organizationIds: [] }),
    ).toEqual({ organizationId: { in: [] } });
  });

  it('counts requests per center and status from the scoped aggregate', async () => {
    const calls = {};
    const prisma = {
      center: {
        findMany: vi.fn((args) => {
          calls.centers = args;
          return Promise.resolve([
            {
              id: 'c1',
              name: 'مركز أ',
              centerType: 'aid_center',
              governorate: 'القاهرة',
              city: 'الزاوية',
              latitude: '30.1',
              longitude: '31.2',
              operationalStatus: 'damaged',
              statusNote: 'تضرر',
              statusUpdatedAt: new Date('2026-11-29T00:00:00Z'),
              organization: { id: orgA, name: 'منظمة أ' },
            },
            {
              id: 'c2',
              name: 'مركز ب',
              centerType: 'aid_center',
              governorate: 'الجيزة',
              city: 'الدقي',
              latitude: '30.0',
              longitude: '31.1',
              operationalStatus: 'active',
              statusNote: null,
              statusUpdatedAt: new Date('2026-11-29T00:00:00Z'),
              organization: { id: orgA, name: 'منظمة أ' },
            },
          ]);
        }),
      },
      assistanceRequest: {
        groupBy: vi.fn((args) => {
          calls.counts = args;
          return Promise.resolve([
            { centerId: 'c1', status: 'new', _count: { _all: 4 } },
            { centerId: 'c1', status: 'in_review', _count: { _all: 2 } },
            { centerId: 'c1', status: 'delivered', _count: { _all: 5 } },
          ]);
        }),
      },
      $transaction: (operations) => Promise.all(operations),
    };
    const result = await createDashboardService(prisma).centers({
      platformAdmin: false,
      organizationIds: [orgA],
    });
    expect(calls.centers.where).toEqual({ organizationId: { in: [orgA] } });
    expect(calls.counts.where).toEqual({
      center: { organizationId: { in: [orgA] } },
    });
    expect(result[0].requests).toEqual({
      total: 11,
      open: 6,
      byStatus: {
        new: 4,
        in_review: 2,
        delivered: 5,
        rejected: 0,
        cancelled: 0,
      },
    });
    expect(result[0].location).toMatchObject({
      latitude: 30.1,
      longitude: 31.2,
    });
    expect(result[1].requests.total).toBe(0);
  });

  it('requires an authenticated staff session', async () => {
    const dashboardService = { centers: vi.fn(), summary: vi.fn() };
    const app = createApp({
      staffAuthenticator: (_req, _res, next) => next(),
      dashboardService,
    });
    const response = await request(app).get('/api/v1/dashboard/centers');
    expect(response.status).toBe(401);
    expect(dashboardService.centers).not.toHaveBeenCalled();
  });

  it('passes the caller scope, not query parameters, to the service', async () => {
    const dashboardService = {
      centers: vi.fn().mockResolvedValue([]),
      summary: vi.fn(),
    };
    const app = createApp({
      staffAuthenticator: (req, _res, next) => {
        req.auth = {
          staffUserId: 'u1',
          platformAdmin: false,
          organizationIds: [orgA],
          permissions: ['dashboard:read'],
          roles: ['ngo_viewer'],
        };
        next();
      },
      dashboardService,
    });
    const response = await request(app).get(
      '/api/v1/dashboard/centers?organizationId=22222222-2222-4222-8222-222222222222',
    );
    expect(response.status).toBe(200);
    expect(dashboardService.centers).toHaveBeenCalledWith(
      expect.objectContaining({ organizationIds: [orgA] }),
    );
  });
});

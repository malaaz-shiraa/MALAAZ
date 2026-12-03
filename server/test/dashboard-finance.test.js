// Organization and platform financial summary (GET /dashboard/finance):
// ownership scoping, exact arithmetic and the route's access rules.
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import {
  averagePiasters,
  buildFinanceSummary,
  financeScopeWhere,
  loadFinanceSnapshot,
} from '../src/modules/dashboard/dashboard-finance.js';
import { createDashboardService } from '../src/modules/dashboard/dashboard.service.js';

const ORG_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CENTER_A = '0a000000-0000-4000-8000-00000000000a';
const STAFF = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const orgScope = { platformAdmin: false, organizationIds: [ORG_A] };
const platformScope = { platformAdmin: true, organizationIds: [] };

function recordingPrisma() {
  const calls = [];
  const record = (model, method) =>
    vi.fn((args) => {
      calls.push({ model, method, args });
      if (method === 'aggregate')
        return Promise.resolve({ _sum: {}, _count: { _all: 0 } });
      return Promise.resolve([]);
    });
  const prisma = {
    assistanceRequest: {
      groupBy: record('assistanceRequest', 'groupBy'),
      aggregate: record('assistanceRequest', 'aggregate'),
    },
    donation: {
      groupBy: record('donation', 'groupBy'),
      aggregate: record('donation', 'aggregate'),
    },
    center: {
      groupBy: record('center', 'groupBy'),
      findMany: record('center', 'findMany'),
    },
    $transaction: vi.fn((operations) => Promise.all(operations)),
  };
  return { prisma, calls };
}

describe('finance scope', () => {
  it('limits organization staff to their own centers in every query', async () => {
    const { prisma, calls } = recordingPrisma();
    await loadFinanceSnapshot(prisma, orgScope);
    const own = { organizationId: { in: [ORG_A] } };

    expect(calls.length).toBeGreaterThanOrEqual(9);
    for (const { model, args } of calls) {
      const where = args.where;
      if (model === 'assistanceRequest') expect(where.center).toEqual(own);
      if (model === 'donation') expect(where.earmarkCenter).toEqual(own);
      if (model === 'center' && args.by) expect(where).toEqual(own);
    }
    // One consistent snapshot.
    expect(prisma.$transaction.mock.calls[0][1]).toEqual({
      isolationLevel: 'RepeatableRead',
    });
  });

  it('gives an organization-less account an empty scope, never everything', () => {
    const where = financeScopeWhere({ platformAdmin: false });
    expect(where.centers).toEqual({ organizationId: { in: [] } });
    expect(where.donations).toEqual({
      earmarkCenter: { organizationId: { in: [] } },
    });
  });

  it('leaves platform administrators unscoped', () => {
    expect(financeScopeWhere(platformScope)).toEqual({
      centers: {},
      requests: {},
      donations: {},
    });
  });

  it('never selects donor identity', async () => {
    const { prisma, calls } = recordingPrisma();
    await loadFinanceSnapshot(prisma, platformScope);
    const text = JSON.stringify(calls.map(({ args }) => args));
    for (const field of ['donorName', 'donorType', 'country', 'requestText'])
      expect(text).not.toContain(field);
  });
});

describe('finance summary arithmetic', () => {
  const snapshot = {
    requestsByStatus: [
      { status: 'delivered', _count: { _all: 3 } },
      { status: 'new', _count: { _all: 2 } },
    ],
    expenses: { _sum: { amountSpent: '100.00' }, _count: { _all: 3 } },
    expensesByNeedType: [{ aiNeedType: 'food', _sum: { amountSpent: '100' } }],
    expensesByCenter: [
      { centerId: CENTER_A, _sum: { amountSpent: '100' }, _count: { _all: 3 } },
    ],
    donations: { _sum: { amount: '0.30' }, _count: { _all: 2 } },
    donationsByCenter: [
      {
        earmarkCenterId: CENTER_A,
        _sum: { amount: '0.10' },
        _count: { _all: 1 },
      },
    ],
    donationsByNeedType: [
      { earmarkNeedType: null, _sum: { amount: '0.10' }, _count: { _all: 1 } },
      {
        earmarkNeedType: 'food',
        _sum: { amount: '0.20' },
        _count: { _all: 1 },
      },
    ],
    donationsByEarmark: [
      {
        earmarkNeedType: null,
        earmarkCenterId: CENTER_A,
        _sum: { amount: '0.10' },
        _count: { _all: 1 },
      },
      {
        earmarkNeedType: 'food',
        earmarkCenterId: null,
        _sum: { amount: '0.20' },
        _count: { _all: 1 },
      },
    ],
    centersByStatus: [
      {
        centerType: 'aid_center',
        operationalStatus: 'active',
        _count: { _all: 1 },
      },
      {
        centerType: 'aid_center',
        operationalStatus: 'damaged',
        _count: { _all: 1 },
      },
    ],
    centers: [
      { id: CENTER_A, name: 'مركز أ', city: 'القاهرة', governorate: 'القاهرة' },
    ],
  };

  it('adds in piasters and averages per delivered request', () => {
    const summary = buildFinanceSummary(
      snapshot,
      orgScope,
      new Date('2026-12-03T12:00:00Z'),
    );
    expect(summary.scope).toBe('organizations');
    expect(summary.donationsBasis).toBe('donations_earmarked_to_own_centers');
    expect(summary.requests).toMatchObject({
      total: 5,
      delivered: 3,
      withRecordedExpense: 3,
      deliveredWithoutExpense: 0,
    });
    // 100 ÷ 3 = 33.333… → 3,333 piasters.
    expect(summary.expenses.averagePerDelivered).toBe(33.33);
    expect(summary.donations.total).toBe(0.3);
    expect(summary.donations.funding).toEqual({
      general: { amount: 0, count: 0 },
      earmarked: { amount: 0.3, count: 2 },
      earmarkedToNeedType: { amount: 0.2, count: 1 },
      earmarkedToCenter: { amount: 0.1, count: 1 },
    });
    expect(summary.expenses.byCenter[0]).toEqual({
      centerId: CENTER_A,
      centerName: 'مركز أ',
      city: 'القاهرة',
      governorate: 'القاهرة',
      amount: 100,
      deliveredRequests: 3,
    });
    expect(summary.centers).toEqual({
      total: 2,
      byType: { aid_center: 2 },
      byOperationalStatus: {
        active: 1,
        temporarily_closed: 0,
        damaged: 1,
        permanently_unavailable: 0,
      },
    });
  });

  it('reports no average without a recorded expense', () => {
    expect(averagePiasters(0, 0)).toBeNull();
    expect(averagePiasters(100, 3)).toBe(33);
    expect(averagePiasters(-100, 3)).toBe(-33);
  });
});

describe('GET /api/v1/dashboard/finance', () => {
  const appWith = (auth, finance = vi.fn(async (scope) => ({ scope }))) => {
    const app = createApp({
      staffAuthenticator: (req, _res, next) => {
        if (auth) req.auth = auth;
        next();
      },
      dashboardService: { finance },
    });
    return { app, finance };
  };

  it('requires a staff session', async () => {
    const { app, finance } = appWith(null);
    const response = await request(app).get('/api/v1/dashboard/finance');
    expect(response.status).toBe(401);
    expect(finance).not.toHaveBeenCalled();
  });

  it('serves read-only roles their own scope, uncached', async () => {
    const auth = {
      staffUserId: STAFF,
      platformAdmin: false,
      roles: ['ngo_viewer'],
      permissions: ['dashboard:read', 'requests:read'],
      organizationIds: [ORG_A],
      organizations: [],
    };
    const { app, finance } = appWith(auth);
    const response = await request(app).get(
      '/api/v1/dashboard/finance?organizationId=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    );
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    // The session scope only: a query parameter cannot widen it.
    expect(finance.mock.calls[0][0].organizationIds).toEqual([ORG_A]);
  });

  it('is refused without dashboard:read', async () => {
    const { app } = appWith({
      staffUserId: STAFF,
      platformAdmin: false,
      roles: [],
      permissions: [],
      organizationIds: [],
      organizations: [],
    });
    const response = await request(app).get('/api/v1/dashboard/finance');
    expect(response.status).toBe(403);
  });

  it('computes through the real service', async () => {
    const { prisma } = recordingPrisma();
    const service = createDashboardService(prisma, {
      now: () => new Date('2026-12-03T12:00:00Z'),
    });
    const summary = await service.finance(platformScope);
    expect(summary).toMatchObject({
      scope: 'platform',
      donationsBasis: 'all_donations',
      expenses: { total: 0, averagePerDelivered: null },
    });
  });
});

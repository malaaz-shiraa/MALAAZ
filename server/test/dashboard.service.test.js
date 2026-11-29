import { describe, expect, it, vi } from 'vitest';

import { createDashboardService } from '../src/modules/dashboard/dashboard.service.js';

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
    expect(calls.count.at(-1).where).toEqual({
      status: { in: ['new', 'in_review'] },
      center: { organizationId: null },
    });
  });
});

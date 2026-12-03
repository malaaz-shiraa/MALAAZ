import { randomBytes, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { disconnectDatabase, prisma } from '../src/database/prisma.js';
import { createDonationsRepository } from '../src/modules/donations/donations.repository.js';
import { createDonationsService } from '../src/modules/donations/donations.service.js';
import { createIdempotencyService } from '../src/modules/idempotency/index.js';
import {
  FinanceImportError,
  runFinanceImport,
} from '../src/modules/imports/finance-import.js';
import { createImportsRepository } from '../src/modules/imports/imports.repository.js';
import { createRequestsRepository } from '../src/modules/requests/requests.repository.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';
import { createStatsRepository } from '../src/modules/stats/stats.repository.js';
import { createStatsService } from '../src/modules/stats/stats.service.js';
import { createDashboardService } from '../src/modules/dashboard/dashboard.service.js';
import {
  assertRehearsalDatabase,
  REQUEST_HISTORY_TRIGGERS,
  withTriggersDisabled,
} from './helpers/database-triggers.js';

// Opt-in, rehearsal database only: donations, delivery expenses, statistics
// and the financial import against the real schema, constraints and
// transactions. Every row is created here, marked, and removed afterwards.
const enabled = process.env.MALAZ_RUN_FINANCE_DATABASE_TESTS === '1';
const marker = randomUUID().slice(0, 8);
const created = {
  centers: [],
  requests: [],
  staff: null,
  runs: [],
  organizations: [],
};

const requests = createRequestsService(createRequestsRepository(prisma));
// One HMAC key per run, so key digests never meet another run's records.
const runKey = randomBytes(32);
const donations = createDonationsService(createDonationsRepository(prisma), {
  idempotencyService: createIdempotencyService({
    idempotencyKeyProvider: () => ({ keyVersion: 1, key: runKey }),
    trackingDerivationKeyProvider: () => ({
      keyVersion: 1,
      key: Buffer.alloc(32, 9),
    }),
  }),
});
const donate = async (body, idempotencyKey = randomUUID()) =>
  (await donations.submitPublic(body, { idempotencyKey })).data;
const stats = createStatsService(createStatsRepository(prisma));
const imports = createImportsRepository(prisma);
let actor;

async function createCenter(centerType = 'aid_center', organizationId) {
  const center = await prisma.center.create({
    data: {
      organizationId,
      sourceId: `finance_${marker}_${created.centers.length}`,
      name: `Finance QA ${marker}`,
      centerType,
      latitude: 30.05,
      longitude: 31.24,
      governorate: 'القاهرة',
      city: 'القاهرة',
      source: 'isolated_test',
      operationalStatus: 'active',
    },
  });
  created.centers.push(center.id);
  return center;
}

async function createRequest(center, status, extra = {}) {
  const row = await prisma.assistanceRequest.create({
    data: {
      sourceId: `finreq_${marker}_${created.requests.length}`,
      centerId: center.id,
      trackingCodeDigest: randomBytes(32),
      trackingCodeVersion: 2,
      trackingHmacKeyVersion: 1,
      requestText: `[finance QA ${marker}] synthetic`,
      status,
      aiNeedType: 'medical',
      ...extra,
    },
  });
  created.requests.push(row.id);
  return row;
}

describe.skipIf(!enabled)('donations and expenses on PostgreSQL', () => {
  beforeAll(async () => {
    await assertRehearsalDatabase(prisma);
    created.staff = await prisma.staffUser.create({
      data: {
        usernameNormalized: `finance_qa_${marker}`,
        displayName: 'Finance QA',
        passwordHash: 'not-a-login-test-only',
      },
    });
    actor = {
      staffUserId: created.staff.id,
      platformAdmin: true,
      roles: ['platform_admin'],
      permissions: ['platform:admin'],
      organizationIds: [],
      organizations: [],
    };
  });

  afterAll(async () => {
    const qaDonations = {
      OR: [
        { country: `QA ${marker}` },
        { sourceId: { startsWith: `don_qa_${marker}` } },
      ],
    };
    await prisma.donationIdempotencyRecord.deleteMany({
      where: { donation: qaDonations },
    });
    await prisma.donation.deleteMany({ where: qaDonations });
    await withTriggersDisabled(prisma, REQUEST_HISTORY_TRIGGERS, async () => {
      await prisma.assistanceRequest.deleteMany({
        where: { id: { in: created.requests } },
      });
    });
    await prisma.datasetImportRun.deleteMany({
      where: { sha256: { in: created.runs } },
    });
    if (created.centers.length)
      await prisma.center.deleteMany({
        where: { id: { in: created.centers } },
      });
    if (created.organizations.length)
      await prisma.organization.deleteMany({
        where: { id: { in: created.organizations } },
      });
    if (created.staff)
      await prisma.staffUser.delete({ where: { id: created.staff.id } });
    await disconnectDatabase();
  });

  it('records the expense with the delivery atomically, once', async () => {
    const center = await createCenter();
    const request = await createRequest(center, 'in_review');
    const result = await requests.changeStatus({
      id: request.id,
      nextStatus: 'delivered',
      amountSpent: 1234.5,
      actor,
    });
    expect(result).toEqual({
      id: request.id,
      status: 'delivered',
      amountSpent: 1234.5,
    });

    const stored = await prisma.assistanceRequest.findUnique({
      where: { id: request.id },
      include: { statusHistory: true },
    });
    expect(stored.status).toBe('delivered');
    expect(Number(stored.amountSpent)).toBe(1234.5);
    expect(stored.updatedAt.getTime()).toBeGreaterThan(
      request.updatedAt.getTime(),
    );
    expect(
      stored.statusHistory.map((entry) => Number(entry.amountSpent)),
    ).toEqual([1234.5]);

    await expect(
      requests.changeStatus({
        id: request.id,
        nextStatus: 'delivered',
        amountSpent: 99,
        actor,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'INVALID_STATUS_TRANSITION' });
    const again = await prisma.assistanceRequest.findUnique({
      where: { id: request.id },
    });
    expect(Number(again.amountSpent)).toBe(1234.5);
  });

  it('rolls back the status and expense when the history write fails', async () => {
    const center = await createCenter();
    const request = await createRequest(center, 'in_review');
    const repository = createRequestsRepository(prisma);
    const failing = {
      ...repository,
      transaction: (operation) =>
        repository.transaction((transaction) =>
          operation({
            ...transaction,
            createStatusHistory: async () => {
              throw new Error('simulated history failure');
            },
          }),
        ),
    };
    await expect(
      createRequestsService(failing).changeStatus({
        id: request.id,
        nextStatus: 'delivered',
        amountSpent: 10,
        actor,
      }),
    ).rejects.toThrow('simulated history failure');
    const stored = await prisma.assistanceRequest.findUnique({
      where: { id: request.id },
    });
    expect(stored.status).toBe('in_review');
    expect(stored.amountSpent).toBeNull();
  });

  it('lets only delivered requests carry an expense (database constraint)', async () => {
    const center = await createCenter();
    const request = await createRequest(center, 'in_review');
    await expect(
      prisma.assistanceRequest.update({
        where: { id: request.id },
        data: { amountSpent: '10.00' },
      }),
    ).rejects.toThrow();
    await expect(
      createRequest(center, 'delivered', { amountSpent: '-1.00' }),
    ).rejects.toThrow();
  });

  it('clears the expense on reopen and keeps it in history', async () => {
    const center = await createCenter();
    const request = await createRequest(center, 'in_review');
    await requests.changeStatus({
      id: request.id,
      nextStatus: 'delivered',
      amountSpent: 40,
      actor,
    });
    await requests.reopen({ id: request.id, reason: 'QA reopen', actor });
    const stored = await prisma.assistanceRequest.findUnique({
      where: { id: request.id },
      include: { statusHistory: { orderBy: { createdAt: 'asc' } } },
    });
    expect(stored.status).toBe('in_review');
    expect(stored.amountSpent).toBeNull();
    expect(
      stored.statusHistory.map(
        (entry) => entry.amountSpent && Number(entry.amountSpent),
      ),
    ).toEqual([40, null]);
  });

  it('stores public donations (anonymous, in kind) with database checks', async () => {
    const center = await createCenter();
    const hospital = await createCenter('hospital');
    const anonymous = await donate({
      amount: 25.5,
      channel: 'instapay',
      donor_type: 'individual',
      donor_name: null,
      country: `QA ${marker}`,
      earmark_need_type: 'medical',
      earmark_center_id: center.id,
      in_kind_description: null,
    });
    expect(anonymous).toMatchObject({
      amount: 25.5,
      earmarkCenter: { id: center.id },
    });
    expect(anonymous).not.toHaveProperty('donorName');
    const stored = await prisma.donation.findUnique({
      where: { id: anonymous.id },
    });
    expect(stored.donorName).toBeNull();
    expect(stored.createdAt).toBeInstanceOf(Date);

    await donate({
      amount: 700,
      channel: 'in_kind',
      donor_type: 'company',
      donor_name: 'شركة QA',
      country: `QA ${marker}`,
      earmark_need_type: null,
      earmark_center_id: null,
      in_kind_description: '100 بطانية',
    });
    await expect(
      donate({
        amount: 5,
        channel: 'card',
        donor_type: 'individual',
        donor_name: null,
        country: `QA ${marker}`,
        earmark_need_type: null,
        earmark_center_id: hospital.id,
        in_kind_description: null,
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'EARMARK_CENTER_NOT_ELIGIBLE',
    });
    // The database refuses what the API would never send.
    await expect(
      prisma.donation.create({
        data: {
          amount: '5.00',
          channel: 'in_kind',
          donorType: 'individual',
          country: `QA ${marker}`,
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.donation.create({
        data: {
          amount: '0.00',
          channel: 'card',
          donorType: 'individual',
          country: `QA ${marker}`,
        },
      }),
    ).rejects.toThrow();
  });

  it('creates exactly one donation for simultaneous identical submissions', async () => {
    const key = randomUUID();
    const body = {
      amount: 250,
      channel: 'vodafone_cash',
      donor_type: 'individual',
      donor_name: null,
      country: `QA ${marker}`,
      earmark_need_type: 'water',
      earmark_center_id: null,
      in_kind_description: null,
    };
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        donations.submitPublic(body, { idempotencyKey: key }),
      ),
    );

    expect(results.filter((result) => !result.replayed)).toHaveLength(1);
    expect(new Set(results.map((result) => result.data.id)).size).toBe(1);
    const id = results[0].data.id;
    expect(
      await prisma.donationIdempotencyRecord.count({
        where: { donationId: id },
      }),
    ).toBe(1);
    expect(
      await prisma.donation.count({
        where: { country: `QA ${marker}`, amount: '250.00' },
      }),
    ).toBe(1);
  });

  it('creates independent donations for simultaneous different keys', async () => {
    const body = {
      amount: 260,
      channel: 'card',
      donor_type: 'company',
      donor_name: 'شركة QA',
      country: `QA ${marker}`,
      earmark_need_type: null,
      earmark_center_id: null,
      in_kind_description: null,
    };
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        donations.submitPublic(body, {
          idempotencyKey: randomUUID(),
        }),
      ),
    );

    expect(results.every((result) => !result.replayed)).toBe(true);
    expect(new Set(results.map((result) => result.data.id)).size).toBe(4);
    expect(
      await prisma.donation.count({
        where: { country: `QA ${marker}`, amount: '260.00' },
      }),
    ).toBe(4);
  });

  it('refuses a reused key for a different donation and writes nothing', async () => {
    const key = randomUUID();
    const body = {
      amount: 270,
      channel: 'instapay',
      donor_type: 'individual',
      donor_name: null,
      country: `QA ${marker}`,
      earmark_need_type: null,
      earmark_center_id: null,
      in_kind_description: null,
    };
    await donations.submitPublic(body, { idempotencyKey: key });
    await expect(
      donations.submitPublic({ ...body, amount: 271 }, { idempotencyKey: key }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
    });
    expect(
      await prisma.donation.count({
        where: {
          country: `QA ${marker}`,
          amount: { in: ['270.00', '271.00'] },
        },
      }),
    ).toBe(1);
  });

  it('keeps each organization to its own finance summary', async () => {
    const dashboard = createDashboardService(prisma);
    const [orgA, orgB] = await Promise.all(
      ['A', 'B'].map((label) =>
        prisma.organization.create({
          data: { name: `Finance QA ${label} ${marker}` },
        }),
      ),
    );
    created.organizations.push(orgA.id, orgB.id);
    const centerA = await createCenter('aid_center', orgA.id);
    const centerB = await createCenter('aid_center', orgB.id);
    for (const [center, amount] of [
      [centerA, 111.11],
      [centerB, 999.99],
    ]) {
      const row = await createRequest(center, 'in_review');
      await requests.changeStatus({
        id: row.id,
        nextStatus: 'delivered',
        amountSpent: amount,
        actor,
      });
      await donate({
        amount,
        channel: 'card',
        donor_type: 'individual',
        donor_name: `مانح سري ${marker}`,
        country: `QA ${marker}`,
        earmark_need_type: null,
        earmark_center_id: center.id,
        in_kind_description: null,
      });
    }

    const a = await dashboard.finance({
      platformAdmin: false,
      organizationIds: [orgA.id],
    });
    expect(a.scope).toBe('organizations');
    expect(a.requests).toMatchObject({ total: 1, delivered: 1 });
    expect(a.expenses.total).toBe(111.11);
    expect(a.expenses.averagePerDelivered).toBe(111.11);
    expect(a.expenses.byCenter.map((row) => row.centerId)).toEqual([
      centerA.id,
    ]);
    expect(a.donations).toMatchObject({ total: 111.11, count: 1 });
    expect(a.donations.byCenter.map((row) => row.centerId)).toEqual([
      centerA.id,
    ]);
    expect(a.centers.total).toBe(1);
    const text = JSON.stringify(a);
    expect(text).not.toContain(centerB.id);
    expect(text).not.toContain('مانح سري');

    const none = await dashboard.finance({
      platformAdmin: false,
      organizationIds: [],
    });
    expect(none).toMatchObject({
      requests: { total: 0 },
      expenses: { total: 0, averagePerDelivered: null },
      donations: { total: 0, count: 0 },
      centers: { total: 0 },
    });

    const platform = await dashboard.finance({
      platformAdmin: true,
      organizationIds: [],
    });
    const publicStats = await stats.publicStats();
    expect(platform.expenses.total).toBe(publicStats.totals.expenses);
    expect(platform.donations.total).toBe(publicStats.totals.incoming);
    expect(platform.donations.funding).toEqual(publicStats.funding);
    expect(platform.expenses.averagePerDelivered).toBe(
      publicStats.totals.averageExpensePerDelivered,
    );
  });

  it('updates the public figures immediately after a donation and a delivery', async () => {
    const before = await stats.publicStats();
    const beforeShortages = await stats.shortages();
    const center = await createCenter();
    const request = await createRequest(center, 'in_review');
    await donate({
      amount: 123.45,
      channel: 'card',
      donor_type: 'individual',
      donor_name: 'اسم لا يظهر',
      country: `QA ${marker}`,
      earmark_need_type: 'medical',
      earmark_center_id: null,
      in_kind_description: null,
    });
    await requests.changeStatus({
      id: request.id,
      nextStatus: 'delivered',
      amountSpent: 67.89,
      actor,
    });

    const after = await stats.publicStats();
    const cents = (value) => Math.round(value * 100);
    expect(cents(after.totals.incoming - before.totals.incoming)).toBe(12345);
    expect(cents(after.totals.expenses - before.totals.expenses)).toBe(6789);
    expect(cents(after.totals.balance)).toBe(
      cents(after.totals.incoming) - cents(after.totals.expenses),
    );
    const medical = (result) =>
      result.expensesByNeedType.find((row) => row.needType === 'medical')
        .amount;
    expect(cents(medical(after) - medical(before))).toBe(6789);
    expect(
      after.expensesByCenter.find((row) => row.centerId === center.id),
    ).toMatchObject({ amount: 67.89 });
    expect(JSON.stringify(after)).not.toContain('اسم لا يظهر');

    const afterShortages = await stats.shortages();
    const earmarked = (result) =>
      result.needTypes.find((row) => row.needType === 'medical')
        .earmarkedIncoming;
    expect(cents(earmarked(afterShortages) - earmarked(beforeShortages))).toBe(
      12345,
    );
  });

  describe('financial import', () => {
    let center;
    let delivered;
    const sha = () => randomBytes(32).toString('hex');
    const donation = (n, amount = 100) => ({
      id: `don_qa_${marker}_${n}`,
      amount,
      channel: 'vodafone_cash',
      donor_type: 'individual',
      donor_name: n === 1 ? null : 'QA متبرع',
      country: 'مصر',
      earmark_need_type: 'water',
      earmark_center_id: center.sourceId,
      in_kind_description: null,
      created_at: '2026-11-20T10:00:00Z',
    });
    const run = (datasets, options = {}) => {
      const files = {
        donations: { sha256: sha() },
        requests: { sha256: sha() },
      };
      created.runs.push(files.donations.sha256, files.requests.sha256);
      return runFinanceImport({
        validationResult: { report: { valid: true }, datasets, files },
        repository: imports,
        verifyIntegrity: async () => {},
        ...options,
      });
    };

    beforeAll(async () => {
      center = await createCenter();
      delivered = await createRequest(center, 'delivered', {
        updatedAt: new Date('2026-11-21T00:00:00Z'),
        createdAt: new Date('2026-11-20T00:00:00Z'),
      });
    });

    const datasets = (donationRecords) => ({
      donations: donationRecords,
      requests: [
        { id: delivered.sourceId, status: 'delivered', amount_spent: 555 },
      ],
    });

    it('previews without writing, applies once, then skips', async () => {
      const centerBefore = await prisma.center.findUnique({
        where: { id: center.id },
      });
      const preview = await run(datasets([donation(1), donation(2)]));
      expect(preview).toMatchObject({
        mode: 'dry-run',
        writes: 0,
        donations: { inserted: 2 },
      });
      expect(
        await prisma.donation.count({
          where: { sourceId: { startsWith: `don_qa_${marker}` } },
        }),
      ).toBe(0);

      const applied = await run(datasets([donation(1), donation(2)]), {
        apply: true,
        confirmed: true,
      });
      expect(applied).toMatchObject({
        writes: 3,
        donations: { inserted: 2, skipped: 0, rejected: 0 },
        requestExpenses: { updated: 1 },
      });
      const request = await prisma.assistanceRequest.findUnique({
        where: { id: delivered.id },
      });
      expect(Number(request.amountSpent)).toBe(555);
      // Filling the expense is not an operational change.
      expect(request.updatedAt.toISOString()).toBe('2026-11-21T00:00:00.000Z');
      expect(request.status).toBe('delivered');
      const stored = await prisma.donation.findUnique({
        where: { sourceId: `don_qa_${marker}_1` },
      });
      expect(stored).toMatchObject({
        earmarkCenterId: center.id,
        donorName: null,
      });
      expect(stored.createdAt.toISOString()).toBe('2026-11-20T10:00:00.000Z');

      const repeated = await run(datasets([donation(1), donation(2)]), {
        apply: true,
        confirmed: true,
      });
      expect(repeated).toMatchObject({
        writes: 0,
        donations: { inserted: 0, skipped: 2 },
        requestExpenses: { updated: 0, skipped: 1 },
      });
      // The center and its ownership are untouched.
      expect(
        await prisma.center.findUnique({ where: { id: center.id } }),
      ).toEqual(centerBefore);
    });

    it('rejects a changed record and then writes nothing at all', async () => {
      await expect(
        run(datasets([donation(1, 999), donation(3)]), {
          apply: true,
          confirmed: true,
        }),
      ).rejects.toBeInstanceOf(FinanceImportError);
      expect(
        await prisma.donation.findUnique({
          where: { sourceId: `don_qa_${marker}_3` },
        }),
      ).toBeNull();
      const stored = await prisma.donation.findUnique({
        where: { sourceId: `don_qa_${marker}_1` },
      });
      expect(Number(stored.amount)).toBe(100);
    });

    it('runs previews in a transaction PostgreSQL keeps read-only', async () => {
      await expect(
        imports.withFinanceTransaction(
          (transaction) =>
            transaction.insertDonations([
              {
                sourceId: `don_qa_${marker}_ro`,
                amount: '1.00',
                channel: 'card',
                donorType: 'individual',
                country: 'مصر',
              },
            ]),
          { readOnly: true },
        ),
      ).rejects.toThrow('rolled back');
      expect(
        await prisma.donation.findUnique({
          where: { sourceId: `don_qa_${marker}_ro` },
        }),
      ).toBeNull();
    });
  });
});

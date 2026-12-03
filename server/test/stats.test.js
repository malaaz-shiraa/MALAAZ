// Public statistics and funding shortages: calculations (from the supplied
// datasets and edge cases) and the aggregate-only public API.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { createStatsService } from '../src/modules/stats/stats.service.js';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const read = (name) =>
  JSON.parse(
    fs.readFileSync(path.join(root, `data/source/${name}.json`), 'utf8'),
  );

// The repository's snapshot shape (Prisma aggregates; decimals as strings),
// built from plain donation and request records.
function snapshotFrom({
  donations,
  requests,
  centers = [],
  centersByTypeAndStatus = [],
}) {
  const sum = (rows, field) =>
    rows.length
      ? rows
          .reduce((total, row) => total + Number(row[field] ?? 0), 0)
          .toFixed(2)
      : null;
  const group = (rows, keyOf) => {
    const groups = new Map();
    for (const row of rows) {
      const key = keyOf(row);
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    return [...groups];
  };
  const spent = requests.filter((row) => row.amountSpent !== null);
  return {
    incoming: {
      _sum: { amount: sum(donations, 'amount') },
      _count: { _all: donations.length },
    },
    expenses: {
      _sum: { amountSpent: sum(spent, 'amountSpent') },
      _count: { _all: spent.length },
    },
    expensesByNeedType: group(spent, (row) => row.aiNeedType).map(
      ([aiNeedType, rows]) => ({
        aiNeedType,
        _sum: { amountSpent: sum(rows, 'amountSpent') },
      }),
    ),
    expensesByCenter: group(spent, (row) => row.centerId).map(
      ([centerId, rows]) => ({
        centerId,
        _sum: { amountSpent: sum(rows, 'amountSpent') },
      }),
    ),
    requestsByNeedTypeAndStatus: group(
      requests,
      (row) => `${row.aiNeedType}|${row.status}`,
    ).map(([, rows]) => ({
      aiNeedType: rows[0].aiNeedType,
      status: rows[0].status,
      _count: { _all: rows.length },
    })),
    donationsByDay: group(donations, (row) => row.day).map(([day, rows]) => ({
      day,
      amount: sum(rows, 'amount'),
      count: rows.length,
    })),
    donationsByChannel: group(donations, (row) => row.channel).map(
      ([channel, rows]) => ({
        channel,
        _sum: { amount: sum(rows, 'amount') },
        _count: { _all: rows.length },
      }),
    ),
    earmarkedByNeedType: group(donations, (row) => row.earmarkNeedType).map(
      ([earmarkNeedType, rows]) => ({
        earmarkNeedType,
        _sum: { amount: sum(rows, 'amount') },
      }),
    ),
    donationsByEarmark: group(
      donations,
      (row) =>
        `${Boolean(row.earmarkNeedType)}|${Boolean(row.earmarkCenterId)}`,
    ).map(([, rows]) => ({
      toNeedType: Boolean(rows[0].earmarkNeedType),
      toCenter: Boolean(rows[0].earmarkCenterId),
      amount: sum(rows, 'amount'),
      count: rows.length,
    })),
    centersByTypeAndStatus,
    centers,
  };
}

function group(rows, keyOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups];
}

const cairoDay = (iso) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(
    new Date(iso),
  );

function suppliedSnapshot() {
  const donations = read('donations').map((donation) => ({
    amount: donation.amount,
    channel: donation.channel,
    earmarkNeedType: donation.earmark_need_type,
    earmarkCenterId: donation.earmark_center_id,
    day: cairoDay(donation.created_at),
    donorName: donation.donor_name,
  }));
  const requests = read('requests').map((item) => ({
    aiNeedType: item.need_type,
    status: item.status,
    amountSpent: item.amount_spent,
    centerId: item.center_id,
    requestText: item.text,
  }));
  const centers = read('centers')
    .filter((center) => requests.some((item) => item.centerId === center.id))
    .map((center) => ({
      id: center.id,
      name: center.name,
      city: center.city,
      governorate: center.governorate,
    }));
  // The importer stores the dataset's out_of_service as temporarily_closed.
  const centersByTypeAndStatus = group(
    read('centers'),
    (center) => `${center.type}|${center.operational_status}`,
  ).map(([, rows]) => ({
    centerType: rows[0].type,
    operationalStatus:
      rows[0].operational_status === 'out_of_service'
        ? 'temporarily_closed'
        : rows[0].operational_status,
    _count: { _all: rows.length },
  }));
  return snapshotFrom({
    donations,
    requests,
    centers,
    centersByTypeAndStatus,
  });
}

const fixedNow = () => new Date('2026-12-03T12:00:00Z');
const service = (snapshot, options = {}) =>
  createStatsService(
    { snapshot: async () => snapshot },
    { now: fixedNow, ...options },
  );

describe('public statistics from the supplied datasets (plan-add.pdf)', () => {
  it('matches the figures of the plan', async () => {
    const stats = await service(suppliedSnapshot()).publicStats();

    expect(stats.totals).toEqual({
      incoming: 154800,
      expenses: 118770,
      balance: 36030,
      donationCount: 300,
      deliveredRequests: 62,
      // 118,770 ÷ 62 = 1,915.645… → 191,565 piasters.
      averageExpensePerDelivered: 1915.65,
    });
    expect(stats.funding).toEqual({
      general: { amount: 55800, count: 121 },
      earmarked: { amount: 99000, count: 179 },
      earmarkedToNeedType: { amount: 99000, count: 179 },
      earmarkedToCenter: { amount: 13750, count: 55 },
    });
    expect(stats.funding.general.amount + stats.funding.earmarked.amount).toBe(
      stats.totals.incoming,
    );
    expect(stats.centers).toEqual({
      total: 495,
      byType: { aid_center: 12, hospital: 226, clinic: 131, water_point: 126 },
      byOperationalStatus: { active: 493, temporarily_closed: 2 },
    });
    expect(stats.currency).toBe('EGP');
    expect(stats.expensesByNeedType).toEqual([
      { needType: 'food', amount: 30560 },
      { needType: 'water', amount: 10170 },
      { needType: 'medical', amount: 27540 },
      { needType: 'shelter', amount: 45610 },
      { needType: 'other', amount: 4890 },
    ]);
    const sum = (rows) => rows.reduce((total, row) => total + row.amount, 0);
    expect(sum(stats.expensesByCenter)).toBe(118770);
    expect(sum(stats.donationsByDate)).toBe(154800);
    expect(sum(stats.donationsByChannel)).toBe(154800);
    expect(stats.donationsByChannel.map((row) => row.channel)).toEqual([
      'vodafone_cash',
      'etisalat_cash',
      'orange_cash',
      'instapay',
      'bank_transfer',
      'card',
      'in_kind',
    ]);
    expect(
      stats.deliveredRequestsByNeedType.reduce(
        (total, row) => total + row.delivered,
        0,
      ),
    ).toBe(62);
    expect(
      stats.deliveredRequestsByNeedType.reduce(
        (total, row) => total + row.total,
        0,
      ),
    ).toBe(200);
  });

  it('exposes aggregates only', async () => {
    const snapshot = suppliedSnapshot();
    const body = JSON.stringify(await service(snapshot).publicStats());
    for (const forbidden of [
      'donorName',
      'requestText',
      'tracking',
      'priority',
      'هبة ر.',
      'status"',
    ]) {
      expect(body).not.toContain(forbidden);
    }
    // No request text from the dataset appears.
    expect(body).not.toContain(read('requests')[0].text);
  });
});

describe('funding shortages', () => {
  it('flags only medical with the plan rule (earmarked < 50% of expenses)', async () => {
    const result = await service(suppliedSnapshot()).shortages();

    expect(result.threshold).toBe(0.5);
    expect(result.underfunded).toEqual(['medical']);
    expect(result.needTypes.find((row) => row.needType === 'medical')).toEqual({
      needType: 'medical',
      earmarkedIncoming: 1750,
      expenses: 27540,
      coverageRatio: 0.0635,
      underfunded: true,
      shortfall: 12020,
    });
    // Shelter is spent beyond its earmark, but above half: not flagged.
    expect(
      result.needTypes.find((row) => row.needType === 'shelter'),
    ).toMatchObject({
      earmarkedIncoming: 33750,
      expenses: 45610,
      underfunded: false,
      shortfall: 0,
    });
    // General donations are reported apart, not counted by the rule.
    expect(result.unearmarkedIncoming).toBe(55800);
    expect(result.basis).toBe('earmarked_donations_vs_expenses_by_need_type');
    expect(result).not.toHaveProperty('balance');
  });

  it('uses the configured threshold', async () => {
    const snapshot = suppliedSnapshot();
    const strict = await service(snapshot, {
      shortageThreshold: 0.8,
    }).shortages();
    expect(strict.threshold).toBe(0.8);
    expect(strict.underfunded).toEqual(['medical', 'shelter']);
    const lenient = await service(snapshot, {
      shortageThreshold: 0.05,
    }).shortages();
    expect(lenient.underfunded).toEqual([]);
  });

  it('never flags a need type with no expenses', async () => {
    const result = await service(
      snapshotFrom({
        donations: [
          {
            amount: '100.00',
            channel: 'card',
            earmarkNeedType: null,
            day: '2026-12-01',
          },
        ],
        requests: [],
      }),
    ).shortages();
    expect(result.underfunded).toEqual([]);
    for (const entry of result.needTypes) {
      expect(entry).toMatchObject({
        expenses: 0,
        coverageRatio: null,
        underfunded: false,
      });
    }
    expect(result.unearmarkedIncoming).toBe(100);
  });
});

describe('calculation edge cases', () => {
  it('starts at zero with no data', async () => {
    const stats = await service(
      snapshotFrom({ donations: [], requests: [] }),
    ).publicStats();
    expect(stats.totals).toEqual({
      incoming: 0,
      expenses: 0,
      balance: 0,
      donationCount: 0,
      deliveredRequests: 0,
      averageExpensePerDelivered: null,
    });
    expect(stats.funding.general).toEqual({ amount: 0, count: 0 });
    expect(stats.centers.total).toBe(0);
    expect(stats.donationsByDate).toEqual([]);
    expect(stats.expensesByCenter).toEqual([]);
  });

  it('adds money exactly (piasters, no floating-point drift)', async () => {
    const stats = await service(
      snapshotFrom({
        donations: [
          {
            amount: '0.10',
            channel: 'card',
            earmarkNeedType: null,
            day: '2026-12-01',
          },
          {
            amount: '0.20',
            channel: 'card',
            earmarkNeedType: null,
            day: '2026-12-01',
          },
        ],
        requests: [
          {
            aiNeedType: 'food',
            status: 'delivered',
            amountSpent: '0.30',
            centerId: 'c1',
          },
        ],
      }),
    ).publicStats();
    expect(stats.totals.incoming).toBe(0.3);
    expect(stats.totals.balance).toBe(0);
  });

  it('can report a negative balance', async () => {
    const stats = await service(
      snapshotFrom({
        donations: [
          {
            amount: '100.00',
            channel: 'card',
            earmarkNeedType: null,
            day: '2026-12-01',
          },
        ],
        requests: [
          {
            aiNeedType: 'water',
            status: 'delivered',
            amountSpent: '250.50',
            centerId: 'c1',
          },
        ],
      }),
    ).publicStats();
    expect(stats.totals.balance).toBe(-150.5);
  });
});

describe('public statistics API', () => {
  const app = () =>
    createApp({
      staffAuthenticator: (_request, _response, next) => next(),
      statsService: service(suppliedSnapshot()),
      statsRateLimiter: (_request, _response, next) => next(),
    });

  it('serves GET /stats/public without authentication, uncached', async () => {
    const response = await request(app()).get('/api/v1/stats/public');
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data.totals.balance).toBe(36030);
  });

  it('serves GET /stats/shortages without authentication', async () => {
    const response = await request(app()).get('/api/v1/stats/shortages');
    expect(response.status).toBe(200);
    expect(response.body.data.underfunded).toEqual(['medical']);
  });

  it('offers no write methods', async () => {
    const response = await request(app()).post('/api/v1/stats/public').send({});
    expect(response.status).toBe(404);
  });
});

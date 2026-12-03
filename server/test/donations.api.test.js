// Donations API: public creation and staff-only listing, through the real
// routes, validation and service. Only persistence is replaced.
import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { createDonationsService } from '../src/modules/donations/donations.service.js';
import { createIdempotencyService } from '../src/modules/idempotency/index.js';

const AID_CENTER = '0a000000-0000-4000-8000-000000000001';
const HOSPITAL = '0a000000-0000-4000-8000-000000000002';
const STAFF = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ORG = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const passThrough = (_request, _response, next) => next();

// Fixed test keys: no secret from the environment is needed.
const idempotencyService = createIdempotencyService({
  idempotencyKeyProvider: () => ({ keyVersion: 1, key: Buffer.alloc(32, 7) }),
  trackingDerivationKeyProvider: () => ({
    keyVersion: 1,
    key: Buffer.alloc(32, 8),
  }),
});
const donationsService = (repository) =>
  createDonationsService(repository, { idempotencyService });
const post = (app, key = randomUUID()) =>
  request(app).post('/api/v1/donations').set('Idempotency-Key', key);

function createRepository() {
  const stored = [];
  const records = new Map();
  let sequence = 0;
  const repository = {
    stored,
    records,
    // In memory: the operation runs against the repository itself.
    transaction: vi.fn(async (operation) => operation(repository)),
    findIdempotencyRecord: vi.fn(
      async (keyDigest) => records.get(keyDigest.toString('hex')) ?? null,
    ),
    createIdempotencyRecord: vi.fn(async (data) => {
      records.set(data.keyDigest.toString('hex'), {
        ...data,
        donation: stored.find((row) => row.id === data.donationId),
      });
      return { id: randomUUID() };
    }),
    findEarmarkCenter: vi.fn(async (id) =>
      id === AID_CENTER ? { id, name: 'مركز شباب تجريبي' } : null,
    ),
    create: vi.fn(async (data) => {
      sequence += 1;
      const row = {
        id: `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
        sourceId: null,
        createdAt: new Date('2026-12-03T10:00:00Z'),
        ...data,
        earmarkCenter: data.earmarkCenterId
          ? { id: data.earmarkCenterId, name: 'مركز شباب تجريبي' }
          : null,
      };
      stored.push(row);
      return row;
    }),
    list: vi.fn(async () => ({
      rows: [
        {
          id: '00000000-0000-4000-8000-0000000000d2',
          sourceId: 'don_0001',
          amount: '300.00',
          channel: 'bank_transfer',
          donorType: 'individual',
          donorName: 'هبة ر.',
          country: 'السعودية',
          earmarkNeedType: 'food',
          earmarkCenter: null,
          inKindDescription: null,
          createdAt: new Date('2026-11-14T08:09:00Z'),
        },
      ],
      total: 1,
      totalAmount: '300.00',
    })),
  };
  return repository;
}

const actors = {
  platform_admin: {
    staffUserId: STAFF,
    platformAdmin: true,
    roles: ['platform_admin'],
    permissions: [
      'dashboard:read',
      'requests:read',
      'platform:admin',
      'donations:read',
    ],
    organizationIds: [],
    organizations: [],
  },
  ngo_admin: {
    staffUserId: STAFF,
    platformAdmin: false,
    roles: ['ngo_admin'],
    permissions: ['dashboard:read', 'requests:read'],
    organizationIds: [ORG],
    organizations: [{ id: ORG, name: 'منظمة', role: 'ngo_admin' }],
  },
};

function build({ actor } = {}) {
  const repository = createRepository();
  const app = createApp({
    staffAuthenticator: (req, _res, next) => {
      if (actor) req.auth = actor;
      next();
    },
    donationsService: donationsService(repository),
    donationRateLimiter: passThrough,
  });
  return { app, repository };
}

const valid = {
  amount: 500,
  channel: 'vodafone_cash',
  donor_type: 'individual',
  donor_name: 'متبرع تجريبي',
  country: 'مصر',
  earmark_need_type: 'water',
  earmark_center_id: AID_CENTER,
};

describe('POST /api/v1/donations (public)', () => {
  it('records a valid donation and confirms it without donor details', async () => {
    const { app, repository } = build();
    const response = await post(app).send(valid);

    expect(response.status).toBe(201);
    expect(response.body.data).toEqual({
      id: '00000000-0000-4000-8000-000000000001',
      amount: 500,
      currency: 'EGP',
      channel: 'vodafone_cash',
      earmarkNeedType: 'water',
      earmarkCenter: { id: AID_CENTER, name: 'مركز شباب تجريبي' },
      createdAt: '2026-12-03T10:00:00.000Z',
    });
    expect(JSON.stringify(response.body)).not.toContain('متبرع تجريبي');
    // id and timestamp come from the server; the amount is an exact decimal.
    expect(repository.create).toHaveBeenCalledWith({
      amount: '500.00',
      channel: 'vodafone_cash',
      donorType: 'individual',
      donorName: 'متبرع تجريبي',
      country: 'مصر',
      earmarkNeedType: 'water',
      earmarkCenterId: AID_CENTER,
      inKindDescription: null,
    });
  });

  it('accepts anonymous donations (missing, null or blank name)', async () => {
    for (const donorName of [undefined, null, '', '   ']) {
      const { app, repository } = build();
      const body = {
        amount: 50,
        channel: 'instapay',
        donor_type: 'individual',
      };
      if (donorName !== undefined) body.donor_name = donorName;
      const response = await post(app).send(body);
      expect(response.status, String(donorName)).toBe(201);
      expect(repository.create.mock.calls[0][0]).toMatchObject({
        donorName: null,
        country: 'مصر', // default
        earmarkNeedType: null, // general donation
        earmarkCenterId: null,
      });
    }
  });

  it('records an in-kind donation with its description and estimated value', async () => {
    const { app, repository } = build();
    const response = await post(app).send({
      amount: 7000,
      channel: 'in_kind',
      donor_type: 'company',
      in_kind_description: '1000 زجاجة مياه 1.5 لتر',
      earmark_need_type: 'water',
    });
    expect(response.status).toBe(201);
    expect(repository.create.mock.calls[0][0]).toMatchObject({
      amount: '7000.00',
      channel: 'in_kind',
      inKindDescription: '1000 زجاجة مياه 1.5 لتر',
    });
  });

  it('requires a description for in-kind donations and refuses it otherwise', async () => {
    const { app, repository } = build();
    const missing = await post(app).send({
      amount: 100,
      channel: 'in_kind',
      donor_type: 'individual',
    });
    const unexpected = await post(app).send({
      amount: 100,
      channel: 'card',
      donor_type: 'individual',
      in_kind_description: '10 بطاطين',
    });
    expect(missing.status).toBe(400);
    expect(unexpected.status).toBe(400);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('rejects invalid amounts', async () => {
    const { app, repository } = build();
    for (const amount of [
      0,
      -50,
      1.234,
      10_000_000.01,
      '500',
      null,
      undefined,
      1e308,
    ]) {
      const response = await post(app).send({ ...valid, amount });
      expect(response.status, String(amount)).toBe(400);
    }
    // Infinity and NaN are not JSON; sent as raw text they are refused too.
    const raw = await post(app)
      .set('Content-Type', 'application/json')
      .send(
        '{"amount": Infinity, "channel": "card", "donor_type": "individual"}',
      );
    expect(raw.status).toBe(400);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('accepts two decimal places', async () => {
    const { app, repository } = build();
    const response = await post(app).send({ ...valid, amount: 99.95 });
    expect(response.status).toBe(201);
    expect(repository.create.mock.calls[0][0].amount).toBe('99.95');
  });

  it('rejects unknown channels, donor types and need types', async () => {
    const { app, repository } = build();
    for (const patch of [
      { channel: 'paypal' },
      { donor_type: 'anonymous' },
      { earmark_need_type: 'education' },
    ]) {
      const response = await post(app).send({ ...valid, ...patch });
      expect(response.status, JSON.stringify(patch)).toBe(400);
    }
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('refuses server-owned and unknown fields', async () => {
    const { app } = build();
    for (const patch of [
      { id: 'don_9999' },
      { created_at: '2026-01-01T00:00:00Z' },
      { donorName: 'x' },
    ]) {
      const response = await post(app).send({ ...valid, ...patch });
      expect(response.status, JSON.stringify(patch)).toBe(400);
    }
  });

  it('validates the earmarked center', async () => {
    const { app, repository } = build();
    const malformed = await post(app).send({
      ...valid,
      earmark_center_id: 'ctr_005',
    });
    expect(malformed.status).toBe(400);
    for (const id of [HOSPITAL, '0f000000-0000-4000-8000-000000000009']) {
      const response = await post(app).send({
        ...valid,
        earmark_center_id: id,
      });
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('EARMARK_CENTER_NOT_ELIGIBLE');
    }
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('is rate limited per connection', async () => {
    const repository = createRepository();
    const app = createApp({
      staffAuthenticator: passThrough,
      donationsService: donationsService(repository),
    });
    const statuses = [];
    for (let index = 0; index < 11; index += 1) {
      const response = await post(app).send(valid);
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 10).every((status) => status === 201)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe('POST /api/v1/donations idempotency', () => {
  it('returns the original donation for a retry with the same key', async () => {
    const { app, repository } = build();
    const key = randomUUID();
    const first = await post(app, key).send(valid);
    const retry = await post(app, key).send({ ...valid, amount: 500.0 });

    expect(first.status).toBe(201);
    expect(first.headers['idempotency-replayed']).toBe('false');
    expect(retry.status).toBe(200);
    expect(retry.headers['idempotency-replayed']).toBe('true');
    expect(retry.body.data).toEqual(first.body.data);
    expect(repository.stored).toHaveLength(1);
    expect(repository.records.size).toBe(1);
  });

  it('records independent donations for different keys', async () => {
    const { app, repository } = build();
    const first = await post(app).send(valid);
    const second = await post(app).send(valid);

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(first.body.data.id).not.toBe(second.body.data.id);
    expect(repository.stored).toHaveLength(2);
  });

  it('requires a UUID v4 Idempotency-Key', async () => {
    const { app, repository } = build();
    const missing = await request(app).post('/api/v1/donations').send(valid);
    const invalid = await post(app, 'not-a-key').send(valid);

    expect(missing.status).toBe(400);
    expect(invalid.status).toBe(400);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('refuses a key reused for a different donation, recording nothing', async () => {
    const { app, repository } = build();
    const key = randomUUID();
    await post(app, key).send(valid);
    const changed = await post(app, key).send({ ...valid, amount: 501 });

    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe('IDEMPOTENCY_PAYLOAD_MISMATCH');
    expect(repository.stored).toHaveLength(1);
    expect(repository.stored[0].amount).toBe('500.00');
  });

  it('retries a transaction that lost a race and then replays the winner', async () => {
    const { app, repository } = build();
    const key = randomUUID();
    const original = await post(app, key).send(valid);
    // The first attempt fails as a concurrent submission with the same key
    // would (unique key digest); the retry finds the stored record.
    repository.transaction.mockImplementationOnce(async () => {
      throw Object.assign(new Error('unique'), {
        code: 'P2002',
        meta: { target: ['key_digest'] },
      });
    });
    const retry = await post(app, key).send(valid);

    expect(retry.status).toBe(200);
    expect(retry.body.data.id).toBe(original.body.data.id);
    expect(repository.stored).toHaveLength(1);
  });
});

describe('GET /api/v1/donations (staff)', () => {
  it('requires staff authentication', async () => {
    const { app, repository } = build();
    const response = await request(app).get('/api/v1/donations');
    expect(response.status).toBe(401);
    expect(repository.list).not.toHaveBeenCalled();
  });

  it('is refused to organization roles without donations:read', async () => {
    const { app, repository } = build({ actor: actors.ngo_admin });
    const response = await request(app).get('/api/v1/donations');
    expect(response.status).toBe(403);
    expect(JSON.stringify(response.body)).not.toContain('هبة');
    expect(repository.list).not.toHaveBeenCalled();
  });

  it('lists donations with donor names for authorized staff', async () => {
    const { app, repository } = build({ actor: actors.platform_admin });
    const response = await request(app).get(
      '/api/v1/donations?page=1&pageSize=10&anonymous=false&earmarkNeedType=food',
    );
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data[0]).toMatchObject({
      sourceId: 'don_0001',
      amount: 300,
      donorName: 'هبة ر.',
      anonymous: false,
      country: 'السعودية',
    });
    expect(response.body.meta).toMatchObject({
      page: 1,
      pageSize: 10,
      total: 1,
      totalPages: 1,
      totalAmount: 300,
      currency: 'EGP',
    });
    expect(repository.list).toHaveBeenCalledWith(
      expect.objectContaining({ anonymous: 'false', earmarkNeedType: 'food' }),
    );
  });

  it('validates list filters', async () => {
    const { app } = build({ actor: actors.platform_admin });
    for (const query of [
      'pageSize=500',
      'channel=paypal',
      'createdFrom=2026-12-02T00:00:00Z&createdTo=2026-12-01T00:00:00Z',
      'donorName=x',
    ]) {
      const response = await request(app).get(`/api/v1/donations?${query}`);
      expect(response.status, query).toBe(400);
    }
  });
});

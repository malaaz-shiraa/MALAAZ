// Delivering a request records its expense (amount_spent): required,
// validated, written with the status and history in one transaction, and
// never twice. PostgreSQL behaviour is covered by finance.database.test.js.
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { digestSecret } from '../src/middleware/authorization.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';

const ORG = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const STAFF = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CENTER = '0a000000-0000-4000-8000-000000000001';
const ID = '1a000000-0000-4000-8000-000000000001';
const csrf = 'delivery-csrf';

const actorFor = (role) =>
  role === 'platform_admin'
    ? {
        staffUserId: STAFF,
        platformAdmin: true,
        roles: [role],
        permissions: ['dashboard:read', 'requests:read', 'platform:admin'],
        organizationIds: [],
        organizations: [],
      }
    : {
        staffUserId: STAFF,
        platformAdmin: false,
        roles: [role],
        permissions: ['dashboard:read', 'requests:read'],
        organizationIds: [ORG],
        organizations: [{ id: ORG, name: 'منظمة', role }],
      };

// A transactional in-memory store: a transaction works on a copy that is
// committed only when the operation succeeds (like the serializable
// Prisma transaction).
function createStore({ status = 'in_review', failHistory = false } = {}) {
  let state = {
    request: { id: ID, status, amountSpent: null, updatedAt: 1 },
    history: [],
  };
  const repository = {
    get state() {
      return state;
    },
    async transaction(operation) {
      const draft = structuredClone(state);
      const methods = {
        async findActiveStaff(id) {
          return id === STAFF ? { id } : null;
        },
        async findMutationState(id) {
          if (id !== ID) return null;
          return {
            id,
            status: draft.request.status,
            centerId: CENTER,
            center: { organizationId: ORG },
          };
        },
        async updateStatusIfCurrent(id, from, to, { amountSpent } = {}) {
          if (draft.request.status !== from) return { count: 0 };
          draft.request.status = to;
          draft.request.updatedAt += 1;
          if (amountSpent !== undefined)
            draft.request.amountSpent = amountSpent;
          return { count: 1 };
        },
        async createStatusHistory(entry) {
          if (failHistory) throw new Error('history write failed');
          draft.history.push(entry);
        },
      };
      const result = await operation(methods);
      state = draft;
      return result;
    },
  };
  return repository;
}

function build(role, store) {
  const app = createApp({
    staffAuthenticator: (req, _res, next) => {
      req.auth = { ...actorFor(role), csrfDigest: digestSecret(csrf) };
      next();
    },
    requestsService: createRequestsService(store),
  });
  return (body) =>
    request(app)
      .patch(`/api/v1/requests/${ID}/status`)
      .set('Cookie', `malaz_staff_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send(body);
}

describe('delivering a request records its expense', () => {
  it('saves status, amount and history together and updates the request', async () => {
    const store = createStore();
    const response = await build(
      'ngo_operator',
      store,
    )({
      status: 'delivered',
      amount_spent: 1310.5,
    });

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      id: ID,
      status: 'delivered',
      amountSpent: 1310.5,
    });
    expect(store.state.request).toMatchObject({
      status: 'delivered',
      amountSpent: '1310.50',
      updatedAt: 2,
    });
    expect(store.state.history).toEqual([
      expect.objectContaining({
        fromStatus: 'in_review',
        toStatus: 'delivered',
        changedByStaffId: STAFF,
        actorType: 'staff',
        amountSpent: '1310.50',
      }),
    ]);
  });

  it('requires a valid amount_spent', async () => {
    for (const amount of [undefined, 0, -10, 1.001, '100', null, 10_000_001]) {
      const store = createStore();
      const body = { status: 'delivered' };
      if (amount !== undefined) body.amount_spent = amount;
      const response = await build('ngo_admin', store)(body);
      expect(response.status, String(amount)).toBe(400);
      expect(store.state.request).toMatchObject({
        status: 'in_review',
        amountSpent: null,
      });
      expect(store.state.history).toEqual([]);
    }
  });

  it('refuses an amount for any other status', async () => {
    const store = createStore({ status: 'new' });
    const response = await build(
      'ngo_admin',
      store,
    )({
      status: 'in_review',
      amount_spent: 50,
    });
    expect(response.status).toBe(400);
    expect(store.state.request.status).toBe('new');
  });

  it('keeps the other status rules (cannot deliver a new request)', async () => {
    const store = createStore({ status: 'new' });
    const response = await build(
      'ngo_admin',
      store,
    )({
      status: 'delivered',
      amount_spent: 50,
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect(store.state.request.amountSpent).toBeNull();
  });

  it('prevents a repeated delivery', async () => {
    const store = createStore();
    const deliver = build('ngo_admin', store);
    expect(
      (await deliver({ status: 'delivered', amount_spent: 100 })).status,
    ).toBe(200);
    const again = await deliver({ status: 'delivered', amount_spent: 999 });

    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect(store.state.request.amountSpent).toBe('100.00');
    expect(store.state.history).toHaveLength(1);
  });

  it('writes nothing when a concurrent change wins the race', async () => {
    const store = createStore();
    const original = store.transaction;
    store.transaction = (operation) =>
      original.call(store, async (methods) =>
        operation({
          ...methods,
          // The status changed between the read and the conditional update.
          updateStatusIfCurrent: async () => ({ count: 0 }),
        }),
      );
    const response = await build(
      'ngo_admin',
      store,
    )({
      status: 'delivered',
      amount_spent: 100,
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('CONCURRENT_REQUEST_CHANGE');
    expect(store.state.request.amountSpent).toBeNull();
    expect(store.state.history).toEqual([]);
  });

  it('rolls back the status and expense when the history write fails', async () => {
    const store = createStore({ failHistory: true });
    const response = await build(
      'ngo_admin',
      store,
    )({
      status: 'delivered',
      amount_spent: 100,
    });
    expect(response.status).toBe(500);
    expect(store.state.request).toMatchObject({
      status: 'in_review',
      amountSpent: null,
    });
  });

  it('never lets a viewer record an expense', async () => {
    const store = createStore();
    const response = await build(
      'ngo_viewer',
      store,
    )({
      status: 'delivered',
      amount_spent: 100,
    });
    expect(response.status).toBe(403);
    expect(store.state.request.amountSpent).toBeNull();
  });

  it('clears the expense when a platform admin reopens the request', async () => {
    const store = createStore();
    await build('ngo_admin', store)({ status: 'delivered', amount_spent: 75 });
    const app = createApp({
      staffAuthenticator: (req, _res, next) => {
        req.auth = {
          ...actorFor('platform_admin'),
          csrfDigest: digestSecret(csrf),
        };
        next();
      },
      requestsService: createRequestsService(store),
    });
    const response = await request(app)
      .post(`/api/v1/requests/${ID}/reopen`)
      .set('Cookie', `malaz_staff_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send({ reason: 'تسليم ناقص' });

    expect(response.status).toBe(200);
    expect(store.state.request).toMatchObject({
      status: 'in_review',
      amountSpent: null,
    });
    // The delivery's history row keeps the amount as evidence.
    expect(store.state.history.map((entry) => entry.amountSpent)).toEqual([
      '75.00',
      undefined,
    ]);
  });
});

describe('service guard', () => {
  it('refuses a delivery without an amount even when called directly', async () => {
    const store = createStore();
    const service = createRequestsService(store);
    await expect(
      service.changeStatus({
        id: ID,
        nextStatus: 'delivered',
        actor: actorFor('ngo_admin'),
      }),
    ).rejects.toMatchObject({ status: 400, code: 'AMOUNT_SPENT_REQUIRED' });
    expect(store.state.request.status).toBe('in_review');
  });
});

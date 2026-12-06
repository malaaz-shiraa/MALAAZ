// RBAC matrix: every staff role against its own organization, another
// organization, unowned data and missing records, through the real routes,
// middleware, services and policies. Only persistence is replaced: by an
// in-memory store that applies the same organization scope as the Prisma
// repository (whose scoping contract is tested at the end of this file).
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import {
  digestSecret,
  permissionsByRole,
} from '../src/middleware/authorization.js';
import { createCenterOwnershipService } from '../src/modules/center-ownership/center-ownership.service.js';
import { requestCapabilities } from '../src/modules/requests/requests.policy.js';
import {
  createRequestsRepository,
  requestScopeWhere,
} from '../src/modules/requests/requests.repository.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';

const ORG_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORG_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const STAFF = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CENTER = {
  a1: '0a000000-0000-4000-8000-000000000001',
  a2: '0a000000-0000-4000-8000-000000000002',
  b1: '0b000000-0000-4000-8000-000000000001',
  b2: '0b000000-0000-4000-8000-000000000002',
  unowned1: '0c000000-0000-4000-8000-000000000001',
  unowned2: '0c000000-0000-4000-8000-000000000002',
};
const REQUEST = {
  own: '1a000000-0000-4000-8000-000000000001',
  foreign: '1b000000-0000-4000-8000-000000000001',
  unowned: '1c000000-0000-4000-8000-000000000001',
  missing: '1d000000-0000-4000-8000-000000000001',
};
const csrf = 'rbac-csrf';

const ROLES = ['platform_admin', 'ngo_admin', 'ngo_operator', 'ngo_viewer'];
function actorFor(role) {
  if (role === 'platform_admin')
    return {
      staffUserId: STAFF,
      platformAdmin: true,
      roles: ['platform_admin'],
      permissions: ['dashboard:read', 'requests:read', 'platform:admin'],
      organizationIds: [],
      organizations: [],
    };
  return {
    staffUserId: STAFF,
    platformAdmin: false,
    roles: [role],
    permissions: ['dashboard:read', 'requests:read'],
    organizationIds: [ORG_A],
    organizations: [{ id: ORG_A, name: 'منظمة أ', role }],
  };
}

// ------------------------------------------------------------ persistence
function createStore() {
  const centers = new Map([
    [CENTER.a1, ORG_A],
    [CENTER.a2, ORG_A],
    [CENTER.b1, ORG_B],
    [CENTER.b2, ORG_B],
    [CENTER.unowned1, null],
    [CENTER.unowned2, null],
  ]);
  const requests = new Map([
    [REQUEST.own, { status: 'new', centerId: CENTER.a1 }],
    [REQUEST.foreign, { status: 'new', centerId: CENTER.b1 }],
    [REQUEST.unowned, { status: 'new', centerId: CENTER.unowned1 }],
  ]);
  const writes = { status: [], assignment: [], overrides: [] };
  const inScope = (scope, centerId) =>
    scope.platformAdmin ||
    (centers.get(centerId) !== null &&
      (scope.organizationIds ?? []).includes(centers.get(centerId)));
  const repo = {
    async findActiveStaff(id) {
      return id === STAFF ? { id } : null;
    },
    async findMutationState(id, scope) {
      if (!scope) throw new Error('scope required');
      const row = requests.get(id);
      if (!row || !inScope(scope, row.centerId)) return null;
      return {
        id,
        status: row.status,
        centerId: row.centerId,
        center: { organizationId: centers.get(row.centerId) },
        aiPriorityScore: 50,
        priorityOverrides: [],
      };
    },
    async updateStatusIfCurrent(id, from, to, { amountSpent } = {}) {
      const row = requests.get(id);
      if (row?.status !== from) return { count: 0 };
      row.status = to;
      if (amountSpent !== undefined) row.amountSpent = amountSpent;
      return { count: 1 };
    },
    async createStatusHistory(entry) {
      writes.status.push(entry);
    },
    async findAssignableCenter(id) {
      return centers.has(id) ? { id, organizationId: centers.get(id) } : null;
    },
    async updateCenterIfCurrent(id, from, to) {
      const row = requests.get(id);
      if (row?.centerId !== from) return { count: 0 };
      row.centerId = to;
      return { count: 1 };
    },
    async createAssignmentHistory(entry) {
      writes.assignment.push(entry);
    },
    async createPriorityOverride(entry) {
      writes.overrides.push(entry);
    },
    async listEligibleCenters(organizationId) {
      return [...centers]
        .filter(
          ([, org]) => organizationId === undefined || org === organizationId,
        )
        .map(([id, org]) => ({ id, organizationId: org }));
    },
  };
  repo.transaction = (operation) => operation(repo);
  return { repo, requests, writes };
}

function appFor(role, { store = createStore(), ...services } = {}) {
  const actor = role && actorFor(role);
  const app = createApp({
    staffAuthenticator: (req, _res, next) => {
      if (actor) req.auth = { ...actor, csrfDigest: digestSecret(csrf) };
      next();
    },
    requestsService: createRequestsService(store.repo),
    ...services,
  });
  return { app, store };
}
const send = (app, method, path, body) => {
  let call = request(app)[method](path);
  if (method !== 'get')
    call = call
      .set('Cookie', `malaz_staff_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf);
  return body ? call.send(body) : call;
};

// ------------------------------------------------------ request operations
// Each operation starts from the state it needs; reassignment targets a
// second center of the request's own organization.
const sameOrgTarget = {
  [REQUEST.own]: CENTER.a2,
  [REQUEST.foreign]: CENTER.b2,
  [REQUEST.unowned]: CENTER.unowned2,
  [REQUEST.missing]: CENTER.a2,
};
const OPERATIONS = {
  accept: {
    from: 'new',
    call: (id) => [
      'patch',
      `/api/v1/requests/${id}/status`,
      { status: 'in_review' },
    ],
  },
  deliver: {
    from: 'in_review',
    call: (id) => [
      'patch',
      `/api/v1/requests/${id}/status`,
      { status: 'delivered', amount_spent: 1310 },
    ],
  },
  reject: {
    from: 'new',
    call: (id) => [
      'post',
      `/api/v1/requests/${id}/reject`,
      { reason: 'خارج النطاق' },
    ],
  },
  cancel: {
    from: 'new',
    call: (id) => [
      'post',
      `/api/v1/requests/${id}/cancel`,
      { reason: 'طلب مكرر' },
    ],
  },
  reopen: {
    from: 'delivered',
    call: (id) => [
      'post',
      `/api/v1/requests/${id}/reopen`,
      { reason: 'تسليم ناقص' },
    ],
  },
  reassign: {
    from: 'new',
    call: (id) => [
      'post',
      `/api/v1/requests/${id}/reassign`,
      { centerId: sameOrgTarget[id], reason: 'أقرب' },
    ],
  },
  priority_override: {
    from: 'new',
    created: true,
    call: (id) => [
      'post',
      `/api/v1/requests/${id}/priority-overrides`,
      { score: 80, reason: 'حالة طبية' },
    ],
  },
  eligible_centers: {
    from: 'new',
    call: (id) => ['get', `/api/v1/requests/${id}/eligible-centers`],
  },
};

// The agreed matrix for a request in the caller's own organization.
const OWN_ORG_ALLOWED = {
  platform_admin: Object.keys(OPERATIONS),
  ngo_admin: [
    'accept',
    'deliver',
    'reject',
    'cancel',
    'reassign',
    'priority_override',
    'eligible_centers',
  ],
  ngo_operator: ['accept', 'deliver', 'reject'],
  ngo_viewer: [],
};

function expectedFor(role, operation, target) {
  const platform = role === 'platform_admin';
  if (target === 'missing') {
    // Reopen is decided by role before any lookup, so it reveals nothing.
    if (operation === 'reopen' && !platform)
      return [403, 'REQUEST_OPERATION_FORBIDDEN'];
    return [404, 'NOT_FOUND'];
  }
  if (platform) return [200];
  if (target !== 'own') {
    if (operation === 'reopen') return [403, 'REQUEST_OPERATION_FORBIDDEN'];
    return [404, 'NOT_FOUND'];
  }
  return OWN_ORG_ALLOWED[role].includes(operation)
    ? [200]
    : [403, 'REQUEST_OPERATION_FORBIDDEN'];
}

const cases = [];
for (const role of ROLES)
  for (const operation of Object.keys(OPERATIONS))
    for (const target of ['own', 'foreign', 'unowned', 'missing'])
      cases.push([role, operation, target]);

describe('RBAC matrix: request operations', () => {
  it.each(cases)('%s → %s on %s request', async (role, operation, target) => {
    const store = createStore();
    const id = REQUEST[target];
    if (store.requests.has(id))
      store.requests.get(id).status = OPERATIONS[operation].from;
    const before = JSON.stringify(store.writes);
    const { app } = appFor(role, { store });
    const response = await send(app, ...OPERATIONS[operation].call(id));
    const [status, code] = expectedFor(role, operation, target);
    // A priority override creates a record (201); other operations answer 200.
    const success = OPERATIONS[operation].created ? 201 : 200;
    expect(response.status).toBe(status === 200 ? success : status);
    if (code) {
      expect(response.body.error.code).toBe(code);
      expect(JSON.stringify(store.writes)).toBe(before); // nothing written
    }
  });

  it('gives an identical answer for another organization and a missing request', async () => {
    for (const role of ['ngo_admin', 'ngo_operator', 'ngo_viewer']) {
      const { app } = appFor(role);
      const foreign = await send(
        app,
        ...OPERATIONS.accept.call(REQUEST.foreign),
      );
      const missing = await send(
        app,
        ...OPERATIONS.accept.call(REQUEST.missing),
      );
      expect([foreign.status, foreign.body.error]).toEqual([
        missing.status,
        { ...missing.body.error, requestId: foreign.body.error.requestId },
      ]);
    }
  });

  it('blocks NGO staff from moving a request to another organization', async () => {
    const { app, store } = appFor('ngo_admin');
    const response = await send(
      app,
      'post',
      `/api/v1/requests/${REQUEST.own}/reassign`,
      {
        centerId: CENTER.b1,
        reason: 'نقل',
      },
    );
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('CROSS_ORGANIZATION_REASSIGNMENT');
    expect(store.requests.get(REQUEST.own).centerId).toBe(CENTER.a1);
    const platform = appFor('platform_admin');
    expect(
      (
        await send(
          platform.app,
          'post',
          `/api/v1/requests/${REQUEST.own}/reassign`,
          { centerId: CENTER.b1, reason: 'نقل' },
        )
      ).status,
    ).toBe(200);
  });

  it('limits eligible centers to the request organization for NGO admins', async () => {
    const { app } = appFor('ngo_admin');
    const response = await send(
      app,
      ...OPERATIONS.eligible_centers.call(REQUEST.own),
    );
    expect(response.body.data.map((c) => c.organizationId)).toEqual([
      ORG_A,
      ORG_A,
    ]);
  });

  it('advertises exactly the capabilities the server enforces', () => {
    const capabilityOf = { eligible_centers: 'reassign' };
    for (const role of ROLES) {
      const advertised = requestCapabilities(actorFor(role), ORG_A);
      for (const operation of Object.keys(OPERATIONS)) {
        const allowed = expectedFor(role, operation, 'own')[0] === 200;
        expect(advertised.includes(capabilityOf[operation] ?? operation)).toBe(
          allowed,
        );
      }
      expect(requestCapabilities(actorFor(role), ORG_B).length > 0).toBe(
        role === 'platform_admin',
      );
    }
  });

  it('requires a session and CSRF for every request mutation', async () => {
    for (const [name, operation] of Object.entries(OPERATIONS)) {
      const [method, path, body] = operation.call(REQUEST.own);
      const anonymous = appFor(null).app;
      expect((await send(anonymous, method, path, body)).status).toBe(401);
      if (name === 'eligible_centers') continue;
      const client = request(appFor('platform_admin').app);
      const noCsrf = await client[method](path).send(body);
      expect(noCsrf.status).toBe(403);
      expect(noCsrf.body.error.code).toBe('CSRF_INVALID');
    }
  });
});

// ------------------------------------------------------------ center status
function centerPrisma() {
  const centers = {
    [CENTER.a1]: { organizationId: ORG_A },
    [CENTER.b1]: { organizationId: ORG_B },
    [CENTER.unowned1]: { organizationId: null },
  };
  const writes = [];
  const row = (id) =>
    centers[id] && {
      id,
      name: 'مركز',
      centerType: 'aid_center',
      governorate: 'القاهرة',
      city: 'القاهرة',
      operationalStatus: 'active',
      statusNote: null,
      statusUpdatedAt: new Date('2026-12-01T00:00:00Z'),
      organizationId: centers[id].organizationId,
      statusHistory: [],
    };
  const tx = {
    center: {
      findUnique: vi.fn(({ where }) => Promise.resolve(row(where.id) ?? null)),
      updateMany: vi.fn((args) => {
        writes.push(args);
        return Promise.resolve({ count: 1 });
      }),
    },
    centerStatusHistory: { create: vi.fn(() => Promise.resolve({ id: 'h' })) },
    administrativeAuditLog: { create: vi.fn(() => Promise.resolve({})) },
  };
  return { prisma: { ...tx, $transaction: (fn) => fn(tx) }, writes };
}

describe('RBAC matrix: center status', () => {
  const targets = {
    own: CENTER.a1,
    foreign: CENTER.b1,
    unowned: CENTER.unowned1,
    missing: '0d000000-0000-4000-8000-000000000001',
  };
  const changeExpected = (role, target) => {
    if (role === 'platform_admin') return target === 'missing' ? 404 : 200;
    if (role === 'ngo_admin' && target === 'own') return 200;
    return 403; // identical for foreign, unowned and missing centers
  };
  const viewExpected = (role, target) =>
    role === 'platform_admin'
      ? target === 'missing'
        ? 404
        : 200
      : target === 'own'
        ? 200
        : 404;

  const statusCases = [];
  for (const role of ROLES)
    for (const target of Object.keys(targets)) statusCases.push([role, target]);

  it.each(statusCases)(
    '%s changes the status of an %s center',
    async (role, target) => {
      const { prisma, writes } = centerPrisma();
      const { app } = appFor(role, {
        centerOwnershipService: createCenterOwnershipService(prisma),
      });
      const response = await send(
        app,
        'patch',
        `/api/v1/centers/${targets[target]}/status`,
        {
          status: 'temporarily_closed',
          expectedStatus: 'active',
          reason: 'صيانة',
        },
      );
      expect(response.status).toBe(changeExpected(role, target));
      if (response.status !== 200) expect(writes).toHaveLength(0);
    },
  );

  it.each(statusCases)(
    '%s views the status of an %s center',
    async (role, target) => {
      const { prisma } = centerPrisma();
      const { app } = appFor(role, {
        centerOwnershipService: createCenterOwnershipService(prisma),
      });
      const response = await send(
        app,
        'get',
        `/api/v1/centers/${targets[target]}/status`,
      );
      expect(response.status).toBe(viewExpected(role, target));
      if (response.status === 200)
        expect(response.body.data.canChangeStatus).toBe(
          changeExpected(role, target) === 200,
        );
    },
  );

  it('never accepts an ownership or organization field from the client', async () => {
    const { prisma, writes } = centerPrisma();
    const { app } = appFor('ngo_admin', {
      centerOwnershipService: createCenterOwnershipService(prisma),
    });
    const response = await send(
      app,
      'patch',
      `/api/v1/centers/${CENTER.b1}/status`,
      {
        status: 'damaged',
        expectedStatus: 'active',
        reason: 'x',
        organizationId: ORG_A,
      },
    );
    expect(response.status).toBe(400);
    expect(writes).toHaveLength(0);
  });
});

// -------------------------------------------- platform-only administration
const ADMIN_ROUTES = [
  ['get', '/api/v1/admin/organizations'],
  ['post', '/api/v1/admin/organizations', { name: 'منظمة' }],
  ['get', `/api/v1/admin/organizations/${ORG_A}`],
  ['patch', `/api/v1/admin/organizations/${ORG_A}`, { name: 'منظمة' }],
  [
    'post',
    `/api/v1/admin/organizations/${ORG_A}/activation`,
    { active: false },
  ],
  ['get', '/api/v1/admin/staff'],
  ['post', '/api/v1/admin/staff', {}],
  ['get', `/api/v1/admin/staff/${STAFF}`],
  ['post', `/api/v1/admin/staff/${STAFF}/activation`, { active: false }],
  ['post', `/api/v1/admin/staff/${STAFF}/revoke-sessions`],
  [
    'post',
    `/api/v1/admin/staff/${STAFF}/memberships`,
    { organizationId: ORG_A, role: 'ngo_admin' },
  ],
  [
    'patch',
    `/api/v1/admin/staff/${STAFF}/memberships/${ORG_A}`,
    { role: 'ngo_viewer' },
  ],
  ['delete', `/api/v1/admin/staff/${STAFF}/memberships/${ORG_A}`],
  ['get', '/api/v1/admin/centers'],
  ['get', `/api/v1/admin/centers/${CENTER.a1}/ownership`],
  [
    'put',
    `/api/v1/admin/centers/${CENTER.a1}/ownership`,
    { organizationId: ORG_A, reason: 'x' },
  ],
  [
    'patch',
    `/api/v1/admin/centers/${CENTER.a1}/status`,
    { status: 'damaged', expectedStatus: 'active', reason: 'x' },
  ],
];

function spyService() {
  const calls = [];
  const service = new Proxy(
    {},
    {
      get: (_target, name) => () => {
        calls.push(name);
        return Promise.resolve({ data: [], meta: {} });
      },
    },
  );
  return { service, calls };
}

describe('RBAC matrix: platform administration', () => {
  const adminCases = [];
  for (const role of ROLES.slice(1))
    for (const [method, path, body] of ADMIN_ROUTES)
      adminCases.push([role, method, path, body]);

  it.each(adminCases)(
    '%s is denied %s %s',
    async (role, method, path, body) => {
      const admin = spyService();
      const ownership = spyService();
      const { app } = appFor(role, {
        adminService: admin.service,
        centerOwnershipService: ownership.service,
      });
      const response = await send(app, method, path, body);
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('PERMISSION_DENIED');
      expect([...admin.calls, ...ownership.calls]).toEqual([]);
    },
  );

  it.each(ADMIN_ROUTES)(
    'anonymous is denied %s %s',
    async (method, path, body) => {
      const { app } = appFor(null, { adminService: spyService().service });
      expect((await send(app, method, path, body)).status).toBe(401);
    },
  );

  it.each(ADMIN_ROUTES)(
    'platform_admin passes the guard for %s %s',
    async (method, path, body) => {
      const { app } = appFor('platform_admin', {
        adminService: spyService().service,
        centerOwnershipService: spyService().service,
      });
      const response = await send(app, method, path, body);
      expect([401, 403]).not.toContain(response.status);
    },
  );
});

// ------------------------------------------------------------- dashboards
describe('RBAC matrix: dashboards use the session scope only', () => {
  it.each(ROLES)('%s reads the dashboard with its own scope', async (role) => {
    const scopes = [];
    const dashboardService = {
      summary: vi.fn((scope) => (scopes.push(scope), Promise.resolve({}))),
      centers: vi.fn((scope) => (scopes.push(scope), Promise.resolve([]))),
      finance: vi.fn((scope) => (scopes.push(scope), Promise.resolve({}))),
    };
    const { app } = appFor(role, { dashboardService });
    for (const path of [
      `/api/v1/dashboard/summary?organizationId=${ORG_B}`,
      `/api/v1/dashboard/centers?organizationId=${ORG_B}`,
      `/api/v1/dashboard/finance?organizationId=${ORG_B}`,
    ]) {
      const response = await send(app, 'get', path);
      expect([200, 400]).toContain(response.status);
    }
    expect(scopes).toHaveLength(3);
    for (const scope of scopes) {
      expect(scope.platformAdmin).toBe(role === 'platform_admin');
      expect(scope.organizationIds).toEqual(actorFor(role).organizationIds);
    }
  });
});

// -------------------------------------------------------------- donations
describe('RBAC matrix: donations (real role permissions)', () => {
  const donationsService = () => ({
    list: vi.fn(async () => ({ data: [], meta: {} })),
    submitPublic: vi.fn(async () => ({
      replayed: false,
      data: { id: '00000000-0000-4000-8000-000000000001' },
    })),
  });
  const appWithRealPermissions = (role, service) =>
    createApp({
      staffAuthenticator: (req, _res, next) => {
        if (role)
          req.auth = {
            ...actorFor(role),
            permissions: [...permissionsByRole[role]],
          };
        next();
      },
      donationsService: service,
      donationRateLimiter: (_req, _res, next) => next(),
    });

  it('grants donations:read (donor names) to platform administrators only', () => {
    for (const role of ROLES)
      expect(permissionsByRole[role].includes('donations:read')).toBe(
        role === 'platform_admin',
      );
  });

  it.each(ROLES)('%s and GET /donations', async (role) => {
    const service = donationsService();
    const response = await request(appWithRealPermissions(role, service)).get(
      '/api/v1/donations',
    );
    expect(response.status).toBe(role === 'platform_admin' ? 200 : 403);
    expect(service.list).toHaveBeenCalledTimes(
      role === 'platform_admin' ? 1 : 0,
    );
  });

  it('refuses GET /donations without a session', async () => {
    const response = await request(
      appWithRealPermissions(null, donationsService()),
    ).get('/api/v1/donations');
    expect(response.status).toBe(401);
  });

  it('lets anyone donate without a session', async () => {
    const service = donationsService();
    const response = await request(appWithRealPermissions(null, service))
      .post('/api/v1/donations')
      .set('Idempotency-Key', '6f1f0a3e-4b4c-4d1e-9f2a-1b2c3d4e5f60')
      .send({ amount: 10, channel: 'card', donor_type: 'individual' });
    expect(response.status).toBe(201);
    expect(service.submitPublic).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------- repository scoping contract (Prisma)
describe('request repository scoping contract', () => {
  const ngo = { platformAdmin: false, organizationIds: [ORG_A] };
  const platform = { platformAdmin: true, organizationIds: [] };

  it('derives the organization filter from the scope and fails closed without one', () => {
    expect(requestScopeWhere(platform)).toEqual({ deletedAt: null });
    expect(requestScopeWhere(ngo)).toEqual({
      deletedAt: null,
      OR: [
        { assignedOrganizationId: { in: [ORG_A] } },
        {
          assignedOrganizationId: null,
          center: { organizationId: { in: [ORG_A] } },
        },
      ],
    });
    expect(requestScopeWhere({ platformAdmin: false })).toEqual({
      deletedAt: null,
      OR: [
        { assignedOrganizationId: { in: [] } },
        {
          assignedOrganizationId: null,
          center: { organizationId: { in: [] } },
        },
      ],
    });
    expect(() => requestScopeWhere(undefined)).toThrow(/scope/);
  });

  it('scopes detail, mutation and list queries', async () => {
    const calls = [];
    const capture = (name) =>
      vi.fn(
        (args) => (
          calls.push([name, args]),
          Promise.resolve(
            name === 'count' ? 0 : name === 'findMany' ? [] : null,
          )
        ),
      );
    const client = {
      assistanceRequest: {
        findFirst: capture('findFirst'),
        findUnique: capture('findUnique'),
        findMany: capture('findMany'),
        count: capture('count'),
      },
    };
    const repository = createRequestsRepository(client);
    await repository.findById(REQUEST.foreign, ngo);
    await repository.findMutationState(REQUEST.foreign, ngo);
    await repository.list({ page: 1, pageSize: 25, centerId: CENTER.b1 }, ngo);
    expect(calls.map(([name]) => name)).not.toContain('findUnique');
    const expectedOrgScope = {
      OR: [
        { assignedOrganizationId: { in: [ORG_A] } },
        {
          assignedOrganizationId: null,
          center: { organizationId: { in: [ORG_A] } },
        },
      ],
    };
    for (const [, args] of calls) {
      if (args.where.AND) {
        expect(args.where.AND).toEqual(
          expect.arrayContaining([
            { deletedAt: null },
            expectedOrgScope,
            { centerId: CENTER.b1 },
          ]),
        );
      } else {
        expect(args.where).toMatchObject(expectedOrgScope);
      }
    }
  });
});

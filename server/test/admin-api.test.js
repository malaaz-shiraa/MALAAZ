import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { digestSecret } from '../src/middleware/authorization.js';
import { isAllowedCenterTransition } from '../src/modules/center-ownership/center-ownership.service.js';

const actorId = '11111111-1111-4111-8111-111111111111';
const organizationId = '22222222-2222-4222-8222-222222222222';
const csrf = 'csrf-proof';
function authenticator(role = 'platform_admin') {
  return (req, _res, next) => {
    req.auth = {
      staffUserId: actorId,
      roles: [role],
      platformAdmin: role === 'platform_admin',
      permissions:
        role === 'platform_admin' ? ['platform:admin'] : ['staff:admin'],
      csrfDigest: digestSecret(csrf),
      organizationIds: [],
    };
    next();
  };
}
function services() {
  return {
    centersService: { list: vi.fn(), get: vi.fn() },
    requestsService: {},
    guideService: {},
    trackingService: {},
    adminService: {
      listOrganizations: vi
        .fn()
        .mockResolvedValue({ data: [], meta: { page: 1 } }),
      createOrganization: vi
        .fn()
        .mockResolvedValue({ id: organizationId, name: 'منظمة اختبار' }),
      getOrganization: vi.fn(),
      updateOrganization: vi.fn(),
      setOrganizationActive: vi.fn(),
      listStaff: vi.fn(),
      getStaff: vi.fn(),
      createStaff: vi.fn(),
      setStaffActive: vi.fn(),
      revokeSessions: vi.fn(),
      createMembership: vi.fn(),
      updateMembership: vi.fn(),
      deactivateMembership: vi.fn(),
    },
    centerOwnershipService: {
      list: vi.fn().mockResolvedValue({ data: [], meta: { page: 1 } }),
      get: vi.fn().mockResolvedValue({ id: organizationId }),
      change: vi.fn().mockResolvedValue({ id: organizationId }),
      changeStatus: vi.fn().mockResolvedValue(undefined),
    },
  };
}

describe('platform administration API', () => {
  it('allows a platform administrator to list organizations', async () => {
    const app = createApp({
      ...services(),
      staffAuthenticator: authenticator(),
    });
    expect((await request(app).get('/api/v1/admin/organizations')).status).toBe(
      200,
    );
  });
  it('rejects NGO administrators from platform-wide administration', async () => {
    const app = createApp({
      ...services(),
      staffAuthenticator: authenticator('ngo_admin'),
    });
    expect((await request(app).get('/api/v1/admin/organizations')).status).toBe(
      403,
    );
  });
  it('requires CSRF on administrative mutations', async () => {
    const app = createApp({
      ...services(),
      staffAuthenticator: authenticator(),
    });
    expect(
      (
        await request(app)
          .post('/api/v1/admin/organizations')
          .send({ name: 'منظمة اختبار' })
      ).status,
    ).toBe(403);
  });
  it('accepts a valid CSRF proof and never accepts platform role input', async () => {
    const value = services();
    const app = createApp({ ...value, staffAuthenticator: authenticator() });
    const response = await request(app)
      .post('/api/v1/admin/organizations')
      .set('Cookie', `malaz_staff_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send({ name: 'منظمة اختبار' });
    expect(response.status).toBe(201);
    expect(value.adminService.createOrganization).toHaveBeenCalledWith(
      { name: 'منظمة اختبار' },
      expect.objectContaining({ staffUserId: actorId }),
    );
    const escalation = await request(app)
      .post('/api/v1/admin/staff')
      .set('Cookie', `malaz_staff_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send({
        username: 'user',
        displayName: 'موظف',
        password: 'secure-password',
        memberships: [],
        isPlatformAdmin: true,
      });
    expect(escalation.status).toBe(400);
    expect(value.adminService.createStaff).not.toHaveBeenCalled();
  });
  it('protects explicit center ownership changes with platform permission and CSRF', async () => {
    const value = services();
    const app = createApp({ ...value, staffAuthenticator: authenticator() });
    const centerId = '33333333-3333-4333-8333-333333333333';
    const denied = await request(app)
      .put(`/api/v1/admin/centers/${centerId}/ownership`)
      .send({ organizationId, reason: 'تغيير معتمد' });
    expect(denied.status).toBe(403);
    const accepted = await request(app)
      .put(`/api/v1/admin/centers/${centerId}/ownership`)
      .set('Cookie', `malaz_staff_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send({ organizationId, reason: 'تغيير معتمد' });
    expect(accepted.status).toBe(200);
    expect(value.centerOwnershipService.change).toHaveBeenCalledWith({
      centerId,
      organizationId,
      reason: 'تغيير معتمد',
      actor: expect.objectContaining({ staffUserId: actorId }),
    });
  });
  it('does not allow NGO administrators to list ownership records', async () => {
    const app = createApp({
      ...services(),
      staffAuthenticator: authenticator('ngo_admin'),
    });
    expect(
      (await request(app).get('/api/v1/admin/centers?unassigned=true')).status,
    ).toBe(403);
  });
  it('rejects ambiguous ownership list filters', async () => {
    const app = createApp({
      ...services(),
      staffAuthenticator: authenticator(),
    });
    const response = await request(app).get(
      `/api/v1/admin/centers?organizationId=${organizationId}&unassigned=false`,
    );
    expect(response.status).toBe(400);
  });
  it('protects center status changes with platform permission and CSRF', async () => {
    const value = services();
    const app = createApp({ ...value, staffAuthenticator: authenticator() });
    const centerId = '33333333-3333-4333-8333-333333333333';
    const path = `/api/v1/admin/centers/${centerId}/status`;
    const body = {
      status: 'damaged',
      expectedStatus: 'active',
      reason: 'تضرر المبنى',
    };
    expect((await request(app).patch(path).send(body)).status).toBe(403);
    const accepted = await request(app)
      .patch(path)
      .set('Cookie', `malaz_staff_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send(body);
    expect(accepted.status).toBe(200);
    expect(value.centerOwnershipService.changeStatus).toHaveBeenCalledWith({
      centerId,
      status: 'damaged',
      expectedStatus: 'active',
      reason: 'تضرر المبنى',
      actor: expect.objectContaining({ staffUserId: actorId }),
    });
  });
  it('requires a reason for every status change', async () => {
    const value = services();
    const app = createApp({ ...value, staffAuthenticator: authenticator() });
    const response = await request(app)
      .patch(
        '/api/v1/admin/centers/33333333-3333-4333-8333-333333333333/status',
      )
      .set('Cookie', `malaz_staff_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send({ status: 'active', expectedStatus: 'damaged', reason: '   ' });
    expect(response.status).toBe(400);
    expect(value.centerOwnershipService.changeStatus).not.toHaveBeenCalled();
  });
  it('does not allow NGO administrators to change center status', async () => {
    const value = services();
    const app = createApp({
      ...value,
      staffAuthenticator: authenticator('ngo_admin'),
    });
    const response = await request(app)
      .patch(
        '/api/v1/admin/centers/33333333-3333-4333-8333-333333333333/status',
      )
      .set('Cookie', `malaz_staff_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send({ status: 'active' });
    expect(response.status).toBe(403);
    expect(value.centerOwnershipService.changeStatus).not.toHaveBeenCalled();
  });
  it('follows the approved center lifecycle', () => {
    expect(isAllowedCenterTransition('active', 'damaged')).toBe(true);
    expect(isAllowedCenterTransition('damaged', 'active')).toBe(true);
    expect(
      isAllowedCenterTransition(
        'temporarily_closed',
        'permanently_unavailable',
      ),
    ).toBe(true);
    expect(isAllowedCenterTransition('permanently_unavailable', 'active')).toBe(
      false,
    );
    expect(isAllowedCenterTransition('active', 'active')).toBe(false);
  });
});

import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import {
  createStaffAuthenticator,
  digestSecret,
  requireCenterAccess,
  requireCsrf,
  requireOrganizationAccess,
  requirePermission,
} from '../src/middleware/authorization.js';
import { errorHandler } from '../src/middleware/error-handler.js';

function testApp(...middleware) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.log = { error: vi.fn() };
    next();
  });
  app.get('/resource', ...middleware, (_req, res) =>
    res.json({ success: true }),
  );
  app.use(errorHandler);
  return app;
}

describe('staff authorization boundaries', () => {
  it('rejects an insufficient role', async () => {
    const auth = (req, _res, next) => {
      req.auth = { staffUserId: 'staff', permissions: [] };
      next();
    };
    expect(
      (
        await request(testApp(auth, requirePermission('dashboard:read'))).get(
          '/resource',
        )
      ).status,
    ).toBe(403);
  });

  it('accepts an explicitly granted permission', async () => {
    const auth = (req, _res, next) => {
      req.auth = { staffUserId: 'staff', permissions: ['dashboard:read'] };
      next();
    };
    expect(
      (
        await request(testApp(auth, requirePermission('dashboard:read'))).get(
          '/resource',
        )
      ).status,
    ).toBe(200);
  });

  it('rejects cross-organization URL manipulation', async () => {
    const auth = (req, _res, next) => {
      req.auth = {
        staffUserId: 'staff',
        platformAdmin: false,
        organizationIds: ['owned'],
      };
      next();
    };
    const app = express();
    app.use(auth);
    app.get(
      '/resource/:organizationId',
      requireOrganizationAccess,
      (_req, res) => res.end(),
    );
    app.use(errorHandler);
    expect((await request(app).get('/resource/other')).status).toBe(403);
  });

  it('returns not found for a center outside the organization scope', async () => {
    const prisma = {
      center: {
        findUnique: vi.fn().mockResolvedValue({ organizationId: 'other' }),
      },
    };
    const app = express();
    app.use((req, _res, next) => {
      req.auth = { organizationIds: ['owned'] };
      req.log = { error: vi.fn() };
      next();
    });
    app.get('/center/:centerId', requireCenterAccess(prisma), (_req, res) =>
      res.end(),
    );
    app.use(errorHandler);
    expect((await request(app).get('/center/center-1')).status).toBe(404);
  });

  it('rejects missing CSRF proof', async () => {
    const auth = (req, _res, next) => {
      req.auth = { staffUserId: 'staff', csrfDigest: digestSecret('expected') };
      next();
    };
    const app = express();
    app.use(auth);
    app.post('/resource', requireCsrf, (_req, res) => res.end());
    app.use(errorHandler);
    expect((await request(app).post('/resource')).status).toBe(403);
  });

  it('does not authenticate an expired or revoked session', async () => {
    const prisma = {
      staffSession: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const app = testApp(
      createStaffAuthenticator(prisma),
      requirePermission('dashboard:read'),
    );
    const response = await request(app)
      .get('/resource')
      .set('Cookie', 'malaz_staff_session=opaque');
    expect(response.status).toBe(401);
    expect(prisma.staffSession.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          revokedAt: null,
          expiresAt: { gt: expect.any(Date) },
        }),
      }),
    );
  });
});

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

  describe('organization access is decided from the URL and the session only', () => {
    const appWith = (auth, path = '/org/:organizationId') => {
      const app = express();
      app.use(express.json());
      app.use((req, _res, next) => {
        if (auth) req.auth = auth;
        req.log = { error: vi.fn() };
        next();
      });
      app.post(path, requireOrganizationAccess, (_req, res) =>
        res.json({ ok: true }),
      );
      app.use(errorHandler);
      return app;
    };
    const member = {
      staffUserId: 'staff',
      platformAdmin: false,
      organizationIds: ['owned'],
    };

    it('allows a member of the organization in the URL', async () => {
      expect((await request(appWith(member)).post('/org/owned')).status).toBe(
        200,
      );
    });

    it('ignores a body organizationId the caller belongs to', async () => {
      const response = await request(appWith(member))
        .post('/org/other')
        .send({ organizationId: 'owned' });
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('ORGANIZATION_MISMATCH');
    });

    it('never authorizes from the body when the route has no organization', async () => {
      const response = await request(appWith(member, '/org'))
        .post('/org')
        .send({ organizationId: 'owned' });
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('ORGANIZATION_ACCESS_DENIED');
    });

    it('rejects a matching body for a foreign organization', async () => {
      const response = await request(appWith(member))
        .post('/org/other')
        .send({ organizationId: 'other' });
      expect(response.status).toBe(403);
    });

    it('requires an authenticated session', async () => {
      expect(
        (
          await request(appWith({ organizationIds: ['owned'] })).post(
            '/org/owned',
          )
        ).status,
      ).toBe(401);
      expect((await request(appWith(null)).post('/org/owned')).status).toBe(
        401,
      );
    });

    it('lets a platform administrator reach any organization', async () => {
      const admin = {
        staffUserId: 'a',
        platformAdmin: true,
        organizationIds: [],
      };
      expect((await request(appWith(admin)).post('/org/any')).status).toBe(200);
    });
  });

  it('treats an unowned center as outside every organization', async () => {
    const prisma = {
      center: {
        findUnique: vi.fn().mockResolvedValue({ organizationId: null }),
      },
    };
    const app = express();
    app.use((req, _res, next) => {
      req.auth = { staffUserId: 'staff', organizationIds: [null] };
      req.log = { error: vi.fn() };
      next();
    });
    app.get('/center/:centerId', requireCenterAccess(prisma), (_req, res) =>
      res.end(),
    );
    app.use(errorHandler);
    expect((await request(app).get('/center/c')).status).toBe(404);
  });

  it('requires a session before looking up a center', async () => {
    const prisma = { center: { findUnique: vi.fn() } };
    const app = express();
    app.get('/center/:centerId', requireCenterAccess(prisma), (_req, res) =>
      res.end(),
    );
    app.use(errorHandler);
    expect((await request(app).get('/center/c')).status).toBe(401);
    expect(prisma.center.findUnique).not.toHaveBeenCalled();
  });

  it('returns not found for a center outside the organization scope', async () => {
    const prisma = {
      center: {
        findUnique: vi.fn().mockResolvedValue({ organizationId: 'other' }),
      },
    };
    const app = express();
    app.use((req, _res, next) => {
      req.auth = { staffUserId: 'staff', organizationIds: ['owned'] };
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

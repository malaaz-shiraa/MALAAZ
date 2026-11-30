import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { envSchema } from '../src/config/env.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { createFixedWindowRateLimiter } from '../src/middleware/rate-limit.js';

const anonymous = (req, _res, next) => next();
const secret = Buffer.alloc(32, 7).toString('base64');
const baseEnv = {
  DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/malaz_test',
};

function appWith(overrides = {}) {
  return createApp({
    staffAuthenticator: anonymous,
    centersService: {
      list: vi.fn().mockResolvedValue({ data: [], meta: { page: 1 } }),
      get: vi.fn(),
    },
    ...overrides,
  });
}

describe('security headers', () => {
  it('sends hardening headers and a request id on every API response', async () => {
    const response = await request(appWith()).get('/api/v1/health');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['content-security-policy']).toContain(
      "frame-ancestors 'none'",
    );
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-request-id']).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });

  it('adds HSTS only in production', async () => {
    const response = await request(appWith({ production: true })).get(
      '/api/v1/health',
    );
    expect(response.headers['strict-transport-security']).toContain(
      'max-age=31536000',
    );
  });

  it('forbids storing private responses but lets public content revalidate', async () => {
    const app = appWith();
    expect(
      (await request(app).get('/api/v1/auth/me')).headers['cache-control'],
    ).toBe('no-store');
    expect(
      (await request(app).get('/api/v1/centers')).headers['cache-control'],
    ).toBe('no-cache');
  });

  it('keeps a well-formed incoming request id and replaces an unsafe one', async () => {
    const app = appWith();
    const kept = await request(app)
      .get('/api/v1/health')
      .set('X-Request-Id', 'edge-12345678');
    expect(kept.headers['x-request-id']).toBe('edge-12345678');
    const replaced = await request(app)
      .get('/api/v1/health')
      .set('X-Request-Id', 'not valid!');
    expect(replaced.headers['x-request-id']).not.toBe('not valid!');
  });
});

describe('readiness', () => {
  it('reports ready when the database answers', async () => {
    const prismaClient = { $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]) };
    const response = await request(appWith({ prismaClient })).get(
      '/api/v1/health/ready',
    );
    expect(response.status).toBe(200);
    expect(response.body.checks.database).toBe('ok');
  });

  it('reports 503 without leaking the database error', async () => {
    const prismaClient = {
      $queryRaw: vi.fn().mockRejectedValue(new Error('password=secret')),
    };
    const response = await request(appWith({ prismaClient })).get(
      '/api/v1/health/ready',
    );
    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain('secret');
  });
});

describe('rate limiting', () => {
  function limitedApp(options, trustProxy = false) {
    const app = express();
    app.set('trust proxy', trustProxy);
    app.get('/', createFixedWindowRateLimiter(options), (_req, res) =>
      res.json({ ok: true }),
    );
    app.use(errorHandler);
    return app;
  }

  it('returns Retry-After and the route-specific message when exceeded', async () => {
    const app = limitedApp({ limit: 1, message: 'Too many login attempts' });
    expect((await request(app).get('/')).status).toBe(200);
    const limited = await request(app).get('/');
    expect(limited.status).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(limited.body.error.message).toBe('Too many login attempts');
  });

  it('keys clients by forwarded address only when a proxy is trusted', async () => {
    const trusted = limitedApp({ limit: 1 }, 1);
    await request(trusted).get('/').set('X-Forwarded-For', '203.0.113.1');
    const other = await request(trusted)
      .get('/')
      .set('X-Forwarded-For', '203.0.113.2');
    expect(other.status).toBe(200);

    const direct = limitedApp({ limit: 1 }, false);
    await request(direct).get('/').set('X-Forwarded-For', '203.0.113.1');
    const spoofed = await request(direct)
      .get('/')
      .set('X-Forwarded-For', '203.0.113.2');
    expect(spoofed.status).toBe(429);
  });
});

describe('environment validation', () => {
  it('allows development without HMAC keys', () => {
    expect(envSchema.safeParse(baseEnv).success).toBe(true);
  });

  it('requires every HMAC key in production', () => {
    const result = envSchema.safeParse({ ...baseEnv, NODE_ENV: 'production' });
    expect(result.success).toBe(false);
    const fields = result.error.issues.map((issue) => issue.path[0]);
    expect(fields).toEqual(
      expect.arrayContaining([
        'MALAZ_IDEMPOTENCY_HMAC_SECRET',
        'MALAZ_TRACKING_DERIVATION_HMAC_SECRET',
        'MALAZ_IMPORT_TRACKING_HMAC_KEY',
      ]),
    );
  });

  it('accepts a complete production configuration', () => {
    const result = envSchema.safeParse({
      ...baseEnv,
      NODE_ENV: 'production',
      TRUST_PROXY: '1',
      MALAZ_IDEMPOTENCY_HMAC_SECRET: secret,
      MALAZ_IDEMPOTENCY_HMAC_KEY_VERSION: '1',
      MALAZ_TRACKING_DERIVATION_HMAC_SECRET: secret,
      MALAZ_TRACKING_DERIVATION_KEY_VERSION: '1',
      MALAZ_IMPORT_TRACKING_HMAC_KEY: 'x'.repeat(32),
    });
    expect(result.success).toBe(true);
    expect(result.data.TRUST_PROXY).toBe(1);
  });

  it.each([
    'postgresql://u:p@127.0.0.1:5432/malaz_dev',
    'postgresql://u:p@127.0.0.1:5432/malaz',
    'postgresql://u:p@127.0.0.1:5432/postgres',
    'postgresql://u:p@127.0.0.1:5432/malaz_test',
    'postgresql://u:p@127.0.0.1:5432/malaz_qa_dev?x=1',
  ])('refuses to start the preview against %s', (url) => {
    const result = envSchema.safeParse({
      DATABASE_URL: url,
      MALAZ_PREVIEW_MODE: '1',
      MALAZ_PROTECTED_DATABASES: 'malaz_qa_dev',
    });
    expect(result.success).toBe(false);
    expect(result.error.issues[0].path).toEqual(['DATABASE_URL']);
  });

  it('allows the preview against an isolated QA database', () => {
    for (const name of ['malaz_qa', 'malaz_preview', 'malaz_qa_e2e'])
      expect(
        envSchema.safeParse({
          DATABASE_URL: `postgresql://u:p@127.0.0.1:55433/${name}`,
          MALAZ_PREVIEW_MODE: '1',
        }).success,
      ).toBe(true);
  });

  it('does not restrict the database outside preview mode', () => {
    expect(
      envSchema.safeParse({
        DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/malaz_dev',
      }).success,
    ).toBe(true);
  });

  it('rejects short secrets', () => {
    const result = envSchema.safeParse({
      ...baseEnv,
      MALAZ_IMPORT_TRACKING_HMAC_KEY: 'short',
    });
    expect(result.success).toBe(false);
  });
});

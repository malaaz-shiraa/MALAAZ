import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import request from 'supertest';

import { createApp } from '../src/app.js';
import { digestSecret } from '../src/middleware/authorization.js';
import { createConfiguredAiService } from '../src/modules/ai/index.js';
import {
  createRemoteAssessmentProvider,
  MAX_RESPONSE_BYTES,
} from '../src/modules/ai/providers/remote-assessment.provider.js';
import { createIdempotencyService } from '../src/modules/idempotency/index.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';
import {
  json,
  startFakeAiService,
  validAssessment,
} from './support/fake-ai-service.js';

// Contract tests against a local stand-in for the AI team's service.
// Synthetic text only; nothing leaves 127.0.0.1.
const TEXT = 'ابني بينزف ومحتاج اسعاف احنا ٥ افراد';
const API_KEY = 'test-only-ai-key-0123456789';
let fake;

beforeAll(async () => {
  fake = await startFakeAiService();
});
afterAll(() => fake.close());
beforeEach(() => {
  fake.received.length = 0;
  fake.aborted.length = 0;
  fake.respond((_req, res) => json(res, 200, validAssessment()));
});

const provider = (overrides = {}) =>
  createRemoteAssessmentProvider({
    baseUrl: fake.baseUrl,
    apiKey: API_KEY,
    timeoutMs: 400,
    ...overrides,
  });
const respondWith = (body, status = 200, headers) =>
  fake.respond((_req, res) => json(res, status, body, headers));
const expectCode = (promise, code) =>
  expect(promise).rejects.toMatchObject({ code });

describe('remote assessment adapter — request', () => {
  it('sends only the minimum input to POST /v1/assess with the bearer key', async () => {
    await provider().assessRequest(TEXT);
    expect(fake.received).toHaveLength(1);
    const [call] = fake.received;
    expect(call.method).toBe('POST');
    expect(call.path).toBe('/v1/assess');
    expect(call.headers.authorization).toBe(`Bearer ${API_KEY}`);
    expect(call.body).toEqual({
      text: TEXT,
      people_count: null,
      days_waiting: 0,
    });
    // No tracking code, location, center, staff, session or record id.
    expect(Object.keys(call.body).sort()).toEqual([
      'days_waiting',
      'people_count',
      'text',
    ]);
    expect(call.headers.cookie).toBeUndefined();
  });

  it('uses the configured path and omits the key when none is configured', async () => {
    await provider({
      assessPath: '/api/assess',
      apiKey: undefined,
    }).assessRequest(TEXT);
    expect(fake.received[0].path).toBe('/api/assess');
    expect(fake.received[0].headers.authorization).toBeUndefined();
  });
});

describe('remote assessment adapter — valid answers', () => {
  it('maps a genuine model result with production provenance and the canonical reason', async () => {
    const result = await provider().assessRequest(TEXT);
    expect(result.classification).toEqual({
      needType: 'medical',
      peopleCount: 5,
      isVulnerable: true,
      isUrgent: true,
      isRequest: true,
      provider: 'malaz_ai_service:gemini',
      providerVersion: 'test-2026.12',
      providerMode: 'production',
    });
    expect(result.priority).toMatchObject({
      priorityScore: 85,
      priorityReason: 'احتياج طبي + فئة أولى بالرعاية + حالة عاجلة + 5 أفراد',
      provider: 'malaz_ai_service:gemini',
    });
  });

  it.each([
    ['food', 35, 'احتياج غذاء'],
    ['water', 45, 'احتياج مياه'],
    ['medical', 50, 'احتياج طبي'],
    ['shelter', 35, 'احتياج إيواء'],
    ['other', 15, 'احتياج أخرى'],
  ])('accepts need type %s', async (needType, score, reason) => {
    respondWith(
      validAssessment({
        need_type: needType,
        people_count: null,
        is_vulnerable: false,
        is_urgent: false,
        priority_score: score,
        priority_reason: reason,
      }),
    );
    const result = await provider().assessRequest('نص تجريبي');
    expect(result.classification.needType).toBe(needType);
    expect(result.priority).toMatchObject({
      priorityScore: score,
      priorityReason: reason,
    });
  });

  it('keeps an unknown people count as null (never invented)', async () => {
    respondWith(
      validAssessment({
        people_count: null,
        priority_score: 80,
        priority_reason: 'احتياج طبي + فئة أولى بالرعاية + حالة عاجلة',
      }),
    );
    expect(
      (await provider().assessRequest('نص')).classification.peopleCount,
    ).toBeNull();
  });

  it('accepts a non-request (score 5)', async () => {
    respondWith(
      validAssessment({
        need_type: 'other',
        people_count: null,
        is_vulnerable: false,
        is_urgent: false,
        is_request: false,
        priority_score: 5,
        priority_reason: 'مش طلب مساعدة',
      }),
    );
    const result = await provider().assessRequest('شكرا على المساعدة');
    expect(result.classification.isRequest).toBe(false);
    expect(result.priority).toMatchObject({
      priorityScore: 5,
      priorityReason: 'مش طلب مساعدة',
    });
  });

  it('accepts the 100 cap', async () => {
    respondWith(
      validAssessment({
        people_count: 400,
        priority_score: 95,
        priority_reason: 'x',
      }),
    );
    expect((await provider().assessRequest('نص')).priority.priorityScore).toBe(
      95,
    );
  });

  it('records the remote keyword fallback as such, never as Gemini', async () => {
    respondWith(
      validAssessment({
        provider: 'keywords',
        provider_version: 'kw-3',
        fallback_used: true,
      }),
    );
    const result = await provider().assessRequest('نص');
    expect(result.classification.provider).toBe(
      'malaz_ai_service:keyword_fallback',
    );
    expect(result.priority.provider).toBe('malaz_ai_service:keyword_fallback');
  });

  it('accepts unknown extra fields from a newer service version', async () => {
    respondWith({ ...validAssessment(), confidence: 0.9 });
    await expect(provider().assessRequest('نص')).resolves.toBeDefined();
  });
});

describe('remote assessment adapter — rejected answers', () => {
  it.each([
    [
      'a missing field',
      (() => {
        const b = validAssessment();
        delete b.is_urgent;
        return b;
      })(),
    ],
    ['an unknown need type', validAssessment({ need_type: 'weapons' })],
    [
      'an Arabic need label instead of the enum',
      validAssessment({ need_type: 'طبي' }),
    ],
    ['a score above 100', validAssessment({ priority_score: 101 })],
    ['a fractional score', validAssessment({ priority_score: 84.5 })],
    ['a string score', validAssessment({ priority_score: '85' })],
    ['a string boolean', validAssessment({ is_urgent: 'true' })],
    ['a zero head count', validAssessment({ people_count: 0 })],
    ['an empty reason', validAssessment({ priority_reason: '  ' })],
    ['a missing provider version', validAssessment({ provider_version: '' })],
    ['an array body', [validAssessment()]],
  ])('rejects %s', async (_label, body) => {
    respondWith(body);
    await expectCode(provider().assessRequest('نص'), 'AI_INVALID_OUTPUT');
  });

  it('rejects a score that does not follow the agreed formula', async () => {
    respondWith(validAssessment({ priority_score: 60 }));
    await expectCode(provider().assessRequest('نص'), 'AI_CONTRACT_MISMATCH');
  });

  it('rejects an unexpected provider label that claims not to be a fallback', async () => {
    respondWith(validAssessment({ provider: 'unknown-llm' }));
    await expectCode(provider().assessRequest('نص'), 'AI_UNTRUSTED_PROVENANCE');
  });

  it('rejects a non-JSON body', async () => {
    fake.respond((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('not json');
    });
    await expectCode(provider().assessRequest('نص'), 'AI_INVALID_OUTPUT');
  });

  it('rejects a non-JSON content type', async () => {
    fake.respond((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<html>');
    });
    await expectCode(provider().assessRequest('نص'), 'AI_INVALID_OUTPUT');
  });

  it('rejects an oversized body (declared or streamed)', async () => {
    respondWith({
      ...validAssessment(),
      padding: 'x'.repeat(MAX_RESPONSE_BYTES),
    });
    await expectCode(provider().assessRequest('نص'), 'AI_RESPONSE_TOO_LARGE');
    fake.respond((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          ...validAssessment(),
          padding: 'y'.repeat(MAX_RESPONSE_BYTES),
        }),
      );
    });
    await expectCode(provider().assessRequest('نص'), 'AI_RESPONSE_TOO_LARGE');
  });
});

describe('remote assessment adapter — transport failures', () => {
  it.each([
    [401, 'AI_AUTH_FAILED'],
    [403, 'AI_AUTH_FAILED'],
    [429, 'AI_RATE_LIMITED'],
    [500, 'AI_UPSTREAM_ERROR'],
    [503, 'AI_UPSTREAM_ERROR'],
    [404, 'AI_BAD_STATUS'],
  ])('maps HTTP %i to %s', async (status, code) => {
    respondWith({ detail: 'remote error with internals' }, status);
    await expectCode(provider().assessRequest('نص'), code);
  });

  it('refuses redirects and does not follow them', async () => {
    fake.respond((_req, res) => {
      res.writeHead(302, { location: `${fake.baseUrl}/elsewhere` });
      res.end();
    });
    await expectCode(provider().assessRequest('نص'), 'AI_REDIRECT_REFUSED');
    expect(fake.received.map((r) => r.path)).toEqual(['/v1/assess']);
  });

  it('times out and cancels the HTTP request', async () => {
    fake.respond(() => {}); // never answers
    await expectCode(
      provider({ timeoutMs: 150 }).assessRequest('نص'),
      'AI_TIMEOUT',
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.aborted).toHaveLength(1);
  });

  it('reports an unreachable service', async () => {
    const closed = await startFakeAiService();
    const url = closed.baseUrl;
    await closed.close();
    await expectCode(
      createRemoteAssessmentProvider({
        baseUrl: url,
        timeoutMs: 400,
      }).assessRequest('نص'),
      'AI_UNREACHABLE',
    );
  });

  it('never puts the text, the key or the remote body in an error', async () => {
    respondWith({ detail: 'internal stack with secrets' }, 500);
    const error = await provider()
      .assessRequest(TEXT)
      .catch((e) => e);
    const serialized = JSON.stringify({ ...error, message: error.message });
    expect(serialized).not.toContain(TEXT);
    expect(serialized).not.toContain(API_KEY);
    expect(serialized).not.toContain('internal stack');
  });

  it('checks health without sending any text', async () => {
    fake.respond((_req, res) => json(res, 200, { status: 'ok' }));
    expect(await provider().health()).toEqual({ reachable: true, status: 200 });
    expect(fake.received[0]).toMatchObject({
      method: 'GET',
      path: '/health',
      body: null,
    });
  });
});

describe('configured service (remote with local fallback)', () => {
  const config = (overrides = {}) => ({
    AI_PROVIDER: 'remote',
    AI_REMOTE_BASE_URL: fake.baseUrl,
    AI_REMOTE_ASSESS_PATH: '/v1/assess',
    AI_REMOTE_HEALTH_PATH: '/health',
    AI_REMOTE_API_KEY: API_KEY,
    AI_REMOTE_TIMEOUT_MS: 300,
    ...overrides,
  });

  it('defaults to the local provider and never calls the network', async () => {
    const ai = createConfiguredAiService({ config: { AI_PROVIDER: 'mock' } });
    expect(ai.mode).toBe('mock');
    expect((await ai.assessRequest(TEXT)).classification.providerMode).toBe(
      'mock',
    );
    expect(fake.received).toHaveLength(0);
  });

  it.each([
    ['unavailable (500)', (_req, res) => json(res, 500, {})],
    ['too slow', () => {}],
    ['invalid', (_req, res) => json(res, 200, { need_type: 'x' })],
    ['unauthorized', (_req, res) => json(res, 401, {})],
  ])(
    'falls back to the local provider when the service is %s, logging only a code',
    async (_label, behaviour) => {
      fake.respond(behaviour);
      const logger = { warn: vi.fn() };
      const ai = createConfiguredAiService({ config: config(), logger });
      const result = await ai.assessRequest(TEXT);
      expect(result.classification).toMatchObject({
        provider: 'malaz_deterministic_mock',
        providerMode: 'mock',
        needType: 'medical',
      });
      expect(logger.warn).toHaveBeenCalledOnce();
      const logged = JSON.stringify(logger.warn.mock.calls);
      expect(logged).toMatch(/AI_[A-Z_]+/);
      expect(logged).not.toContain(TEXT);
      expect(logged).not.toContain(API_KEY);
      expect(logged).not.toContain(fake.baseUrl);
    },
  );

  it('keeps the staff test endpoints local in remote mode and restricts health', async () => {
    const csrf = 'remote-csrf';
    const appAs = (actor) =>
      createApp({
        aiService: createConfiguredAiService({ config: config() }),
        staffAuthenticator: (req, _res, next) => {
          req.auth = { ...actor, csrfDigest: digestSecret(csrf) };
          next();
        },
      });
    const viewer = {
      staffUserId: '44444444-4444-4444-8444-444444444444',
      platformAdmin: false,
      roles: ['ngo_viewer'],
      permissions: ['dashboard:read', 'requests:read'],
      organizationIds: [],
      organizations: [],
    };
    const classify = await request(appAs(viewer))
      .post('/api/v1/ai/classify')
      .set('Cookie', `malaz_staff_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send({ text: TEXT });
    expect(classify.status).toBe(200);
    expect(classify.body.data).toMatchObject({ providerMode: 'mock' });
    const priority = await request(appAs(viewer))
      .post('/api/v1/ai/priority')
      .set('Cookie', `malaz_staff_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send({ needType: 'medical', isUrgent: true });
    expect(priority.status).toBe(200);
    expect(priority.body.data.priorityScore).toBe(65);
    expect(fake.received).toHaveLength(0);

    const denied = await request(appAs(viewer)).get('/api/v1/ai/health');
    expect(denied.status).toBe(403);
    const admin = {
      ...viewer,
      platformAdmin: true,
      roles: ['platform_admin'],
      permissions: ['platform:admin', 'requests:read'],
    };
    fake.respond((_req, res) => json(res, 200, { status: 'ok' }));
    const health = await request(appAs(admin)).get('/api/v1/ai/health');
    expect(health.status).toBe(200);
    expect(health.body.data).toEqual({
      mode: 'remote',
      reachable: true,
      status: 200,
    });
    expect(JSON.stringify(health.body)).not.toContain(fake.baseUrl);
    expect(fake.received.map((entry) => entry.path)).toEqual(['/health']);
  });

  it('reports health with mode and reachability only', async () => {
    fake.respond((_req, res) => json(res, 200, { status: 'ok' }));
    const health = await createConfiguredAiService({
      config: config(),
    }).health();
    expect(health).toEqual({ mode: 'remote', reachable: true, status: 200 });
  });
});

// Submission flow with the remote provider: Express stays the system of
// record (fake repository, real service logic).
describe('submission with the remote provider', () => {
  const centerId = '11111111-1111-4111-8111-111111111111';
  const config = {
    AI_PROVIDER: 'remote',
    AI_REMOTE_BASE_URL: '',
    AI_REMOTE_ASSESS_PATH: '/v1/assess',
    AI_REMOTE_HEALTH_PATH: '/health',
    AI_REMOTE_API_KEY: API_KEY,
    AI_REMOTE_TIMEOUT_MS: 300,
  };
  function setup({ eligible = true, existing = null } = {}) {
    const transaction = {
      findIdempotencyRecord: vi.fn().mockResolvedValue(existing),
      findRequestByTrackingDigest: vi.fn().mockResolvedValue(null),
      findEligibleCenter: vi
        .fn()
        .mockResolvedValue(eligible ? { id: centerId } : null),
      createPublicRequest: vi.fn().mockResolvedValue({
        id: 'r1',
        status: 'new',
        createdAt: new Date('2026-12-02T00:00:00Z'),
      }),
      createStatusHistory: vi.fn(),
      createAiAssessments: vi.fn(),
      createIdempotencyRecord: vi.fn(),
    };
    const repository = {
      findIdempotencyRecord: vi.fn().mockResolvedValue(existing),
      transaction: (operation) => operation(transaction),
    };
    const service = createRequestsService(repository, {
      aiService: createConfiguredAiService({
        config: { ...config, AI_REMOTE_BASE_URL: fake.baseUrl },
      }),
      trackingKeyProvider: () => ({
        keyVersion: 1,
        key: 'test-only-key-material-of-at-least-32-bytes',
      }),
      idempotencyService: createIdempotencyService({
        idempotencyKeyProvider: () => ({
          keyVersion: 1,
          key: Buffer.alloc(32, 1),
        }),
        trackingDerivationKeyProvider: () => ({
          keyVersion: 1,
          key: Buffer.alloc(32, 2),
        }),
      }),
    });
    return { service, transaction };
  }
  const submit = (service) =>
    service.submitPublic({
      centerId,
      text: TEXT,
      idempotencyKey: '123e4567-e89b-42d3-a456-426614174000',
    });

  it('stores the remote assessment with its provenance; Express keeps the tracking code', async () => {
    const { service, transaction } = setup();
    const result = await submit(service);
    expect(result.data.tracking_code).toMatch(/^MZ-/);
    expect(result.data.urgent).toBe(true);
    expect(transaction.createPublicRequest.mock.calls[0][0]).toMatchObject({
      aiNeedType: 'medical',
      aiPeopleCount: 5,
      aiPriorityScore: 85,
    });
    expect(
      transaction.createAiAssessments.mock.calls[0][0].map((a) => [
        a.provider,
        a.providerMode,
      ]),
    ).toEqual([
      ['malaz_ai_service:gemini', 'production'],
      ['malaz_ai_service:gemini', 'production'],
    ]);
    expect(fake.received).toHaveLength(1);
  });

  it('still creates the request when the service fails (local fallback provenance)', async () => {
    fake.respond((_req, res) => json(res, 503, {}));
    const { service, transaction } = setup();
    const result = await submit(service);
    expect(result.data.tracking_code).toMatch(/^MZ-/);
    expect(transaction.createAiAssessments.mock.calls[0][0][0]).toMatchObject({
      provider: 'malaz_deterministic_mock',
      providerMode: 'mock',
    });
  });

  it('does not call the service again for a replayed submission', async () => {
    const { service } = setup({ existing: { id: 'already' } });
    await submit(service).catch(() => {});
    expect(fake.received).toHaveLength(0);
  });

  it('refuses a center that closed during the assessment, without saving', async () => {
    const { service, transaction } = setup({ eligible: false });
    await expect(submit(service)).rejects.toMatchObject({
      code: 'CENTER_NOT_ELIGIBLE',
    });
    expect(transaction.createPublicRequest).not.toHaveBeenCalled();
    expect(fake.received).toHaveLength(1); // assessed once, outside the transaction
  });
});

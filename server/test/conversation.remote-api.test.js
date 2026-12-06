import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { createApp } from '../src/app.js';
import { envSchema } from '../src/config/env.js';
import { createConfiguredConversationService } from '../src/modules/conversation/index.js';
import { understandMessage } from '../src/modules/conversation/providers/mock-conversation.provider.js';
import { createFixedWindowRateLimiter } from '../src/middleware/rate-limit.js';
import { json, startFakeAiService } from './support/fake-ai-service.js';

// Synthetic text only. The fake service stands in for a future conversation
// service on 127.0.0.1.
const API_KEY = 'test-only-conversation-key-01';
const fresh = {
  has_description: false,
  need_types: [],
  people_count: null,
  people_count_status: 'not_mentioned',
};
const turn = (overrides = {}) => ({
  message: 'احنا 5 افراد ومحتاجين مياه',
  pending_field: null,
  draft: fresh,
  asked: [],
  ...overrides,
});
const remoteAnswer = (overrides = {}) => ({
  ...understandMessage({
    message: 'احنا 5 افراد ومحتاجين مياه',
    context: { pending_field: null, draft: fresh, asked: [] },
  }),
  provider: 'gemini',
  provider_version: 'conv-test-1',
  ...overrides,
});

let fake;
beforeAll(async () => {
  fake = await startFakeAiService();
});
afterAll(() => fake.close());
afterEach(() => {
  fake.received.length = 0;
});

const config = (overrides = {}) => ({
  CONVERSATION_AI_PROVIDER: 'remote',
  CONVERSATION_AI_REMOTE_BASE_URL: fake.baseUrl,
  CONVERSATION_AI_REMOTE_TURN_PATH: '/v1/conversation/turn',
  CONVERSATION_AI_REMOTE_HEALTH_PATH: '/health',
  CONVERSATION_AI_REMOTE_API_KEY: API_KEY,
  CONVERSATION_AI_REMOTE_TIMEOUT_MS: 300,
  ...overrides,
});

describe('remote conversation provider', () => {
  it('sends only the message and the structured context, with the key', async () => {
    fake.respond((_req, res) => json(res, 200, remoteAnswer()));
    const service = createConfiguredConversationService({ config: config() });
    const reply = await service.turn(turn());
    const [sent] = fake.received;
    expect(sent.method).toBe('POST');
    expect(sent.path).toBe('/v1/conversation/turn');
    expect(sent.headers.authorization).toBe(`Bearer ${API_KEY}`);
    expect(sent.body).toEqual({
      message: 'احنا 5 افراد ومحتاجين مياه',
      context: { pending_field: null, draft: fresh, asked: [] },
    });
    expect(reply.provenance).toEqual({
      provider: 'gemini',
      provider_version: 'conv-test-1',
      mode: 'remote',
    });
    expect(reply.draft).toMatchObject({
      need_types: ['water'],
      people_count: 5,
    });
  });

  it.each([
    ['unavailable (503)', (_req, res) => json(res, 503, {})],
    ['too slow', () => {}],
    ['unauthorized', (_req, res) => json(res, 401, {})],
    ['invalid JSON', (_req, res) => json(res, 200, '{"intent":')],
    [
      'extra fields',
      (_req, res) =>
        json(res, 200, { ...remoteAnswer(), tracking_code: 'MZ-1' }),
    ],
    [
      'a redirect',
      (_req, res) => {
        res.writeHead(302, { location: 'http://127.0.0.1:1/x' });
        res.end();
      },
    ],
  ])(
    'falls back to the local provider when the service is %s',
    async (_label, behaviour) => {
      fake.respond(behaviour);
      const logger = { warn: vi.fn() };
      const service = createConfiguredConversationService({
        config: config(),
        logger,
      });
      const reply = await service.turn(turn());
      expect(reply.provenance.mode).toBe('fallback');
      expect(reply.draft).toMatchObject({
        need_types: ['water'],
        people_count: 5,
      });
      const logged = JSON.stringify(logger.warn.mock.calls);
      expect(logged).toMatch(/AI_[A-Z_]+/);
      expect(logged).not.toContain('مياه');
      expect(logged).not.toContain(API_KEY);
      expect(
        fake.received.every((entry) => entry.path === '/v1/conversation/turn'),
      ).toBe(true);
    },
  );

  it('defaults to the local provider, which never calls the network', async () => {
    const service = createConfiguredConversationService({ config: {} });
    const reply = await service.turn(turn());
    expect(reply.provenance.mode).toBe('mock');
    expect(fake.received).toHaveLength(0);
  });
});

describe('POST /api/v1/conversation/turn', () => {
  const app = () =>
    createApp({ staffAuthenticator: (_req, _res, next) => next() });

  it('answers with the structured draft and the next question', async () => {
    const response = await request(app())
      .post('/api/v1/conversation/turn')
      .send(turn());
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data).toMatchObject({
      draft: {
        has_description: true,
        need_types: ['water'],
        people_count: 5,
        people_count_status: 'stated',
      },
      next: { step: 'center' },
      provenance: { mode: 'mock' },
    });
  });

  it.each([
    [
      'an unknown field',
      turn({ center_id: '11111111-1111-4111-8111-111111111111' }),
    ],
    ['an empty message', turn({ message: '   ' })],
    ['a very long message', turn({ message: 'م'.repeat(2001) })],
    [
      'an unsupported need',
      turn({ draft: { ...fresh, need_types: ['cash'] } }),
    ],
    [
      'a count without a status',
      turn({ draft: { ...fresh, people_count: 4 } }),
    ],
    ['an unknown step', turn({ pending_field: 'submit' })],
    [
      'a string boolean',
      turn({ draft: { ...fresh, has_description: 'true' } }),
    ],
  ])('rejects %s (400)', async (_label, body) => {
    const response = await request(app())
      .post('/api/v1/conversation/turn')
      .send(body);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('is rate limited per client', async () => {
    const limited = createApp({
      staffAuthenticator: (_req, _res, next) => next(),
      conversationRateLimiter: createFixedWindowRateLimiter({ limit: 2 }),
    });
    for (let i = 0; i < 2; i += 1)
      expect(
        (await request(limited).post('/api/v1/conversation/turn').send(turn()))
          .status,
      ).toBe(200);
    expect(
      (await request(limited).post('/api/v1/conversation/turn').send(turn()))
        .status,
    ).toBe(429);
  });
});

describe('conversation provider configuration', () => {
  const base = {
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/malaz_test',
  };
  it('defaults to the local mock, separate from the assessment provider', () => {
    const parsed = envSchema.parse(base);
    expect(parsed.CONVERSATION_AI_PROVIDER).toBe('mock');
    expect(parsed.AI_PROVIDER).toBe('mock');
    expect(parsed.CONVERSATION_AI_REMOTE_TURN_PATH).toBe(
      '/v1/conversation/turn',
    );
    expect(parsed.CONVERSATION_AI_REMOTE_TIMEOUT_MS).toBe(19_500);
  });
  it.each([
    [{ CONVERSATION_AI_PROVIDER: 'remote' }, 'CONVERSATION_AI_REMOTE_BASE_URL'],
    [
      {
        CONVERSATION_AI_PROVIDER: 'remote',
        CONVERSATION_AI_REMOTE_BASE_URL: 'http://ai.example.org',
      },
      'CONVERSATION_AI_REMOTE_BASE_URL',
    ],
    [
      {
        CONVERSATION_AI_PROVIDER: 'remote',
        CONVERSATION_AI_REMOTE_BASE_URL: 'https://u:p@ai.example.org',
      },
      'CONVERSATION_AI_REMOTE_BASE_URL',
    ],
    [
      { CONVERSATION_AI_REMOTE_TURN_PATH: '//evil' },
      'CONVERSATION_AI_REMOTE_TURN_PATH',
    ],
    [{ AI_REMOTE_TIMEOUT_MS: '26000' }, 'AI_REMOTE_TIMEOUT_MS'],
    [
      { CONVERSATION_AI_REMOTE_TIMEOUT_MS: '26000' },
      'CONVERSATION_AI_REMOTE_TIMEOUT_MS',
    ],
  ])('rejects an unsafe configuration %#', (overrides, field) => {
    const result = envSchema.safeParse({ ...base, ...overrides });
    expect(result.success).toBe(false);
    expect(result.error.issues.map((issue) => issue.path[0])).toContain(field);
  });
  it('accepts https, or http on loopback', () => {
    expect(
      envSchema.safeParse({
        ...base,
        CONVERSATION_AI_PROVIDER: 'remote',
        CONVERSATION_AI_REMOTE_BASE_URL: 'https://ai.example.org',
      }).success,
    ).toBe(true);
    expect(
      envSchema.safeParse({
        ...base,
        CONVERSATION_AI_PROVIDER: 'remote',
        CONVERSATION_AI_REMOTE_BASE_URL: 'http://127.0.0.1:8080',
      }).success,
    ).toBe(true);
  });
});

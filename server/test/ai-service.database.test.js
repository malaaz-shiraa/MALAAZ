import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { disconnectDatabase, prisma } from '../src/database/prisma.js';
import { createConfiguredAiService } from '../src/modules/ai/index.js';
import { createConfiguredConversationService } from '../src/modules/conversation/index.js';
import { createIdempotencyService } from '../src/modules/idempotency/index.js';
import { createRequestsRepository } from '../src/modules/requests/requests.repository.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';
import {
  assertRehearsalDatabase,
  REQUEST_HISTORY_TRIGGERS,
  withTriggersDisabled,
} from './helpers/database-triggers.js';
import {
  pythonServiceAvailable,
  startPythonAiService,
} from './support/python-ai-service.js';

// End to end, rehearsal database only:
//   HTTP POST /api/v1/requests (Express) → remote adapter → Python FastAPI
//   (real app, fake Gemini) → validation → PostgreSQL.
// Then the Python service is stopped: MALAZ falls back to its local rules
// and still creates the request exactly once.
// Opt-in: MALAZ_RUN_AI_SERVICE_DATABASE_TESTS=1 and ai/.venv present.
const enabled =
  process.env.MALAZ_RUN_AI_SERVICE_DATABASE_TESTS === '1' &&
  pythonServiceAvailable();
const TOKEN = 'e2e-test-token-0123456789abcdefgh';
const marker = randomUUID().slice(0, 8);
let service;
let center;
let app;
const created = [];

function appFor(baseUrl) {
  const requestsService = createRequestsService(
    createRequestsRepository(prisma),
    {
      aiService: createConfiguredAiService({
        config: {
          AI_PROVIDER: 'remote',
          AI_REMOTE_BASE_URL: baseUrl,
          AI_REMOTE_ASSESS_PATH: '/v1/assess',
          AI_REMOTE_HEALTH_PATH: '/health',
          AI_REMOTE_API_KEY: TOKEN,
          AI_REMOTE_TIMEOUT_MS: 3000,
        },
      }),
      trackingKeyProvider: () => ({ keyVersion: 1, key: Buffer.alloc(32, 61) }),
      idempotencyService: createIdempotencyService({
        idempotencyKeyProvider: () => ({
          keyVersion: 1,
          key: Buffer.alloc(32, 62),
        }),
        trackingDerivationKeyProvider: () => ({
          keyVersion: 1,
          key: Buffer.alloc(32, 63),
        }),
      }),
    },
  );
  return createApp({
    staffAuthenticator: (_req, _res, next) => next(),
    requestsService,
    conversationService: createConfiguredConversationService({
      config: {
        CONVERSATION_AI_PROVIDER: 'remote',
        CONVERSATION_AI_REMOTE_BASE_URL: baseUrl,
        CONVERSATION_AI_REMOTE_TURN_PATH: '/v1/conversation/turn',
        CONVERSATION_AI_REMOTE_HEALTH_PATH: '/health',
        CONVERSATION_AI_REMOTE_API_KEY: TOKEN,
        CONVERSATION_AI_REMOTE_TIMEOUT_MS: 2500,
      },
    }),
  });
}

async function submit(text, key = randomUUID()) {
  const response = await request(app)
    .post('/api/v1/requests')
    .set('Idempotency-Key', key)
    .send({ center_id: center.id, text });
  const rows = await prisma.assistanceRequest.findMany({
    where: { requestText: text },
    select: {
      id: true,
      aiNeedType: true,
      aiPeopleCount: true,
      aiPriorityScore: true,
      aiPriorityReason: true,
      aiAssessments: {
        select: {
          assessmentKind: true,
          provider: true,
          providerMode: true,
          providerVersion: true,
        },
      },
    },
  });
  created.push(...rows.map((row) => row.id));
  return { response, rows, key };
}

const provenance = (row) =>
  row.aiAssessments
    .map((a) => `${a.provider}|${a.providerMode}|${a.providerVersion}`)
    .sort();

describe.skipIf(!enabled)('Express → Python service → PostgreSQL', () => {
  beforeAll(async () => {
    await assertRehearsalDatabase(prisma);
    service = await startPythonAiService({ token: TOKEN });
    app = appFor(service.baseUrl);
    center = await prisma.center.create({
      data: {
        sourceId: `ai_service_${marker}`,
        name: `AI service QA ${marker}`,
        centerType: 'aid_center',
        latitude: 30.05,
        longitude: 31.24,
        governorate: 'القاهرة',
        city: 'القاهرة',
        source: 'isolated_test',
        operationalStatus: 'active',
      },
    });
  }, 30_000);

  afterAll(async () => {
    await service?.stop();
    if (center) {
      await withTriggersDisabled(prisma, REQUEST_HISTORY_TRIGGERS, async () => {
        await prisma.idempotencyRecord.deleteMany({
          where: { requestId: { in: created } },
        });
        await prisma.assistanceRequest.deleteMany({
          where: { id: { in: created } },
        });
      });
      await prisma.center.delete({ where: { id: center.id } });
    }
    await disconnectDatabase();
  });

  it('persists the Python service assessment with Gemini provenance', async () => {
    const { response, rows } = await submit(
      `احنا 6 وطفل صغير بينزف [${marker}] a`,
    );
    expect(response.status).toBe(201);
    expect(response.body.data.tracking_code).toMatch(/^MZ-/);
    expect(response.body.data.urgent).toBe(true);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      aiNeedType: 'medical',
      aiPeopleCount: 6,
      aiPriorityScore: 86,
      aiPriorityReason: 'احتياج طبي + فئة أولى بالرعاية + حالة عاجلة + 6 أفراد',
    });
    expect(provenance(rows[0])).toEqual([
      'malaz_ai_service:gemini|production|fake-gemini-test',
      'malaz_ai_service:gemini|production|fake-gemini-test',
    ]);
  });

  it('a whole remote conversation, reviewed and confirmed, is stored with its summary', async () => {
    const fresh = {
      has_description: false,
      need_types: [],
      people_count: null,
      people_count_status: 'not_mentioned',
    };
    let state = { pending_field: null, asked: [], draft: fresh };
    const words = [];
    const say = async (message) => {
      const response = await request(app)
        .post('/api/v1/conversation/turn')
        .send({ ...state, message });
      expect(response.status).toBe(200);
      const reply = response.body.data;
      expect(reply.provenance.mode).toBe('remote');
      if (reply.adds_detail) words.push(message);
      state = {
        pending_field: reply.next.step,
        asked: reply.asked,
        draft: reply.draft,
      };
      return reply;
    };
    await say(`عندي طفلين ومحتاج أكل ومياه [${marker}] d`);
    await say('أيوه');
    state.pending_field = 'review'; // the citizen chose a center
    await say('لا احنا 5 مش 3');
    const last = await say('مش محتاجين أكل');
    expect(last.draft).toMatchObject({
      need_types: ['water'],
      people_count: 5,
      people_count_status: 'stated',
    });
    // What the browser submits after the citizen confirms the review.
    const text = `[ملخص راجعه المواطن] الاحتياجات: مياه | عدد الأشخاص: 5\n${words.join('\n')}`;
    const { response, rows } = await submit(text);
    expect(response.status).toBe(201);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      aiNeedType: 'water',
      aiPeopleCount: 5,
      // water 45 + vulnerable 15 (children in the citizen's words) + 5 people
      aiPriorityScore: 65,
    });
    expect(new Set(provenance(rows[0]))).toEqual(
      new Set(['malaz_ai_service:gemini|production|fake-gemini-test']),
    );
  });

  it('a Gemini failure inside the service falls back to MALAZ rules', async () => {
    const { response, rows } = await submit(
      `محتاجين مياه #quota [${marker}] b`,
    );
    expect(response.status).toBe(201);
    expect(rows).toHaveLength(1);
    expect(rows[0].aiNeedType).toBe('water');
    expect(new Set(provenance(rows[0]))).toEqual(
      new Set(['malaz_deterministic_mock|mock|4']),
    );
  });

  it('with the Python service stopped, the request is still created exactly once', async () => {
    await service.stop();
    // The conversation keeps working on the local provider.
    const turn = await request(app)
      .post('/api/v1/conversation/turn')
      .send({
        pending_field: null,
        asked: [],
        draft: {
          has_description: false,
          need_types: [],
          people_count: null,
          people_count_status: 'not_mentioned',
        },
        message: 'احنا ٩ افراد والاكل مش مكفي',
      });
    expect(turn.status).toBe(200);
    expect(turn.body.data.provenance.mode).toBe('fallback');
    expect(turn.body.data.draft).toMatchObject({
      need_types: ['food'],
      people_count: 9,
    });
    const text = `احنا ٩ افراد والاكل مش مكفي [${marker}] c`;
    const first = await submit(text);
    expect(first.response.status).toBe(201);
    expect(first.rows).toHaveLength(1);
    expect(first.rows[0].aiNeedType).toBe('food');
    expect(new Set(provenance(first.rows[0]))).toEqual(
      new Set(['malaz_deterministic_mock|mock|4']),
    );
    // A retry with the same key replays; no second request.
    const again = await submit(text, first.key);
    expect(again.response.status).toBe(200);
    expect(again.response.headers['idempotency-replayed']).toBe('true');
    expect(again.response.body.data.tracking_code).toBe(
      first.response.body.data.tracking_code,
    );
    expect(
      await prisma.assistanceRequest.count({ where: { requestText: text } }),
    ).toBe(1);
  });
});

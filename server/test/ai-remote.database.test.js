import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { disconnectDatabase, prisma } from '../src/database/prisma.js';
import { createConfiguredAiService } from '../src/modules/ai/index.js';
import { createIdempotencyService } from '../src/modules/idempotency/index.js';
import { createRequestsRepository } from '../src/modules/requests/requests.repository.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';
import {
  assertRehearsalDatabase,
  REQUEST_HISTORY_TRIGGERS,
  withTriggersDisabled,
} from './helpers/database-triggers.js';
import { json, startFakeAiService } from './support/fake-ai-service.js';

// Opt-in, rehearsal database only. Real PostgreSQL + the local stand-in of the
// AI team's service: Express stays the system of record whatever the AI does.
const enabled = process.env.MALAZ_RUN_AI_REMOTE_DATABASE_TESTS === '1';
const marker = randomUUID().slice(0, 8);
let fake;
let center;
const created = [];

function serviceFor(fakeService) {
  return createRequestsService(createRequestsRepository(prisma), {
    aiService: createConfiguredAiService({
      config: {
        AI_PROVIDER: 'remote',
        AI_REMOTE_BASE_URL: fakeService.baseUrl,
        AI_REMOTE_ASSESS_PATH: '/v1/assess',
        AI_REMOTE_HEALTH_PATH: '/health',
        AI_REMOTE_API_KEY: 'test-only-ai-key-0123456789',
        AI_REMOTE_TIMEOUT_MS: 300,
      },
    }),
    trackingKeyProvider: () => ({ keyVersion: 1, key: Buffer.alloc(32, 51) }),
    idempotencyService: createIdempotencyService({
      idempotencyKeyProvider: () => ({
        keyVersion: 1,
        key: Buffer.alloc(32, 52),
      }),
      trackingDerivationKeyProvider: () => ({
        keyVersion: 1,
        key: Buffer.alloc(32, 53),
      }),
    }),
  });
}

async function submit(text) {
  const key = randomUUID();
  const result = await serviceFor(fake).submitPublic({
    centerId: center.id,
    text,
    idempotencyKey: key,
  });
  const row = await prisma.assistanceRequest.findFirst({
    where: { requestText: text },
    select: {
      id: true,
      aiNeedType: true,
      aiPriorityScore: true,
      aiPriorityReason: true,
      aiAssessments: {
        select: { provider: true, providerMode: true, providerVersion: true },
      },
    },
  });
  created.push(row.id);
  return { result, row, key };
}

describe.skipIf(!enabled)(
  'PostgreSQL submission with the remote AI provider',
  () => {
    beforeAll(async () => {
      await assertRehearsalDatabase(prisma);
      fake = await startFakeAiService();
      center = await prisma.center.create({
        data: {
          sourceId: `ai_remote_${marker}`,
          name: `AI remote QA ${marker}`,
          centerType: 'aid_center',
          latitude: 30.05,
          longitude: 31.24,
          governorate: 'القاهرة',
          city: 'القاهرة',
          source: 'isolated_test',
          operationalStatus: 'active',
        },
      });
    });

    afterAll(async () => {
      if (center) {
        await withTriggersDisabled(
          prisma,
          REQUEST_HISTORY_TRIGGERS,
          async () => {
            await prisma.idempotencyRecord.deleteMany({
              where: { requestId: { in: created } },
            });
            await prisma.assistanceRequest.deleteMany({
              where: { id: { in: created } },
            });
          },
        );
        await prisma.center.delete({ where: { id: center.id } });
      }
      await fake?.close();
      await disconnectDatabase();
    });

    it('persists the remote assessment with its provenance', async () => {
      const { result, row } = await submit(
        `ابني بينزف ومحتاج اسعاف احنا ٥ افراد ${marker} a`,
      );
      expect(result.data.tracking_code).toMatch(/^MZ-/);
      expect(result.data.urgent).toBe(true);
      expect(row).toMatchObject({
        aiNeedType: 'medical',
        aiPriorityScore: 85,
        aiPriorityReason:
          'احتياج طبي + فئة أولى بالرعاية + حالة عاجلة + 5 أفراد',
      });
      expect(
        row.aiAssessments
          .map((a) => `${a.provider}|${a.providerMode}|${a.providerVersion}`)
          .sort(),
      ).toEqual([
        'malaz_ai_service:gemini|production|test-2026.12',
        'malaz_ai_service:gemini|production|test-2026.12',
      ]);
    });

    it('persists the request with local provenance when the service fails', async () => {
      fake.respond((_req, res) => json(res, 503, {}));
      const { result, row } = await submit(
        `احنا ٩ افراد والاكل مش مكفي ${marker} b`,
      );
      expect(result.data.tracking_code).toMatch(/^MZ-/);
      expect(row.aiNeedType).toBe('food');
      expect(
        new Set(
          row.aiAssessments.map((a) => `${a.provider}|${a.providerMode}`),
        ),
      ).toEqual(new Set(['malaz_deterministic_mock|mock']));
    });

    it('replays a duplicate submission without a second AI call or a second request', async () => {
      fake.respond((_req, res) => json(res, 503, {}));
      const text = `محتاجين بطاطين ${marker} c`;
      const { key } = await submit(text);
      const calls = fake.received.length;
      const again = await serviceFor(fake).submitPublic({
        centerId: center.id,
        text,
        idempotencyKey: key,
      });
      expect(again.replayed).toBe(true);
      expect(fake.received.length).toBe(calls);
      expect(
        await prisma.assistanceRequest.count({ where: { requestText: text } }),
      ).toBe(1);
    });
  },
);

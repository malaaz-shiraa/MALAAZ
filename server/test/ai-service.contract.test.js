import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createConfiguredAiService } from '../src/modules/ai/index.js';
import {
  pythonServiceAvailable,
  startPythonAiService,
} from './support/python-ai-service.js';

// Contract test: MALAZ's real remote adapter (AI_PROVIDER=remote) against
// the AI team's real Python service over HTTP, with Gemini faked inside it.
// Opt-in: MALAZ_RUN_AI_SERVICE_TESTS=1 and ai/.venv present.
const enabled =
  process.env.MALAZ_RUN_AI_SERVICE_TESTS === '1' && pythonServiceAvailable();
const TOKEN = 'contract-test-token-0123456789abcdef';
let service;

const configured = (logger) =>
  createConfiguredAiService({
    config: {
      AI_PROVIDER: 'remote',
      AI_REMOTE_BASE_URL: service.baseUrl,
      AI_REMOTE_ASSESS_PATH: '/v1/assess',
      AI_REMOTE_HEALTH_PATH: '/health',
      AI_REMOTE_API_KEY: TOKEN,
      AI_REMOTE_TIMEOUT_MS: 3000,
    },
    logger,
  });

describe.skipIf(!enabled)('MALAZ adapter ↔ Python assessment service', () => {
  beforeAll(async () => {
    service = await startPythonAiService({ token: TOKEN });
  });
  afterAll(() => service?.stop());

  it.each([
    ['محتاجين مياه للشرب', 'water'],
    ['محتاجين أكل', 'food'],
    ['محتاجين دوا للضغط', 'medical'],
    ['محتاجين خيمة', 'shelter'],
    ['محتاجين ورق رسمي', 'other'],
  ])('accepts the service answer for %s', async (text, need) => {
    const logger = { warn: vi.fn() };
    const result = await configured(logger).assessRequest(text);
    expect(logger.warn).not.toHaveBeenCalled();
    expect(result.classification).toMatchObject({
      needType: need,
      provider: 'malaz_ai_service:gemini',
      providerVersion: 'fake-gemini-test',
      providerMode: 'production',
    });
  });

  it('passes the formula check on flags, counts and non-requests', async () => {
    const ai = configured({ warn: vi.fn() });
    const urgent = await ai.assessRequest('احنا 6 وطفل صغير بينزف');
    expect(urgent.priority).toMatchObject({
      priorityScore: 86,
      priorityReason: 'احتياج طبي + فئة أولى بالرعاية + حالة عاجلة + 6 أفراد',
      provider: 'malaz_ai_service:gemini',
    });
    expect(urgent.classification).toMatchObject({
      isUrgent: true,
      isVulnerable: true,
      peopleCount: 6,
    });
    const thanks = await ai.assessRequest('شكرا ليكم');
    expect(thanks.priority).toMatchObject({
      priorityScore: 5,
      priorityReason: 'مش طلب مساعدة',
    });
  });

  it.each([
    ['#quota', 'AI_RATE_LIMITED'],
    ['#unavailable', 'AI_UPSTREAM_ERROR'],
    ['#connection', 'AI_UPSTREAM_ERROR'],
    ['#invalid-json', 'AI_UPSTREAM_ERROR'],
    ['#count-9000', 'AI_UPSTREAM_ERROR'],
    ['#timeout', 'AI_UPSTREAM_ERROR'],
  ])(
    'falls back to the local rules on %s, logging only a code',
    async (marker, code) => {
      const logger = { warn: vi.fn() };
      const result = await configured(logger).assessRequest(
        `محتاجين مياه ${marker}`,
      );
      expect(result.classification).toMatchObject({
        provider: 'malaz_deterministic_mock',
        providerMode: 'mock',
        needType: 'water',
      });
      expect(logger.warn).toHaveBeenCalledWith({ code }, expect.any(String));
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('محتاجين');
    },
  );

  it('is refused with a wrong key (and MALAZ falls back)', async () => {
    const logger = { warn: vi.fn() };
    const ai = createConfiguredAiService({
      config: {
        AI_PROVIDER: 'remote',
        AI_REMOTE_BASE_URL: service.baseUrl,
        AI_REMOTE_ASSESS_PATH: '/v1/assess',
        AI_REMOTE_HEALTH_PATH: '/health',
        AI_REMOTE_API_KEY: 'wrong-token-0123456789abcdef',
        AI_REMOTE_TIMEOUT_MS: 3000,
      },
      logger,
    });
    const result = await ai.assessRequest('محتاجين مياه');
    expect(result.classification.providerMode).toBe('mock');
    expect(logger.warn).toHaveBeenCalledWith(
      { code: 'AI_AUTH_FAILED' },
      expect.any(String),
    );
  });

  it('reports health through MALAZ', async () => {
    expect(await configured().health()).toEqual({
      mode: 'remote',
      reachable: true,
      status: 200,
    });
  });
});

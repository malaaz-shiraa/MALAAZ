import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createConfiguredAiService } from '../src/modules/ai/index.js';
import { createConfiguredConversationService } from '../src/modules/conversation/index.js';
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

  const fresh = {
    has_description: false,
    need_types: [],
    people_count: null,
    people_count_status: 'not_mentioned',
  };
  const conversation = (logger) =>
    createConfiguredConversationService({
      config: {
        CONVERSATION_AI_PROVIDER: 'remote',
        CONVERSATION_AI_REMOTE_BASE_URL: service.baseUrl,
        CONVERSATION_AI_REMOTE_TURN_PATH: '/v1/conversation/turn',
        CONVERSATION_AI_REMOTE_HEALTH_PATH: '/health',
        CONVERSATION_AI_REMOTE_API_KEY: TOKEN,
        CONVERSATION_AI_REMOTE_TIMEOUT_MS: 2500,
      },
      logger,
    });

  it('runs a whole conversation through the Python service (Gemini faked)', async () => {
    const logger = { warn: vi.fn() };
    const chat = conversation(logger);
    let state = { pending_field: null, asked: [], draft: fresh };
    const say = async (message) => {
      const reply = await chat.turn({ ...state, message });
      state = {
        pending_field: reply.next.step,
        asked: reply.asked,
        draft: reply.draft,
      };
      return reply;
    };
    const first = await say('عندي طفلين ومحتاج أكل ومياه');
    expect(first.provenance).toEqual({
      provider: 'gemini',
      provider_version: 'fake-gemini-test',
      mode: 'remote',
    });
    expect(first.draft).toMatchObject({
      people_count: 3,
      people_count_status: 'proposed',
    });
    expect([...first.draft.need_types].sort()).toEqual(['food', 'water']);
    expect(first.next.message).toContain('3 أشخاص');
    const question = await say('ازاي اتابع طلبي بالكود؟');
    expect(question.understanding.faq_topic).toBe('tracking');
    expect(question.next.step).toBe('people_count');
    const confirmed = await say('أيوه');
    expect(confirmed.draft).toMatchObject({
      people_count: 3,
      people_count_status: 'stated',
    });
    expect(confirmed.next.step).toBe('center');
    state.pending_field = 'review';
    const corrected = await say('لا احنا 5 مش 3');
    expect(corrected.draft.people_count).toBe(5);
    const removed = await say('مش محتاجين أكل');
    expect(removed.draft.need_types).toEqual(['water']);
    expect(removed.next.step).toBe('review');
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it.each(['#quota', '#unavailable', '#extra-field', '#bad-topic', '#timeout'])(
    'falls back to the local conversation provider on %s',
    async (marker) => {
      const logger = { warn: vi.fn() };
      const reply = await conversation(logger).turn({
        pending_field: null,
        asked: [],
        draft: fresh,
        message: `محتاجين مياه ${marker}`,
      });
      expect(reply.provenance).toMatchObject({
        provider: 'malaz_conversation_mock',
        mode: 'fallback',
      });
      expect(reply.draft.need_types).toEqual(['water']);
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('محتاجين');
    },
  );

  it('supports every combination of assessment and conversation providers', async () => {
    const combos = [
      ['mock', 'mock', 'mock', 'mock'],
      ['remote', 'mock', 'production', 'mock'],
      ['mock', 'remote', 'mock', 'remote'],
      ['remote', 'remote', 'production', 'remote'],
    ];
    for (const [assessment, chat, assessmentMode, chatMode] of combos) {
      const ai = createConfiguredAiService({
        config: {
          AI_PROVIDER: assessment,
          AI_REMOTE_BASE_URL: service.baseUrl,
          AI_REMOTE_ASSESS_PATH: '/v1/assess',
          AI_REMOTE_HEALTH_PATH: '/health',
          AI_REMOTE_API_KEY: TOKEN,
          AI_REMOTE_TIMEOUT_MS: 3000,
        },
      });
      const conv = createConfiguredConversationService({
        config: {
          CONVERSATION_AI_PROVIDER: chat,
          CONVERSATION_AI_REMOTE_BASE_URL: service.baseUrl,
          CONVERSATION_AI_REMOTE_TURN_PATH: '/v1/conversation/turn',
          CONVERSATION_AI_REMOTE_HEALTH_PATH: '/health',
          CONVERSATION_AI_REMOTE_API_KEY: TOKEN,
          CONVERSATION_AI_REMOTE_TIMEOUT_MS: 2500,
        },
      });
      expect(
        (await ai.assessRequest('محتاجين مياه')).classification.providerMode,
      ).toBe(assessmentMode);
      expect(
        (
          await conv.turn({
            pending_field: null,
            asked: [],
            draft: fresh,
            message: 'محتاجين مياه',
          })
        ).provenance.mode,
      ).toBe(chatMode);
    }
  });

  it('applies the reviewed summary on the Python assessment path too', async () => {
    const result = await configured({ warn: vi.fn() }).assessRequest(
      '[ملخص راجعه المواطن] الاحتياجات: مياه، مأوى | عدد الأشخاص: 5\nاحنا 3 ومحتاجين أكل ومياه\nمش محتاجين أكل',
    );
    expect(result.classification).toMatchObject({
      needType: 'water',
      peopleCount: 5,
      provider: 'malaz_ai_service:gemini',
    });
    expect(result.priority.priorityScore).toBe(50);
  });
});

import { describe, expect, it, vi } from 'vitest';

import {
  decideNext,
  mergeTurn,
} from '../src/modules/conversation/conversation.policy.js';
import { createConversationService } from '../src/modules/conversation/conversation.service.js';
import { understandMessage } from '../src/modules/conversation/providers/mock-conversation.provider.js';

const fresh = {
  has_description: false,
  need_types: [],
  people_count: null,
  people_count_status: 'not_mentioned',
};
const start = { pending_field: null, asked: [], draft: fresh };

// Runs a whole conversation through the orchestrator, carrying the state
// the browser would carry between turns.
async function converse(service, messages, state = start) {
  const replies = [];
  let current = state;
  for (const message of messages) {
    const reply = await service.turn({ ...current, message });
    replies.push(reply);
    current = {
      pending_field: reply.next.step,
      asked: reply.asked,
      draft: reply.draft,
    };
  }
  return { replies, state: current, last: replies.at(-1) };
}

const validOutput = (overrides = {}) => ({
  ...understandMessage({ message: 'محتاجين مياه', context: { ...start } }),
  provider: 'gemini',
  provider_version: 'test-1',
  ...overrides,
});

describe('conversation policy', () => {
  it('never lets an implied count replace a stated one', () => {
    const turn = {
      pending_field: 'review',
      draft: {
        ...fresh,
        has_description: true,
        people_count: 5,
        people_count_status: 'stated',
      },
    };
    const { draft } = mergeTurn(turn, {
      ...validOutput(),
      people_count: { value: 3, status: 'proposed' },
    });
    expect(draft).toMatchObject({
      people_count: 5,
      people_count_status: 'stated',
    });
  });

  it('only accepts "not sure" as an answer to the count question', () => {
    const output = {
      ...validOutput(),
      people_count: { value: null, status: 'declined' },
    };
    expect(
      mergeTurn({ pending_field: null, draft: fresh }, output).draft
        .people_count_status,
    ).toBe('not_mentioned');
    expect(
      mergeTurn({ pending_field: 'people_count', draft: fresh }, output).draft
        .people_count_status,
    ).toBe('declined');
  });

  it('asks each question at most once, the count is optional', () => {
    const described = { ...fresh, has_description: true };
    expect(decideNext(fresh, [], null)).toBe('description');
    expect(decideNext(described, [], null)).toBe('needs');
    expect(decideNext(described, ['needs'], 'needs')).toBe('people_count');
    expect(decideNext(described, ['needs', 'people_count'], null)).toBe(
      'center',
    );
    expect(
      decideNext(
        { ...described, need_types: ['food'], people_count_status: 'declined' },
        ['people_count'],
        'people_count',
      ),
    ).toBe('center');
    // Corrections at the center choice or the review return there.
    expect(
      decideNext({ ...described, need_types: ['food'] }, [], 'review'),
    ).toBe('review');
  });
});

describe('conversation orchestrator (mock provider)', () => {
  const service = createConversationService();

  it('does not ask again for what the first message already said', async () => {
    const { replies } = await converse(service, [
      'احنا 6 افراد ومحتاجين أكل ومياه',
    ]);
    expect(replies[0].draft).toEqual({
      has_description: true,
      need_types: ['food', 'water'],
      people_count: 6,
      people_count_status: 'stated',
    });
    expect(replies[0].next.step).toBe('center');
    expect(replies[0].next.message).toContain('أكل ومياه');
  });

  it('confirms an implied count instead of assuming it', async () => {
    const { replies } = await converse(service, [
      'أنا عندي طفلين ومحتاج أكل ومياه ومش عارف أروح فين',
      'أيوه',
    ]);
    expect(replies[0].next).toMatchObject({
      step: 'people_count',
      message: expect.stringContaining('3 أشخاص'),
    });
    expect(replies[0].next.suggestions.map((s) => s.kind)).toEqual([
      'reply',
      'compose',
      'reply',
    ]);
    expect(replies[1].draft).toMatchObject({
      people_count: 3,
      people_count_status: 'stated',
    });
    expect(replies[1].next.step).toBe('center');
  });

  it('keeps context across messages and asks one clear question at a time', async () => {
    const { replies } = await converse(service, [
      'السلام عليكم',
      'محتاج مساعدة ضروري',
      'أكل للعيال',
      'مش متأكد',
    ]);
    expect(replies.map((r) => r.next.step)).toEqual([
      'description',
      'needs',
      'people_count',
      'center',
    ]);
    expect(replies[2].draft.need_types).toEqual(['food']);
    expect(replies[3].draft).toMatchObject({
      people_count: null,
      people_count_status: 'declined',
    });
    expect(replies[3].next.message).toContain('مش ضروري');
  });

  it('applies corrections made at the review and returns to it', async () => {
    const state = {
      pending_field: 'review',
      asked: ['people_count'],
      draft: {
        has_description: true,
        need_types: ['food', 'water'],
        people_count: 3,
        people_count_status: 'stated',
      },
    };
    const { replies } = await converse(
      service,
      ['لا احنا 5 مش 3', 'وكمان محتاجين بطاطين', 'مش محتاجين أكل'],
      state,
    );
    expect(replies.map((r) => r.next.step)).toEqual([
      'review',
      'review',
      'review',
    ]);
    expect(replies.at(-1).draft).toEqual({
      has_description: true,
      need_types: ['water', 'shelter'],
      people_count: 5,
      people_count_status: 'stated',
    });
    expect(replies[0].next.message).toContain('عدّلت العدد لـ 5');
  });

  it('asks again (once) when two different counts are given', async () => {
    const { replies } = await converse(service, [
      'احنا 4 افراد وعددنا 6 ومحتاجين أكل',
      '6',
    ]);
    expect(replies[0].next).toMatchObject({
      step: 'people_count',
      message: expect.stringContaining('أكتر من عدد'),
    });
    expect(replies[1].draft).toMatchObject({
      people_count: 6,
      people_count_status: 'stated',
    });
  });

  it('reports mock provenance', async () => {
    const { last } = await converse(service, ['محتاجين مياه']);
    expect(last.provenance).toEqual({
      provider: 'malaz_conversation_mock',
      provider_version: '1',
      mode: 'mock',
    });
  });
});

describe('conversation orchestrator: untrusted provider answers', () => {
  const run = async (provider, logger = { warn: vi.fn() }) => {
    const service = createConversationService({
      provider,
      timeoutMs: 100,
      logger,
    });
    const reply = await service.turn({
      ...start,
      message: 'محتاجين مياه للعيال',
    });
    return { reply, logger };
  };

  it('uses a valid provider answer and its question for the same field', async () => {
    const provider = {
      mode: 'remote',
      understand: () =>
        validOutput({
          next_question: {
            field: 'people_count',
            text: 'تمام، كام واحد معاك؟',
          },
        }),
    };
    const { reply } = await run(provider);
    expect(reply.provenance).toEqual({
      provider: 'gemini',
      provider_version: 'test-1',
      mode: 'remote',
    });
    expect(reply.next.step).toBe('people_count');
    expect(reply.next.message).toContain('كام واحد معاك');
  });

  it('ignores a provider question for a field the rules did not choose', async () => {
    const provider = {
      mode: 'remote',
      understand: () =>
        validOutput({
          next_question: { field: 'description', text: 'احكيلي تاني' },
        }),
    };
    const { reply } = await run(provider);
    expect(reply.next.step).toBe('people_count');
    expect(reply.next.message).not.toContain('احكيلي تاني');
  });

  it.each([
    ['an unexpected field', () => ({ ...validOutput(), center_id: 'x' })],
    [
      'an unsupported need',
      () => validOutput({ need_types: { add: ['cash'], remove: [] } }),
    ],
    ['a string boolean', () => validOutput({ adds_detail: 'true' })],
    [
      'a count without status agreement',
      () =>
        validOutput({ people_count: { value: 4, status: 'not_mentioned' } }),
    ],
    [
      'a count out of range',
      () => validOutput({ people_count: { value: 900, status: 'stated' } }),
    ],
    [
      'a missing field',
      () => {
        const o = validOutput();
        delete o.intent;
        return o;
      },
    ],
    ['not an object', () => 'محتاجين مياه'],
    [
      'an invalid provider label',
      () => validOutput({ provider: 'Gemini Pro!' }),
    ],
    [
      'an over-long question',
      () =>
        validOutput({
          next_question: { field: 'needs', text: 'x'.repeat(301) },
        }),
    ],
  ])('falls back on %s, logging only a code', async (_label, understand) => {
    const { reply, logger } = await run({ mode: 'remote', understand });
    expect(reply.provenance).toEqual({
      provider: 'malaz_conversation_mock',
      provider_version: '1',
      mode: 'fallback',
    });
    expect(reply.draft.need_types).toEqual(['water']);
    expect(logger.warn).toHaveBeenCalledWith(
      { code: 'AI_INVALID_OUTPUT' },
      expect.any(String),
    );
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('مياه');
  });

  it('falls back when the provider times out', async () => {
    const { reply, logger } = await run({
      mode: 'remote',
      understand: () => new Promise(() => {}),
    });
    expect(reply.provenance.mode).toBe('fallback');
    expect(logger.warn).toHaveBeenCalledWith(
      { code: 'AI_TIMEOUT' },
      expect.any(String),
    );
  });

  it('falls back when the provider is unavailable', async () => {
    const error = Object.assign(new Error('down'), { code: 'AI_UNREACHABLE' });
    const { reply, logger } = await run({
      mode: 'remote',
      understand: () => Promise.reject(error),
    });
    expect(reply.provenance.mode).toBe('fallback');
    expect(reply.next.step).toBe('people_count');
    expect(logger.warn).toHaveBeenCalledWith(
      { code: 'AI_UNREACHABLE' },
      expect.any(String),
    );
  });

  it('never returns identity, center, tracking, status or priority data', async () => {
    const { reply } = await run({
      mode: 'remote',
      understand: () => validOutput(),
    });
    expect(Object.keys(reply).sort()).toEqual([
      'adds_detail',
      'asked',
      'draft',
      'next',
      'provenance',
      'understanding',
    ]);
    expect(JSON.stringify(reply)).not.toMatch(
      /"(?:center_id|tracking_code|status|priority_score|organization_id|id)"/,
    );
  });
});

describe('questions, out-of-scope messages and urgency', () => {
  const service = createConversationService();

  it('answers MALAZ questions with approved text and resumes the step', async () => {
    const { replies } = await converse(service, [
      'ازاي اتابع طلبي؟',
      'محتاجين أكل',
      'هل بتاخدوا اسمي؟',
    ]);
    expect(replies[0].understanding).toMatchObject({
      intent: 'question',
      faq_topic: 'tracking',
    });
    expect(replies[0].next.step).toBe('description');
    expect(replies[0].next.message).toContain('كود متابعة');
    expect(replies[0].asked).toEqual([]);
    expect(replies[2].understanding.faq_topic).toBe('privacy');
    // Back at the count question, not a "didn't understand" retry.
    expect(replies[2].next.step).toBe('people_count');
    expect(replies[2].next.message).toContain('كام شخص محتاج المساعدة');
    expect(replies[2].draft.need_types).toEqual(['food']);
  });

  it('redirects unrelated requests without moving the conversation', async () => {
    const { last } = await converse(service, ['مين هيكسب الماتش النهارده؟']);
    expect(last.understanding.intent).toBe('out_of_scope');
    expect(last.next.message).toContain('أساعدك تقدّم طلب مساعدة');
    expect(last.draft.has_description).toBe(false);
  });

  it('shows the approved emergency advisory for urgent messages', async () => {
    const { last } = await converse(service, ['ابني بينزف ومحتاجين اسعاف']);
    expect(last.understanding.is_urgent).toBe(true);
    expect(
      last.next.message.startsWith(
        'لو في خطر على الحياة دلوقتي، اتصل بالإسعاف على 123',
      ),
    ).toBe(true);
    const question = await converse(service, ['عايز اعرف رقم الاسعاف']);
    expect(question.last.understanding.faq_topic).toBe('emergency');
    expect(question.last.next.message.match(/123/g)).toHaveLength(1);
  });

  it('never shows a provider question carrying numbers or links', async () => {
    const provider = {
      mode: 'remote',
      understand: () =>
        validOutput({
          next_question: {
            field: 'people_count',
            text: 'اتصل على 0100 وقولنا العدد',
          },
        }),
    };
    const reply = await createConversationService({ provider }).turn({
      ...start,
      message: 'محتاجين مياه',
    });
    expect(reply.provenance.mode).toBe('remote');
    expect(reply.next.message).not.toContain('0100');
  });

  it('rejects a provider topic without a question (and the reverse)', async () => {
    for (const bad of [
      { faq_topic: 'privacy' },
      { intent: 'question', faq_topic: null },
    ]) {
      const provider = { mode: 'remote', understand: () => validOutput(bad) };
      const reply = await createConversationService({
        provider,
        logger: { warn() {} },
      }).turn({ ...start, message: 'محتاجين مياه' });
      expect(reply.provenance.mode).toBe('fallback');
    }
  });
});

describe('database-backed center recommendations (remote & fallback)', () => {
  const sampleLocations = [
    {
      id: 'loc-demo',
      name: '[تجريبي] مركز شباب الدقي',
      type: 'aid_center',
      location: {
        governorate: 'الجيزة',
        city: 'الدقي',
        latitude: 30.04,
        longitude: 31.21,
      },
      verificationStatus: 'awaiting_verification',
      supportedNeedTypes: ['water', 'food', 'medical', 'shelter'],
      operationalStatus: 'active',
      isDemonstration: true,
    },
    {
      id: 'loc-unverified-water',
      name: 'نقطة مياه غير محققة بالمعادي',
      type: 'water_point',
      location: {
        governorate: 'القاهرة',
        city: 'المعادي',
        latitude: 29.96,
        longitude: 31.25,
      },
      verificationStatus: 'awaiting_verification',
      supportedNeedTypes: ['water'],
      operationalStatus: 'active',
      isDemonstration: false,
    },
    {
      id: 'loc-closed',
      name: 'مستشفى مغلق في الدقي',
      type: 'hospital',
      location: {
        governorate: 'الجيزة',
        city: 'الدقي',
        latitude: 30.041,
        longitude: 31.211,
      },
      verificationStatus: 'verified',
      supportedNeedTypes: ['medical'],
      operationalStatus: 'temporarily_closed',
      isDemonstration: false,
    },
    {
      id: 'loc-giza-hosp',
      name: 'مستشفى أم المصريين',
      type: 'hospital',
      location: {
        governorate: 'الجيزة',
        city: 'الجيزة',
        latitude: 30.01,
        longitude: 31.21,
      },
      verificationStatus: 'verified',
      supportedNeedTypes: ['medical'],
      operationalStatus: 'active',
      isDemonstration: false,
    },
    {
      id: 'loc-dokki-clinic',
      name: 'عيادة الدقي التخصصية',
      type: 'clinic',
      location: {
        governorate: 'الجيزة',
        city: 'الدقي',
        latitude: 30.038,
        longitude: 31.212,
      },
      verificationStatus: 'verified',
      supportedNeedTypes: ['medical'],
      operationalStatus: 'active',
      isDemonstration: false,
    },
    {
      id: 'loc-cairo-water',
      name: 'نقطة مياه المعادي',
      type: 'water_point',
      location: {
        governorate: 'القاهرة',
        city: 'المعادي',
        latitude: 29.961,
        longitude: 31.251,
      },
      verificationStatus: 'verified',
      supportedNeedTypes: ['water'],
      operationalStatus: 'active',
      isDemonstration: false,
      organizationId: null,
    },
    {
      id: 'loc-water-name-hosp',
      name: 'مستشفى مياه الشرب التخصصي',
      type: 'hospital',
      location: {
        governorate: 'القاهرة',
        city: 'المعادي',
        latitude: 29.962,
        longitude: 31.252,
      },
      verificationStatus: 'verified',
      supportedNeedTypes: ['medical'],
      operationalStatus: 'active',
      isDemonstration: false,
    },
  ];
  const assignmentLocationsService = {
    list: vi.fn(async () => ({ data: sampleLocations })),
  };

  it('recommends matching active non-demonstration centers for Gemini output', async () => {
    const provider = {
      mode: 'remote',
      understand: () =>
        validOutput({
          need_types: { add: ['medical'], remove: [] },
          people_count: { value: 4, status: 'stated' },
          location_hint: 'الدقي',
        }),
    };
    const reply = await createConversationService({
      provider,
      assignmentLocationsService,
    }).turn({ ...start, message: 'احنا 4 ومحتاجين علاج في الدقي' });

    expect(reply.provenance.mode).toBe('remote');
    expect(reply.understanding.location_hint).toBe('الدقي');
    expect(reply.recommended_centers.map((c) => c.id)).toEqual([
      'loc-dokki-clinic',
    ]);
    expect(reply.next.message).toContain('عيادة الدقي التخصصية');
  });

  it('uses the same database-backed lookup when deterministic fallback runs', async () => {
    const provider = {
      mode: 'remote',
      understand: () => Promise.reject(new Error('upstream down')),
    };
    const reply = await createConversationService({
      provider,
      logger: { warn() {} },
      assignmentLocationsService,
    }).turn({ ...start, message: 'احنا 3 ومحتاجين مياه في المعادي' });

    expect(reply.provenance.mode).toBe('fallback');
    expect(reply.understanding.location_hint).toBe('المعادي');
    expect(reply.recommended_centers.map((c) => c.id)).toEqual([
      'loc-cairo-water',
    ]);
    expect(reply.next.message).toContain('نقطة مياه المعادي');
  });

  it('falls back to eligible centers by need type if location hint has no direct match', async () => {
    const reply = await createConversationService({
      assignmentLocationsService,
    }).turn({ ...start, message: 'احنا 2 ومحتاجين مستشفى في أسوان' });

    expect(reply.recommended_centers.map((c) => c.id)).not.toContain(
      'loc-demo',
    );
    expect(reply.recommended_centers.map((c) => c.id)).not.toContain(
      'loc-closed',
    );
    expect(reply.recommended_centers.map((c) => c.id)).not.toContain(
      'loc-cairo-water',
    );
    expect(reply.recommended_centers.map((c) => c.id)).toContain(
      'loc-giza-hosp',
    );
  });

  it('never recommends hospitals, clinics, water points, or unverified centers for unrelated needs', async () => {
    const waterReply = await createConversationService({
      assignmentLocationsService,
    }).turn({ ...start, message: 'احنا 3 ومحتاجين مياه شرب في المعادي' });
    expect(waterReply.recommended_centers.map((c) => c.id)).toEqual([
      'loc-cairo-water',
    ]);
    expect(waterReply.recommended_centers.map((c) => c.type)).toEqual([
      'water_point',
    ]);

    const foodReply = await createConversationService({
      assignmentLocationsService,
    }).turn({ ...start, message: 'احنا 3 ومحتاجين أكل في الدقي' });
    expect(foodReply.recommended_centers).toEqual([]);
    expect(foodReply.next.message).toContain('لا يوجد مركز مساعدة مُتحقق منه');
    expect(foodReply.next.message).not.toContain('مستشفى');
    expect(foodReply.next.message).not.toContain('نقطة مياه');

    const shelterReply = await createConversationService({
      assignmentLocationsService,
    }).turn({ ...start, message: 'احنا 3 ومحتاجين مأوى في المعادي' });
    expect(shelterReply.recommended_centers).toEqual([]);
  });
});

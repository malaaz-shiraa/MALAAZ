import { describe, expect, it } from 'vitest';

import { providerOutputSchema } from '../src/modules/conversation/conversation.contract.js';
import { understandMessage } from '../src/modules/conversation/providers/mock-conversation.provider.js';

// Synthetic messages only.
const fresh = {
  has_description: false,
  need_types: [],
  people_count: null,
  people_count_status: 'not_mentioned',
};
const understand = (message, { pending = null, draft = fresh } = {}) => {
  const output = understandMessage({
    message,
    context: { pending_field: pending, draft, asked: [] },
  });
  // Every mock answer satisfies the strict provider contract.
  expect(providerOutputSchema.safeParse(output).success).toBe(true);
  return output;
};

describe('mock conversation provider: needs', () => {
  it.each([
    ['أنا عندي طفلين ومحتاج أكل ومياه ومش عارف أروح فين', ['food', 'water']],
    ['محتاجين أكل ومياه وبطاطين', ['food', 'water', 'shelter']],
    ['ابني تعبان ومحتاج دوا والمية مقطوعة', ['medical', 'water']],
    [
      'نحن أسرة مكونة من خمسة أفراد ونحتاج إلى مياه صالحة للشرب وطعام',
      ['water', 'food'],
    ],
    ['نرجو توفير مأوى عاجل للأسرة بعد تهدم المنزل', ['shelter']],
    ['ehna m7tageen mayya', ['water']],
  ])('keeps every supported need in %s', (message, needs) => {
    const output = understand(message);
    expect(output.need_types.add.sort()).toEqual([...needs].sort());
    expect(output.adds_detail).toBe(true);
  });

  it('removes a need the citizen says they no longer need, nothing more', () => {
    const draft = {
      has_description: true,
      need_types: ['food'],
      people_count: 3,
      people_count_status: 'stated',
    };
    const output = understand('مش محتاجين أكل، محتاجين بطاطين بس', {
      pending: 'review',
      draft,
    });
    expect(output.need_types).toEqual({ add: ['shelter'], remove: ['food'] });
    expect(output.intent).toBe('correction');
    // Kept in the description, so staff see the retraction.
    expect(output.adds_detail).toBe(true);
    expect(
      understand('مش محتاجين اكل ولا مياه', {
        pending: 'review',
        draft,
      }).need_types.remove.sort(),
    ).toEqual(['food', 'water']);
  });
});

describe('mock conversation provider: people count', () => {
  it.each([
    ['احنا ٦ افراد والمية مقطوعة', 6],
    ['احنا ۴ نفر ومحتاجين بطاطين', 4],
    ['نحن أسرة مكونة من خمسة أفراد', 5],
    ['عددنا 12 ومحتاجين أكل', 12],
    ['انا ومراتي و3 عيال محتاجين علاج', 5],
    ['انا وطفلين محتاجين مياه', 3],
    ['عندنا 2 اطفال و2 كبار ومحتاجين اكل', 4],
    ['انا لوحدي ومحتاج دوا', 1],
    ['احنا 4 افراد، لا قصدي عددنا 6', 6],
  ])('reads a stated count in %s', (message, value) => {
    expect(understand(message).people_count).toEqual({
      value,
      status: 'stated',
    });
  });

  it('only PROPOSES a count that is implied, never states it', () => {
    expect(understand('أنا عندي طفلين ومحتاج أكل ومياه').people_count).toEqual({
      value: 3,
      status: 'proposed',
    });
  });

  it('flags two different counts as conflicting', () => {
    expect(understand('احنا 4 افراد وعددنا 6').people_count).toEqual({
      value: null,
      status: 'conflicting',
    });
  });

  it.each([
    'ابني عنده 5 سنين وتعبان ومحتاج دكتور',
    'محتاجين مياه من 3 ايام',
    'الأطفال محتاجين لبن',
    'محتاج أكل ومش عارف أروح فين',
  ])('does not invent a count from %s', (message) => {
    expect(understand(message).people_count.status).toBe('not_mentioned');
  });

  it('answers the count question: numbers, words, yes and "not sure"', () => {
    const asked = {
      pending: 'people_count',
      draft: { ...fresh, has_description: true },
    };
    expect(understand('خمسة', asked).people_count).toEqual({
      value: 5,
      status: 'stated',
    });
    expect(understand('٧', asked).people_count).toEqual({
      value: 7,
      status: 'stated',
    });
    expect(understand('۸ افراد', asked).people_count).toEqual({
      value: 8,
      status: 'stated',
    });
    expect(understand('مش متأكد', asked).people_count).toEqual({
      value: null,
      status: 'declined',
    });
    const proposal = {
      pending: 'people_count',
      draft: {
        has_description: true,
        need_types: ['food'],
        people_count: 3,
        people_count_status: 'proposed',
      },
    };
    expect(understand('أيوه', proposal).people_count).toEqual({
      value: 3,
      status: 'stated',
    });
    expect(understand('لا احنا 4', proposal).people_count).toEqual({
      value: 4,
      status: 'stated',
    });
    // "don't know where to go" is not an answer to a count question.
    expect(understand('مش عارف أروح فين').people_count.status).toBe(
      'not_mentioned',
    );
  });
});

describe('mock conversation provider: intents', () => {
  it.each([
    ['السلام عليكم', 'greeting', false],
    ['شكرا ليكم', 'not_request', false],
    ['محتاجين أكل', 'describe_need', true],
  ])('%s → %s', (message, intent, detail) => {
    const output = understand(message);
    expect(output.intent).toBe(intent);
    expect(output.adds_detail).toBe(detail);
  });

  it('does not treat a pure count or yes as part of the description', () => {
    const asked = {
      pending: 'people_count',
      draft: { ...fresh, has_description: true },
    };
    expect(understand('5', asked).adds_detail).toBe(false);
    expect(understand('أيوه', asked).adds_detail).toBe(false);
  });

  it('is deterministic and reports its provenance', () => {
    const a = understand('محتاجين مياه');
    expect(understand('محتاجين مياه')).toEqual(a);
    expect(a).toMatchObject({
      provider: 'malaz_conversation_mock',
      provider_version: '1',
      fallback_used: false,
    });
  });
});

import { describe, expect, it } from 'vitest';

import { createConfiguredAiService } from '../src/modules/ai/index.js';
import {
  applyReviewedSummary,
  formatSummaryLine,
  parseReviewedSummary,
  primaryNeed,
} from '../src/modules/ai/reviewed-summary.js';

// Same cases as ai/tests/test_assess_api.py (the Python service applies the
// same rule), so both assessment providers agree.
const corrected =
  '[ملخص راجعه المواطن] الاحتياجات: مياه، مأوى | عدد الأشخاص: 5\n' +
  'احنا 3 ومحتاجين أكل ومياه\nمش محتاجين أكل\nلا احنا 5 مش 3';

describe('reviewed summary (assistant requests)', () => {
  it('formats and parses the confirmed needs and count', () => {
    const line = formatSummaryLine({
      needTypes: ['water', 'shelter'],
      peopleCount: 5,
    });
    expect(line).toBe(
      '[ملخص راجعه المواطن] الاحتياجات: مياه، مأوى | عدد الأشخاص: 5',
    );
    expect(parseReviewedSummary(`${line}\nنص`)).toEqual({
      needTypes: ['water', 'shelter'],
      peopleCount: 5,
    });
    expect(
      parseReviewedSummary(
        '[ملخص راجعه المواطن] الاحتياجات: غير محدد | عدد الأشخاص: غير محدد\nنص',
      ),
    ).toEqual({
      needTypes: [],
      peopleCount: null,
    });
  });

  it.each([
    '[ملخص راجعه المواطن] الاحتياجات: فلوس | عدد الأشخاص: 5',
    '[ملخص راجعه المواطن] الاحتياجات: أكل | عدد الأشخاص: 900',
    '[ملخص راجعه المواطن] الاحتياجات: أكل، أكل | عدد الأشخاص: 2',
    'محتاجين أكل\n[ملخص راجعه المواطن] الاحتياجات: مياه | عدد الأشخاص: 2',
    'محتاجين أكل',
  ])('ignores anything that is not a valid first-line summary (%#)', (text) => {
    expect(parseReviewedSummary(text)).toBeNull();
  });

  it('picks the most critical confirmed need as the stored primary need', () => {
    expect(primaryNeed(['food', 'water'])).toBe('water');
    expect(primaryNeed(['shelter', 'medical'])).toBe('medical');
    expect(primaryNeed([])).toBeNull();
  });

  it('supersedes retracted and corrected statements in every provider answer', async () => {
    const ai = createConfiguredAiService({ config: { AI_PROVIDER: 'mock' } });
    const result = await ai.assessRequest(corrected);
    expect(result.classification).toMatchObject({
      needType: 'water',
      peopleCount: 5,
      isRequest: true,
      providerMode: 'mock',
    });
    expect(result.priority).toMatchObject({
      priorityScore: 50,
      priorityReason: 'احتياج مياه + 5 أفراد',
    });
    const unknown = await ai.assessRequest(
      '[ملخص راجعه المواطن] الاحتياجات: أكل | عدد الأشخاص: غير محدد\nاحنا 7 ومحتاجين أكل',
    );
    expect(unknown.classification).toMatchObject({
      needType: 'food',
      peopleCount: null,
    });
  });

  it('keeps flags from the citizen words and leaves other texts alone', () => {
    const base = {
      classification: {
        needType: 'food',
        peopleCount: 9,
        isVulnerable: true,
        isUrgent: true,
        isRequest: true,
        provider: 'x',
      },
      priority: { priorityScore: 1, priorityReason: 'x', provider: 'x' },
    };
    expect(applyReviewedSummary('بدون ملخص', base)).toBe(base);
    const applied = applyReviewedSummary(
      '[ملخص راجعه المواطن] الاحتياجات: مأوى | عدد الأشخاص: 2\nنص',
      base,
    );
    expect(applied.priority).toMatchObject({
      priorityScore: 35 + 15 + 15,
      priorityReason: 'احتياج إيواء + فئة أولى بالرعاية + حالة عاجلة',
      provider: 'x',
    });
  });
});

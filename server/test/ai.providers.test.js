import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { createDefaultAiService } from '../src/modules/ai/index.js';
import { normalizeArabic } from '../src/modules/ai/providers/arabic-text.js';
import {
  classifyNeed,
  createMockClassificationProvider,
  detectIndicators,
  inferPeopleCount,
} from '../src/modules/ai/providers/mock-classification.provider.js';
import { createMockPriorityProvider } from '../src/modules/ai/providers/mock-priority.provider.js';

describe('Arabic normalization', () => {
  it('maps Arabic-Indic digits and letter variants', () => {
    expect(normalizeArabic('أحنا ٩ إفراد ومَيّة')).toBe('احنا 9 افراد وميه');
    expect(normalizeArabic('مستشفى')).toBe('مستشفي');
  });
});

describe('need classification (Egyptian dialect, MSA, Franco-Arabic)', () => {
  it.each([
    ['محتاجين ميه انا ومراتي وبنتي', 'water'],
    ['e7na m7tageen mayya 3ashan el 3eyal', 'water'],
    ['احنا ٩ افراد والاكل مش مكفي', 'food'],
    ['كرتونة اكل لو سمحت', 'food'],
    ['عايز مضاد حيوي لالتهاب في الزور', 'medical'],
    ['محتاجين شاش وقطن ومطهر', 'medical'],
    ['محتاجين بطاطين الجو برد بالليل', 'shelter'],
    ['بيتنا اتهد ومش لاقيين مكان نبات فيه', 'shelter'],
    ['محتاجين اكل ومية وبطاطين', 'food'], // tie: first-mentioned need
    ['شكرا على المساعدة اللي وصلت امبارح', 'other'],
    ['', 'other'],
    ['نحتاج طعامًا، وعددنا ٤', 'food'], // tanween + alif ("طعامًا")
    ['نحتاج مكانًا آمنًا للمبيت', 'shelter'],
  ])('%s → %s', (text, expected) => {
    expect(classifyNeed(text)).toBe(expected);
  });
});

describe('people_count estimation', () => {
  it.each([
    ['احنا ٩ افراد والاكل مش مكفي', 9],
    ['احنا نازحين في مركز الشباب وعددنا ٢٠ ومحتاجين اكل', 20],
    ['احنا اسرة مكونة من اربع افراد ومحتاجين مياه للشرب', 4],
    ['عندنا ٢ اطفال و٢ كبار ومحتاجين مية ضروري', 4],
    ['محتاجين ميه انا ومراتي وبنتي', 3],
    ['mayya ya gama3a e7na 5', 5],
    ['مكان للمبيت ل٧ افراد', 7],
    ['انا لوحدي وكبير في السن', 1],
    ['بنتي عندها حرارة ٤٠', 1], // a temperature is not a head count
    ['نحن ١٢ أسرة في العمارة', null], // families, not people
    ['محتاجين صابون ومنظفات', null], // unknown stays unknown
    ['جعانة انا وولادي', null],
  ])('%s → %s', (text, expected) => {
    expect(inferPeopleCount(text)).toBe(expected);
  });
});

describe('local priority suggestion (agreed formula)', () => {
  const priority = createMockPriorityProvider();

  it('applies the shared formula to the extracted factors', () => {
    expect(priority.assess({ needType: 'food', peopleCount: 9 })).toEqual({
      priorityScore: 44,
      priorityReason: 'احتياج غذاء + 9 أفراد',
    });
    expect(
      priority.assess({
        needType: 'medical',
        peopleCount: 1,
        isVulnerable: true,
        isUrgent: true,
      }),
    ).toEqual({
      priorityScore: 80,
      priorityReason: 'احتياج طبي + فئة أولى بالرعاية + حالة عاجلة',
    });
  });

  it('scores a non-request 5', () => {
    expect(
      priority.assess({ needType: 'other', isRequest: false }).priorityScore,
    ).toBe(5);
  });
});

describe('advisory indicators (local)', () => {
  it.each([
    [
      'ابني بينزف ومحتاج اسعاف احنا ٥ افراد',
      { isVulnerable: true, isUrgent: true, isRequest: true },
    ],
    [
      'محتاجين مية شرب ضروري',
      { isVulnerable: false, isUrgent: true, isRequest: true },
    ],
    [
      'احنا ٢ كبار في السن ومحتاجين اكل',
      { isVulnerable: true, isUrgent: false, isRequest: true },
    ],
    [
      'شكرا على المساعدة اللي وصلت امبارح',
      { isVulnerable: false, isUrgent: false, isRequest: false },
    ],
    [
      'عايز اتطوع معاكم',
      { isVulnerable: false, isUrgent: false, isRequest: false },
    ],
  ])('%s', (text, expected) => {
    expect(detectIndicators(text)).toEqual(expected);
  });
});

describe('AI service', () => {
  it('is deterministic and records provider version 4 with indicators', () => {
    const ai = createDefaultAiService();
    const text = 'ابني بينزف ومحتاج اسعاف احنا ٥ افراد';
    const first = ai.assessRequest(text);
    expect(ai.assessRequest(text)).toEqual(first);
    expect(first.classification).toMatchObject({
      needType: 'medical',
      peopleCount: 5,
      isVulnerable: true,
      isUrgent: true,
      isRequest: true,
      provider: 'malaz_deterministic_mock',
      providerVersion: '4',
      providerMode: 'mock',
    });
    // The AI team document's own example.
    expect(first.priority).toMatchObject({
      priorityScore: 85,
      priorityReason: 'احتياج طبي + فئة أولى بالرعاية + حالة عاجلة + 5 أفراد',
      providerVersion: '4',
    });
  });
});

// Regression floor on the plan's 200 seed requests (labelled need_type and
// people_count). These rules were written while looking at this data, so
// the numbers are in-sample: they guard against regressions, they are not a
// claim about unseen text.
describe('seed dataset regression floor', () => {
  const file = path.resolve(
    import.meta.dirname,
    '../../data/source/requests.json',
  );
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rows = Array.isArray(raw)
    ? raw
    : Object.values(raw).find(Array.isArray);
  const provider = createMockClassificationProvider();

  it('classifies need type and people count above the agreed floor', () => {
    let need = 0;
    let people = 0;
    let known = 0;
    let invented = 0;
    for (const row of rows) {
      const result = provider.classify(row.text);
      if (result.needType === row.need_type) need += 1;
      if (row.people_count == null) {
        if (result.peopleCount != null) invented += 1;
      } else {
        known += 1;
        if (result.peopleCount === row.people_count) people += 1;
      }
    }
    expect(need / rows.length).toBeGreaterThanOrEqual(0.88);
    expect(people / known).toBeGreaterThanOrEqual(0.72);
    expect(invented / (rows.length - known)).toBeLessThanOrEqual(0.05);
  });
});

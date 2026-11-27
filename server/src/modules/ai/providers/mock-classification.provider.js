const patterns = [
  ['medical', /(?:دواء|علاج|طبيب|مستشفى|إصاب|مريض|نزيف|إسعاف)/u],
  ['water', /(?:مياه|ماء|عطش|شرب)/u],
  ['shelter', /(?:مأوى|سكن|منزل|بيت|إيواء|نازح)/u],
  ['food', /(?:طعام|غذاء|أكل|وجبة|خبز|جوع)/u],
];

function inferPeopleCount(text) {
  const match = text.match(
    /(?:عددنا|نحن|لـ|لعدد)?\s*([1-9]\d?)\s*(?:أشخاص|افراد|أفراد|شخص)/u,
  );
  return match ? Number(match[1]) : null;
}

export function createMockClassificationProvider() {
  return {
    metadata: {
      provider: 'malaz_deterministic_mock',
      providerVersion: '1',
      providerMode: 'mock',
    },
    classify(text) {
      const needType =
        patterns.find(([, expression]) => expression.test(text))?.[0] ??
        'other';
      return { needType, peopleCount: inferPeopleCount(text) };
    },
  };
}

import { normalizeArabic } from './arabic-text.js';

// Deterministic priority suggestion (AI 2): priority_score + priority_reason.
// The score is a suggestion for staff, never a decision (see the plan:
// "الأولوية اقتراح"). Version 2 keeps the version-1 base scores and adds
// transparent, capped adjustments; the reason lists every factor used in the
// same "احتياج غذاء + 9 أفراد" style as the seed data.

const baseScores = {
  medical: 70,
  shelter: 55,
  water: 50,
  food: 40,
  other: 30,
};

const needLabels = {
  medical: 'احتياج طبي',
  shelter: 'احتياج إيواء',
  water: 'احتياج مياه',
  food: 'احتياج غذاء',
  other: 'احتياج آخر يحتاج مراجعة',
};

// Each factor applies at most once. Patterns run on normalized text.
const FACTORS = [
  {
    label: 'حالة عاجلة',
    points: 10,
    pattern:
      /(?:نزيف|بينزف|بسرعه|عاجل|ضروري|حالا|فورا|مش قادر يتنفس|مش قادره تتنفس|اغمي|غايب عن الوعي|مش بيتنفس)/,
  },
  {
    label: 'فئة أكثر عرضة للخطر',
    points: 10,
    pattern:
      /(?:حامل|رضيع|بيبي|طفل صغير|اطفال صغير|كبير في السن|كبيره في السن|كبار السن|مسن|معاق|كرسي متحرك|ايتام)/,
  },
  {
    label: 'منتظر منذ أكثر من يوم',
    points: 5,
    pattern:
      /(?:من يومين|بقالنا يومين|بقالهم يومين|من امبارح|من ايام|بقالنا ايام|من اسبوع)/,
  },
];

export function createMockPriorityProvider() {
  return {
    metadata: {
      provider: 'malaz_deterministic_mock',
      providerVersion: '3',
      providerMode: 'mock',
    },
    // `text` is optional so version-1 callers keep working.
    assess({ needType, peopleCount, text = '' }) {
      const normalized = normalizeArabic(text);
      const parts = [needLabels[needType] ?? needLabels.other];
      let score = baseScores[needType] ?? baseScores.other;
      if (peopleCount) {
        const bonus = Math.min(15, Math.max(0, peopleCount - 1));
        score += bonus;
        if (peopleCount > 1) parts.push(`${peopleCount} أفراد`);
      }
      for (const factor of FACTORS)
        if (factor.pattern.test(normalized)) {
          score += factor.points;
          parts.push(factor.label);
        }
      return {
        priorityScore: Math.min(100, score),
        priorityReason: parts.join(' + '),
      };
    },
  };
}

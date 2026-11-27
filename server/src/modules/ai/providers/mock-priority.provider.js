const baseScores = {
  medical: 70,
  shelter: 55,
  water: 50,
  food: 40,
  other: 30,
};

const reasons = {
  medical: 'احتياج طبي قد يتطلب استجابة سريعة.',
  shelter: 'الحاجة إلى مأوى تؤثر على السلامة والاستقرار.',
  water: 'الحصول على مياه آمنة من الاحتياجات الأساسية العاجلة.',
  food: 'الحاجة إلى الغذاء تؤثر على القدرة على الاستمرار بأمان.',
  other: 'يحتاج الطلب إلى مراجعة فريق المنظمة لتحديد الاستجابة المناسبة.',
};

export function createMockPriorityProvider() {
  return {
    metadata: {
      provider: 'malaz_deterministic_mock',
      providerVersion: '1',
      providerMode: 'mock',
    },
    assess({ needType, peopleCount }) {
      const countAdjustment = peopleCount
        ? Math.min(15, Math.max(0, peopleCount - 1))
        : 0;
      return {
        priorityScore: baseScores[needType] + countAdjustment,
        priorityReason: reasons[needType],
      };
    },
  };
}

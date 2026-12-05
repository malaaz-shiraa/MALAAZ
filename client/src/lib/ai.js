// Reading AI suggestions for display. Indicators come from the canonical
// priority reason (shared formula, server/src/modules/ai/priority-formula.js),
// so they work the same for the local fallback, the AI team's service and
// the imported seed data. All of it is advisory: staff decide.

export const REASON_TOKENS = {
  vulnerable: 'فئة أولى بالرعاية',
  urgent: 'حالة عاجلة',
  notRequest: 'مش طلب مساعدة',
};

export function reasonIndicators(reason) {
  const parts = String(reason ?? '').split(' + ');
  return {
    isUrgent: parts.includes(REASON_TOKENS.urgent),
    isVulnerable: parts.includes(REASON_TOKENS.vulnerable),
    isRequest: !parts.includes(REASON_TOKENS.notRequest),
  };
}

// Where a stored assessment came from. Never presents a fallback as a model.
export function assessmentSourceOf(entry) {
  if (!entry) return null;
  if (entry.providerMode === 'legacy_unknown')
    return { tone: 'neutral', label: 'منقول من البيانات الأصلية' };
  if (entry.providerMode === 'mock')
    return { tone: 'warning', label: 'نموذج محاكاة محلي' };
  if (entry.providerMode === 'production') {
    if (String(entry.provider).toLowerCase().includes('gemini'))
      return { tone: 'info', label: 'Gemini AI' };
    if (String(entry.provider).endsWith(':keyword_fallback'))
      return {
        tone: 'warning',
        label: 'تصنيف احتياطي بالكلمات (خدمة الذكاء الاصطناعي)',
      };
    return { tone: 'info', label: 'نموذج ذكاء اصطناعي' };
  }
  return { tone: 'neutral', label: 'مصدر غير معروف' };
}

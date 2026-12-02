import { describe, expect, it } from 'vitest';

import { assessmentSourceOf, reasonIndicators } from './ai.js';

describe('AI display helpers', () => {
  it('reads advisory indicators from the canonical reason', () => {
    expect(
      reasonIndicators('احتياج طبي + فئة أولى بالرعاية + حالة عاجلة + 5 أفراد'),
    ).toEqual({
      isUrgent: true,
      isVulnerable: true,
      isRequest: true,
    });
    expect(reasonIndicators('مش طلب مساعدة').isRequest).toBe(false);
    expect(reasonIndicators(undefined)).toEqual({
      isUrgent: false,
      isVulnerable: false,
      isRequest: true,
    });
  });

  it('labels each source honestly', () => {
    expect(
      assessmentSourceOf({
        providerMode: 'production',
        provider: 'malaz_ai_service:gemini',
      }).label,
    ).toBe('نموذج ذكاء اصطناعي');
    expect(
      assessmentSourceOf({
        providerMode: 'production',
        provider: 'malaz_ai_service:keyword_fallback',
      }).label,
    ).toMatch(/احتياطي/);
    expect(
      assessmentSourceOf({
        providerMode: 'mock',
        provider: 'malaz_deterministic_mock',
      }).label,
    ).toMatch(/محاكاة/);
    expect(
      assessmentSourceOf({ providerMode: 'legacy_unknown' }).label,
    ).toMatch(/منقول/);
    expect(assessmentSourceOf(null)).toBeNull();
  });
});

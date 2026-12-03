import { describe, expect, it } from 'vitest';

import {
  formatTrackingInput,
  trackingCodeProblem,
  trackingErrorMessage,
} from './tracking-code.js';

describe('tracking code input', () => {
  it.each([
    ['mz7k29', 'MZ-7K29'],
    ['MZ-7K29', 'MZ-7K29'],
    ['  mz 7k 29 ', 'MZ-7K29'],
    ['7k29', 'MZ-7K29'],
    ['MZ–٧K٢٩', 'MZ-7K29'],
    ['mz7k9d4q2hx8pm', 'MZ-7K9D-4Q2H-X8PM'],
    ['MZ-7K9D-4Q2H-X8PM-EXTRA', 'MZ-7K9D-4Q2H-X8PM'],
    ['mz-1234', 'MZ-1234'],
    ['mz-oi2l', 'MZ-0121'],
    ['', ''],
  ])('formats %j as %j', (raw, formatted) => {
    expect(formatTrackingInput(raw)).toBe(formatted);
  });

  it('accepts short, legacy and long codes, explains anything else in Arabic', () => {
    for (const ok of ['MZ-7K29', 'mz-1234', 'MZ-7K9D-4Q2H-X8PM'])
      expect(trackingCodeProblem(ok)).toBeNull();
    expect(trackingCodeProblem('')).toMatch(/اكتب كود المتابعة/);
    expect(trackingCodeProblem('MZ-7K2')).toMatch(/ناقص أو زيادة/);
    expect(trackingCodeProblem('MZ-7K2U')).toMatch(/حروف مش مستخدمة/);
  });

  it('maps server errors to Arabic', () => {
    expect(trackingErrorMessage({ status: 404 })).toMatch(/مش لاقيين/);
    expect(
      trackingErrorMessage({
        status: 429,
        code: 'TRACKING_TEMPORARILY_LIMITED',
      }),
    ).toMatch(/محاولات كتير/);
    expect(
      trackingErrorMessage({ status: 400, code: 'INVALID_TRACKING_CODE' }),
    ).toMatch(/صيغة الكود/);
  });
});

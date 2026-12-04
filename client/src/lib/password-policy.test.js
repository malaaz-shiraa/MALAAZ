import { describe, expect, it } from 'vitest';

import { isPasswordRejection, passwordProblem } from './password-policy.js';

describe('staff password feedback', () => {
  it('mirrors the server length, variety and username rules', () => {
    expect(passwordProblem('river lantern 42', 'ops.admin')).toBe('');
    expect(passwordProblem('short')).toMatch(/12/);
    expect(passwordProblem('aaaaaaaaaaaaaaa')).toMatch(/5/);
    expect(passwordProblem('ops.admin-2026-secure', 'ops.admin')).toMatch(
      /اسم المستخدم/,
    );
  });

  it('recognizes a server-side password rejection', () => {
    expect(isPasswordRejection({ code: 'WEAK_PASSWORD' })).toBe(true);
    expect(
      isPasswordRejection(
        {
          code: 'VALIDATION_ERROR',
          details: { issues: [{ path: ['newPassword'] }] },
        },
        'newPassword',
      ),
    ).toBe(true);
    expect(
      isPasswordRejection({
        code: 'VALIDATION_ERROR',
        details: { issues: [{ path: ['username'] }] },
      }),
    ).toBe(false);
  });
});

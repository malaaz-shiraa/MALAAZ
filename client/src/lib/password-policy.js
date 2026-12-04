// Immediate feedback for new staff passwords. The server's policy
// (server/src/security/password-policy.js) is authoritative and also rejects
// common passwords.
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_RULES_HINT =
  '12 حرفًا على الأقل، وليست كلمة شائعة، ولا تحتوي على اسم المستخدم. العبارة الطويلة أسهل للتذكر وأقوى.';

export function passwordProblem(password, username = '') {
  const value = String(password ?? '');
  if ([...value].length < PASSWORD_MIN_LENGTH)
    return `كلمة المرور يجب أن تكون ${PASSWORD_MIN_LENGTH} حرفًا على الأقل.`;
  if (new Set(value.toLowerCase()).size < 5)
    return 'كلمة المرور يجب أن تحتوي على 5 أحرف مختلفة على الأقل.';
  const name = String(username ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s._-]+/g, '');
  const compact = value.toLowerCase().replace(/[\s._-]+/g, '');
  if (name.length >= 3 && compact.includes(name))
    return 'كلمة المرور يجب ألا تحتوي على اسم المستخدم.';
  return '';
}

// True when the server refused the password itself (policy or validation).
export function isPasswordRejection(error, field = 'password') {
  return (
    error?.code === 'WEAK_PASSWORD' ||
    (error?.code === 'VALIDATION_ERROR' &&
      (error.details?.issues ?? []).some((issue) =>
        (issue.path ?? []).includes(field),
      ))
  );
}

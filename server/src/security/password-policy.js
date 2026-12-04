// Staff password policy for every NEW password (account creation, password
// change, administrator bootstrap and reset). Existing passwords keep working
// at login; they are checked again only when they are next changed.
//
// Length is what matters most (NIST SP 800-63B): at least 12 characters, no
// composition rules, plus a deny-list of common and trivially guessable
// choices. The upper bound keeps Argon2 hashing cost bounded.
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 256;

// Common passwords and patterns long enough to pass the length rule.
const COMMON = new Set([
  '123456789012',
  '1234567890123',
  '12345678901234',
  '123456123456',
  '111111111111',
  '000000000000',
  '123123123123',
  '987654321098',
  'qwertyuiopas',
  'qwerty123456',
  '1q2w3e4r5t6y',
  'q1w2e3r4t5y6',
  'qwertyqwerty',
  'asdfghjkl123',
  'zxcvbnm12345',
  'password1234',
  'password123!',
  'password@123',
  'passw0rd1234',
  'passwordpassword',
  'iloveyou1234',
  'welcome12345',
  'welcome@1234',
  'administrator',
  'administrator1',
  'admin1234567',
  'admin@123456',
  'adminadmin123',
  'letmein12345',
  'changeme1234',
  'abc123456789',
  'abcdefghijkl',
  'abcd12345678',
  'football1234',
  'baseball1234',
  'sunshine1234',
  'princess1234',
  'dragon123456',
  'monkey123456',
  'master123456',
  'superman1234',
  'trustno11234',
  'malaz1234567',
  'malaz@123456',
  'malaaz123456',
  'egypt1234567',
  'cairo1234567',
  'mohamed12345',
  'ahmed1234567',
]);

// Arabic-Indic and Persian digits count as the same digits.
const normalize = (value) =>
  value
    .normalize('NFKC')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .toLowerCase();

// Returns the list of problems (empty when the password is acceptable).
export function passwordPolicyIssues(password, { username } = {}) {
  if (typeof password !== 'string') return ['Password is required'];
  const issues = [];
  const length = [...password].length;
  if (length < PASSWORD_MIN_LENGTH)
    issues.push(
      `Password must be at least ${PASSWORD_MIN_LENGTH} characters long`,
    );
  if (length > PASSWORD_MAX_LENGTH)
    issues.push(
      `Password must be at most ${PASSWORD_MAX_LENGTH} characters long`,
    );
  const lowered = normalize(password);
  const compact = lowered.replace(/[\s._-]+/g, '');
  if (COMMON.has(lowered) || COMMON.has(compact))
    issues.push('Password is too common');
  if (new Set(lowered).size < 5)
    issues.push('Password must contain at least 5 different characters');
  const name = username ? normalize(String(username).trim()) : '';
  if (name.length >= 3 && compact.includes(name.replace(/[\s._-]+/g, '')))
    issues.push('Password must not contain the username');
  return issues;
}

// zod superRefine helper: reports every issue on the given path.
export function refinePassword(value, context, { path, username } = {}) {
  for (const message of passwordPolicyIssues(value, { username }))
    context.addIssue({ code: 'custom', path, message });
}

export function assertPasswordPolicy(password, options) {
  const issues = passwordPolicyIssues(password, options);
  if (issues.length) throw new Error(issues.join('; '));
}

import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { ApiError } from '../../lib/api-error.js';
import { digestSecret } from '../../middleware/authorization.js';
import { passwordPolicyIssues } from '../../security/password-policy.js';
const SESSION_MS = 8 * 60 * 60 * 1000;
const passwordOptions = {
  type: argon2.argon2id,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
};
const dummyHash = argon2.hash(randomBytes(32), passwordOptions);
export const hashStaffPassword = (password) =>
  argon2.hash(password, passwordOptions);
export function createAuthService(prisma) {
  return {
    async login({ username, password }) {
      const user = await prisma.staffUser.findUnique({
        where: { usernameNormalized: username.trim().toLowerCase() },
      });
      const passwordMatches = await argon2
        .verify(user?.passwordHash ?? (await dummyHash), password)
        .catch(() => false);
      const valid = Boolean(user?.isActive && passwordMatches);
      if (!valid)
        throw new ApiError(
          401,
          'INVALID_CREDENTIALS',
          'Invalid username or password',
        );
      const token = randomBytes(32).toString('base64url');
      const csrf = randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + SESSION_MS);
      await prisma.$transaction([
        prisma.staffSession.create({
          data: {
            staffUserId: user.id,
            tokenDigest: digestSecret(token),
            csrfDigest: digestSecret(csrf),
            expiresAt,
          },
        }),
        prisma.staffUser.update({
          where: { id: user.id },
          data: { lastLoginAt: new Date() },
        }),
      ]);
      return { token, csrf, expiresAt };
    },
    async logout(sessionId) {
      await prisma.staffSession.updateMany({
        where: { id: sessionId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    },
    async changePassword({ staffUserId, currentPassword, newPassword }) {
      const user = await prisma.staffUser.findUnique({
        where: { id: staffUserId },
        select: { passwordHash: true, usernameNormalized: true },
      });
      if (
        !user ||
        !(await argon2
          .verify(user.passwordHash, currentPassword)
          .catch(() => false))
      )
        throw new ApiError(
          401,
          'INVALID_CREDENTIALS',
          'Invalid username or password',
        );
      const issues = passwordPolicyIssues(newPassword, {
        username: user.usernameNormalized,
      });
      if (issues.length)
        throw new ApiError(400, 'WEAK_PASSWORD', issues.join('; '));
      const passwordHash = await hashStaffPassword(newPassword);
      await prisma.$transaction([
        prisma.staffUser.update({
          where: { id: staffUserId },
          data: { passwordHash, passwordChangedAt: new Date() },
        }),
        prisma.staffSession.updateMany({
          where: { staffUserId, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);
    },
  };
}

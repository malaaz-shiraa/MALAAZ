import argon2 from 'argon2';
import { describe, expect, it, vi } from 'vitest';
import {
  createAuthService,
  hashStaffPassword,
} from '../src/modules/auth/auth.service.js';
import {
  changePasswordSchema,
  loginSchema,
} from '../src/modules/auth/auth.schemas.js';
import { createStaffSchema } from '../src/modules/admin/admin.schemas.js';

function fakePrisma(user) {
  return {
    staffUser: {
      findUnique: vi.fn().mockResolvedValue(user),
      update: vi.fn().mockResolvedValue({}),
    },
    staffSession: {
      create: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    $transaction: vi.fn().mockResolvedValue([]),
  };
}

describe('staff authentication service', () => {
  it('accepts simple non-empty passwords without trimming and requires confirmation', () => {
    expect(
      loginSchema.parse({ username: 'admin', password: 'a' }).password,
    ).toBe('a');
    expect(
      loginSchema.parse({ username: 'admin', password: '  ' }).password,
    ).toBe('  ');
    expect(
      changePasswordSchema.parse({
        currentPassword: 'a',
        newPassword: ' b ',
        newPasswordConfirmation: ' b ',
      }).newPassword,
    ).toBe(' b ');
    expect(() =>
      changePasswordSchema.parse({
        currentPassword: 'a',
        newPassword: 'b',
        newPasswordConfirmation: 'c',
      }),
    ).toThrow();
    expect(
      createStaffSchema.parse({
        username: 'user',
        displayName: 'User',
        password: '1',
        passwordConfirmation: '1',
        memberships: [],
      }).password,
    ).toBe('1');
  });

  it('uses Argon2id and persists only session digests', async () => {
    const passwordHash = await hashStaffPassword('correct horse battery');
    expect(passwordHash).toContain('$argon2id$');
    const prisma = fakePrisma({ id: 'staff-1', isActive: true, passwordHash });
    const result = await createAuthService(prisma).login({
      username: ' ADMIN ',
      password: 'correct horse battery',
    });
    expect(prisma.staffUser.findUnique).toHaveBeenCalledWith({
      where: { usernameNormalized: 'admin' },
    });
    expect(
      prisma.staffSession.create.mock.calls[0][0].data.tokenDigest,
    ).toHaveLength(32);
    expect(prisma.staffSession.create.mock.calls[0][0].data).not.toHaveProperty(
      'token',
    );
    expect(result.token).toBeTruthy();
  });

  it.each([
    [null, 'unknown user'],
    [
      { id: 'staff-1', isActive: false, passwordHash: 'unused' },
      'disabled user',
    ],
  ])('returns a generic error for %s', async (user) => {
    await expect(
      createAuthService(fakePrisma(user)).login({
        username: 'staff',
        password: 'wrong',
      }),
    ).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
  });

  it('changes the hash and revokes all active sessions atomically', async () => {
    const prisma = fakePrisma({
      passwordHash: await argon2.hash('current password'),
    });
    await createAuthService(prisma).changePassword({
      staffUserId: 'staff-1',
      currentPassword: 'current password',
      newPassword: 'new secure password',
    });
    expect(
      prisma.staffUser.update.mock.calls[0][0].data.passwordHash,
    ).toContain('$argon2id$');
    expect(prisma.staffSession.updateMany).toHaveBeenCalledWith({
      where: { staffUserId: 'staff-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });
});

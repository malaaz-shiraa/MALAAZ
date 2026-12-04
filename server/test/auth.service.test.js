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
  it('keeps existing passwords valid at login but applies the policy to new ones', () => {
    // Login accepts any existing password unchanged (not trimmed).
    expect(
      loginSchema.parse({ username: 'admin', password: 'a' }).password,
    ).toBe('a');
    expect(
      loginSchema.parse({ username: 'admin', password: '  ' }).password,
    ).toBe('  ');
    // New passwords: not trimmed, at least 12 characters, confirmed,
    // different from the current one, not common.
    expect(
      changePasswordSchema.parse({
        currentPassword: 'a',
        newPassword: ' river lantern 42 ',
        newPasswordConfirmation: ' river lantern 42 ',
      }).newPassword,
    ).toBe(' river lantern 42 ');
    for (const [newPassword, confirmation] of [
      ['short-pass', 'short-pass'],
      ['river lantern 42', 'river lantern 43'],
      ['password1234', 'password1234'],
      ['aaaaaaaaaaaaaaaa', 'aaaaaaaaaaaaaaaa'],
    ])
      expect(() =>
        changePasswordSchema.parse({
          currentPassword: 'a',
          newPassword,
          newPasswordConfirmation: confirmation,
        }),
      ).toThrow();
    expect(() =>
      changePasswordSchema.parse({
        currentPassword: 'river lantern 42',
        newPassword: 'river lantern 42',
        newPasswordConfirmation: 'river lantern 42',
      }),
    ).toThrow();
    expect(
      createStaffSchema.parse({
        username: 'user',
        displayName: 'User',
        password: 'river lantern 42',
        passwordConfirmation: 'river lantern 42',
        memberships: [],
      }).password,
    ).toBe('river lantern 42');
    for (const password of ['1', 'operator.one-2026', 'qwerty123456'])
      expect(() =>
        createStaffSchema.parse({
          username: 'operator.one',
          displayName: 'User',
          password,
          passwordConfirmation: password,
          memberships: [],
        }),
      ).toThrow();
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

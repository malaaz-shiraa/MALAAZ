import { stdin, stdout } from 'node:process';

import { prisma, disconnectDatabase } from '../src/database/prisma.js';
import { hashStaffPassword } from '../src/modules/auth/auth.service.js';
import { assertPasswordPolicy } from '../src/security/password-policy.js';

const username = process.argv[2]?.trim().toLowerCase();

function readHidden(label) {
  return new Promise((resolve, reject) => {
    let value = '';
    stdout.write(label);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stdout.write('\n');
    };
    const onData = (chunk) => {
      for (const key of chunk) {
        if (key === '\u0003') {
          cleanup();
          reject(new Error('Cancelled'));
          return;
        }
        if (key === '\r' || key === '\n') {
          cleanup();
          resolve(value);
          return;
        }
        if (key === '\u007f') value = value.slice(0, -1);
        else value += key;
      }
    };
    stdin.on('data', onData);
  });
}

function validatePassword(password) {
  assertPasswordPolicy(password, { username });
}

if (!username || !stdin.isTTY || !stdout.isTTY) {
  console.error(
    'Usage (interactive terminal only): npm run staff:reset-password --workspace server -- <existing-username>',
  );
  process.exitCode = 1;
} else {
  try {
    const staff = await prisma.staffUser.findUnique({
      where: { usernameNormalized: username },
      select: { id: true, isActive: true, isPlatformAdmin: true },
    });
    if (!staff?.isPlatformAdmin)
      throw new Error('Active platform administrator not found');
    if (!staff.isActive)
      throw new Error(
        'Platform administrator is inactive; no changes were made',
      );

    const password = await readHidden('New password: ');
    const confirmation = await readHidden('Confirm password: ');
    validatePassword(password);
    if (password !== confirmation) throw new Error('Passwords do not match');
    const passwordHash = await hashStaffPassword(password);

    await prisma.$transaction(async (transaction) => {
      await transaction.staffUser.update({
        where: { id: staff.id },
        data: { passwordHash, passwordChangedAt: new Date() },
      });
      const revoked = await transaction.staffSession.updateMany({
        where: { staffUserId: staff.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await transaction.administrativeAuditLog.create({
        data: {
          actorStaffId: staff.id,
          action: 'staff_password_reset',
          targetType: 'staff_user',
          targetId: staff.id,
          metadata: {
            source: 'local_recovery_cli',
            revokedSessions: revoked.count,
          },
        },
      });
    });
    console.log(
      'Platform administrator password reset; active sessions were revoked.',
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}

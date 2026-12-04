import { stdin, stdout } from 'node:process';
import { prisma, disconnectDatabase } from '../src/database/prisma.js';
import { hashStaffPassword } from '../src/modules/auth/auth.service.js';
import { assertPasswordPolicy } from '../src/security/password-policy.js';

const username = process.argv[2]?.trim().toLowerCase();
const displayName = process.argv[3]?.trim();
function readHiddenPassword(label) {
  return new Promise((resolve, reject) => {
    let value = '';
    stdout.write(label);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const finish = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stdout.write('\n');
      resolve(value);
    };
    const onData = (chunk) => {
      for (const key of chunk) {
        if (key === '\u0003') {
          stdin.setRawMode(false);
          reject(new Error('Cancelled'));
          return;
        }
        if (key === '\r' || key === '\n') return finish();
        if (key === '\u007f') value = value.slice(0, -1);
        else value += key;
      }
    };
    stdin.on('data', onData);
  });
}
if (!username || !displayName || !stdin.isTTY) {
  console.error(
    'Usage (interactive terminal only): npm run staff:bootstrap --workspace server -- <username> "<display name>"',
  );
  process.exitCode = 1;
} else {
  const password = await readHiddenPassword('Password: ');
  const confirmation = await readHiddenPassword('Confirm password: ');
  try {
    assertPasswordPolicy(password, { username });
    if (password !== confirmation) throw new Error('Passwords do not match');
    const exists = await prisma.staffUser.count({
      where: { isPlatformAdmin: true },
    });
    if (exists) throw new Error('A platform administrator already exists');
    await prisma.staffUser.create({
      data: {
        usernameNormalized: username,
        displayName,
        passwordHash: await hashStaffPassword(password),
        isPlatformAdmin: true,
      },
    });
    console.log('Platform administrator created. No password was logged.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}

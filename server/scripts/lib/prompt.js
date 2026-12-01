import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';

// Terminal prompts for operator scripts. Passwords are read in raw mode and
// never echoed, logged or passed on a command line.

export async function ask(label, fallback = '') {
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    const answer = (
      await rl.question(fallback ? `${label} [${fallback}]: ` : `${label}: `)
    ).trim();
    return answer || fallback;
  } finally {
    rl.close();
  }
}

export function readHidden(label) {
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
          stdin.off('data', onData);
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

export async function readNewPassword(label, minLength = 12) {
  for (;;) {
    const password = await readHidden(
      `${label} (hidden, at least ${minLength} characters): `,
    );
    if (password.length < minLength) {
      stdout.write(`Too short: use at least ${minLength} characters.\n`);
      continue;
    }
    const confirmation = await readHidden('Repeat the password: ');
    if (password === confirmation) return password;
    stdout.write('The passwords do not match; try again.\n');
  }
}

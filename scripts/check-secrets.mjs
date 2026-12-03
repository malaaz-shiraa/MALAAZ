// Secret protection check (npm run check:secrets). Prints file names and
// rule names only; never a secret value.
//  1. private files are ignored by Git and not tracked;
//  2. files that could be committed contain no key-like values;
//  3. the real values (Gemini key in ai/.env, the preview's internal
//     service token) appear in no committable file, build bundle or
//     preview log.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const git = (...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
const problems = [];

const mustBeIgnored = [
  'ai/.env',
  'ai/.env.local',
  'ai/model-selection.local.json',
  'ai/.venv/x',
  'ai/__pycache__/x.pyc',
  'server/.env',
  'client/.env',
  '.env',
];
for (const file of mustBeIgnored) {
  try {
    git('check-ignore', '-q', file);
  } catch {
    problems.push(`not ignored by Git: ${file}`);
  }
}
const tracked = git('ls-files');
for (const file of tracked) {
  const base = path.basename(file);
  if (/^\.env(\..+)?$/.test(base) && !base.endsWith('.example'))
    problems.push(`private env file is tracked: ${file}`);
  if (/\.local\.json$|token$/.test(base))
    problems.push(`private file is tracked: ${file}`);
}

const committable = [
  ...new Set([
    ...tracked,
    ...git('ls-files', '--others', '--exclude-standard'),
  ]),
].filter(
  (file) =>
    existsSync(path.join(root, file)) &&
    statSync(path.join(root, file)).isFile(),
);
const RULES = [
  ['Google API key', /AIza[0-9A-Za-z_-]{35}/],
  ['OpenAI-style key', /\bsk-[A-Za-z0-9]{32,}/],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  // Real values are long tokens; placeholders such as "your_key_here" or
  // "<…>" are not.
  ['filled GEMINI_API_KEY', /GEMINI_API_KEY=[A-Za-z0-9_-]{20,}/],
  ['filled service token', /MALAZ_AI_SERVICE_TOKEN=[A-Za-z0-9_-]{20,}/],
];
const read = (file) => {
  try {
    return readFileSync(path.join(root, file), 'utf8');
  } catch {
    return '';
  }
};
for (const file of committable) {
  if (/\.(png|jpg|jpeg|webp|ico|pdf|woff2?|ttf)$/i.test(file)) continue;
  if (file === 'scripts/check-secrets.mjs') continue; // the rules themselves
  const text = read(file);
  for (const [name, pattern] of RULES)
    if (pattern.test(text)) problems.push(`${name} in ${file}`);
}

// Real values: compared in memory, never printed.
const secrets = [];
const envFile = path.join(root, 'ai/.env');
if (existsSync(envFile)) {
  const match = readFileSync(envFile, 'utf8').match(/^GEMINI_API_KEY=(.+)$/m);
  const value = match?.[1].trim().replace(/^["']|["']$/g, '');
  if (value) secrets.push(['Gemini API key', value]);
}
const tokenFile = path.join(
  homedir(),
  '.config/malaz-preview/ai-service-token',
);
if (existsSync(tokenFile))
  secrets.push([
    'internal service token',
    readFileSync(tokenFile, 'utf8').trim(),
  ]);
const walk = (dir) =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? walk(path.join(dir, entry.name))
          : [path.join(dir, entry.name)],
      )
    : [];
const places = [
  ...committable.map((file) => path.join(root, file)),
  ...walk(path.join(root, 'client/dist')),
  ...walk(path.join(root, 'client/dist-preview')),
  ...walk(path.join(homedir(), '.local/state/malaz-preview')).filter((f) =>
    f.endsWith('.log'),
  ),
];
for (const [name, value] of secrets.filter(([, v]) => v.length >= 16)) {
  for (const file of places) {
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    if (text.includes(value))
      problems.push(`${name} found in ${path.relative(root, file)}`);
  }
}

if (problems.length) {
  for (const problem of problems) console.error(`FAIL  ${problem}`);
  process.exit(1);
}
console.log(
  `ok    secrets: ${mustBeIgnored.length} private paths ignored, ${committable.length} committable files clean, ` +
    `${secrets.length} real value(s) absent from files, bundles and preview logs`,
);

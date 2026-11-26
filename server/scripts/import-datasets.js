import 'dotenv/config';

import {
  applyInitialImport,
  validateSourceDatasets,
} from '../src/modules/imports/imports.service.js';
import { formatImportReport } from '../src/modules/imports/imports.report.js';

function getOption(argumentsList, name) {
  const index = argumentsList.indexOf(name);
  return index === -1 ? null : (argumentsList[index + 1] ?? null);
}

function parsePositiveInteger(value, name) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 32767) {
    throw new Error(`${name} must be a positive small integer`);
  }
  return parsed;
}

async function main() {
  const [mode, ...options] = process.argv.slice(2);
  if (!['validate', 'apply-initial'].includes(mode)) {
    throw new Error('Usage: import-datasets.js <validate|apply-initial>');
  }

  const sourceDirectory = getOption(options, '--source-dir') ?? undefined;
  const validationResult = await validateSourceDatasets({ sourceDirectory });
  console.log(formatImportReport(validationResult.report));

  if (!validationResult.report.valid) {
    process.exitCode = 1;
    return;
  }
  if (mode === 'validate') return;

  const trackingCodeVersion = parsePositiveInteger(
    getOption(options, '--tracking-code-version'),
    '--tracking-code-version',
  );
  const trackingHmacKeyVersion = parsePositiveInteger(
    getOption(options, '--hmac-key-version'),
    '--hmac-key-version',
  );

  const [{ prisma, disconnectDatabase }, { createImportsRepository }] =
    await Promise.all([
      import('../src/database/prisma.js'),
      import('../src/modules/imports/imports.repository.js'),
    ]);

  try {
    const result = await applyInitialImport({
      validationResult,
      repository: createImportsRepository(prisma),
      confirmed: options.includes('--confirm-initial-import'),
      trackingHmacKey: process.env.MALAZ_IMPORT_TRACKING_HMAC_KEY,
      trackingCodeVersion,
      trackingHmacKeyVersion,
    });

    console.log(
      result.action === 'noop'
        ? 'Initial dataset import is already complete; no database writes performed.'
        : 'Initial dataset import completed and verified.',
    );
  } finally {
    await disconnectDatabase();
  }
}

try {
  await main();
} catch (error) {
  // Import errors intentionally omit source values, tracking codes, request
  // text, credentials, and low-level database messages.
  console.error(`Dataset import failed: ${error.message}`);
  process.exitCode = 1;
}

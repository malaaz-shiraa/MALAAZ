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

// Donations and request expenses (data schema v1). Default is a dry run
// (read-only transaction); --apply --confirm-finance-import writes.
async function finance(options) {
  const {
    FinanceImportError,
    formatFinanceReport,
    runFinanceImport,
    validateFinanceSources,
  } = await import('../src/modules/imports/finance-import.js');
  const sourceDirectory = getOption(options, '--source-dir') ?? undefined;
  const validationResult = await validateFinanceSources({ sourceDirectory });
  // Validation only; the write count is reported by the import below.
  console.log(
    formatImportReport({ ...validationResult.report, mode: 'finance' }),
  );
  if (!validationResult.report.valid) {
    process.exitCode = 1;
    return;
  }
  const [{ prisma, disconnectDatabase }, { createImportsRepository }] =
    await Promise.all([
      import('../src/database/prisma.js'),
      import('../src/modules/imports/imports.repository.js'),
    ]);
  try {
    const report = await runFinanceImport({
      validationResult,
      repository: createImportsRepository(prisma),
      apply: options.includes('--apply'),
      confirmed: options.includes('--confirm-finance-import'),
    });
    console.log(formatFinanceReport(report));
  } catch (error) {
    if (error instanceof FinanceImportError && error.report)
      console.log(formatFinanceReport(error.report));
    throw error;
  } finally {
    await disconnectDatabase();
  }
}

async function main() {
  const [mode, ...options] = process.argv.slice(2);
  if (!['validate', 'apply-initial', 'finance'].includes(mode)) {
    throw new Error(
      'Usage: import-datasets.js <validate|apply-initial|finance [--apply --confirm-finance-import]>',
    );
  }
  if (mode === 'finance') return finance(options);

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

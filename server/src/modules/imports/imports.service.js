import { createHash, createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  approvedDatasetHashes,
  centerStatusFromSource,
  datasetSchemas,
  expectedDatasetCounts,
} from './imports.schemas.js';
import { addImportIssue, createValidationReport } from './imports.report.js';
import {
  defaultPhonePublic,
  isDemonstrationCenter,
} from '../centers/center-classification.js';
import { toDecimalString } from '../../lib/money.js';
import { normalizeTrackingCode } from '../../security/tracking-code.js';

const DATASET_NAMES = ['centers', 'requests', 'guide'];
const DEFAULT_SOURCE_DIRECTORY = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../data/source',
);

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function safeSourceId(dataset, record) {
  if (
    record &&
    typeof record === 'object' &&
    typeof record.id === 'string' &&
    /^(?:ctr_|req_|gd_|don_)[a-z0-9_]+$/i.test(record.id)
  ) {
    return record.id;
  }

  return null;
}

function addZodIssues(report, dataset, index, record, issues) {
  for (const issue of issues) {
    addImportIssue(report, {
      dataset,
      index,
      sourceId: safeSourceId(dataset, record),
      field: issue.path.join('.') || null,
      code: 'schema_validation',
      message: issue.message,
    });
  }
}

function validateUniqueField(report, dataset, records, field) {
  const firstIndexes = new Map();

  records.forEach((record, index) => {
    const value = record[field];
    if (typeof value !== 'string') return;

    if (firstIndexes.has(value)) {
      addImportIssue(report, {
        dataset,
        index,
        sourceId: safeSourceId(dataset, record),
        field,
        code: 'duplicate_value',
        message: `duplicates record at index ${firstIndexes.get(value)}`,
      });
      return;
    }

    firstIndexes.set(value, index);
  });
}

export function validateDatasetObjects(
  rawDatasets,
  { enforceCounts = true, names = DATASET_NAMES } = {},
) {
  const report = createValidationReport();
  const parsedDatasets = {};

  for (const name of names) {
    const rawRecords = rawDatasets[name];

    if (!Array.isArray(rawRecords)) {
      addImportIssue(report, {
        dataset: name,
        code: 'invalid_top_level',
        message: 'must be a JSON array',
      });
      parsedDatasets[name] = [];
      continue;
    }

    if (enforceCounts && rawRecords.length !== expectedDatasetCounts[name]) {
      addImportIssue(report, {
        dataset: name,
        code: 'record_count_mismatch',
        message: `expected ${expectedDatasetCounts[name]} records, found ${rawRecords.length}`,
      });
    }

    const parsedRecords = [];
    rawRecords.forEach((record, index) => {
      const result = datasetSchemas[name].safeParse(record);
      if (result.success) parsedRecords.push(result.data);
      else addZodIssues(report, name, index, record, result.error.issues);
    });
    parsedDatasets[name] = parsedRecords;

    validateUniqueField(report, name, rawRecords, 'id');
    if (name === 'requests') {
      validateUniqueField(report, name, rawRecords, 'tracking_code');
    }
    if (name === 'guide')
      validateUniqueField(report, name, rawRecords, 'title');
  }

  const centersById = new Map(
    (parsedDatasets.centers ?? []).map((center) => [center.id, center]),
  );
  // Donations may be earmarked for an aid center (data schema v1: the same
  // center ids as requests).
  (parsedDatasets.donations ?? []).forEach((donation, index) => {
    if (donation.earmark_center_id === null) return;
    const center = centersById.get(donation.earmark_center_id);
    if (!center || center.type !== 'aid_center') {
      addImportIssue(report, {
        dataset: 'donations',
        index,
        sourceId: donation.id,
        field: 'earmark_center_id',
        code: center ? 'ineligible_center' : 'broken_reference',
        message: center
          ? 'must reference an aid center'
          : 'does not reference a supplied center',
      });
    }
  });
  (parsedDatasets.requests ?? []).forEach((request, index) => {
    const center = centersById.get(request.center_id);
    if (!center) {
      addImportIssue(report, {
        dataset: 'requests',
        index,
        sourceId: request.id,
        field: 'center_id',
        code: 'broken_reference',
        message: 'does not reference a supplied center',
      });
      return;
    }
    if (center.type !== 'aid_center') {
      addImportIssue(report, {
        dataset: 'requests',
        index,
        sourceId: request.id,
        field: 'center_id',
        code: 'ineligible_center',
        message: 'must reference an aid center',
      });
    }
    if (center.governorate !== request.governorate) {
      addImportIssue(report, {
        dataset: 'requests',
        index,
        sourceId: request.id,
        field: 'governorate',
        code: 'governorate_mismatch',
        message: 'does not match the referenced center',
      });
    }
  });

  return { report, datasets: parsedDatasets };
}

async function readSourceFiles(sourceDirectory, names = DATASET_NAMES) {
  const files = {};
  const rawDatasets = {};
  const report = createValidationReport();

  for (const name of names) {
    const filePath = path.join(sourceDirectory, `${name}.json`);
    let buffer;
    try {
      buffer = await readFile(filePath);
    } catch {
      addImportIssue(report, {
        dataset: name,
        code: 'file_read_error',
        message: 'source file could not be read',
      });
      continue;
    }

    const identity = {
      path: filePath,
      byteSize: buffer.byteLength,
      sha256: sha256(buffer),
    };
    files[name] = identity;

    try {
      rawDatasets[name] = JSON.parse(buffer.toString('utf8'));
    } catch {
      addImportIssue(report, {
        dataset: name,
        code: 'invalid_json',
        message: 'source file is not valid JSON',
      });
    }
  }

  return { files, rawDatasets, report };
}

export async function verifySourceFileHashes(files) {
  for (const [name, identity] of Object.entries(files)) {
    const currentHash = sha256(await readFile(identity.path));
    if (currentHash !== identity.sha256) {
      throw new Error(`${name} source changed during import processing`);
    }
  }
}

export async function validateSourceDatasets({
  sourceDirectory = DEFAULT_SOURCE_DIRECTORY,
  enforceApprovedHashes = true,
  names = DATASET_NAMES,
} = {}) {
  const loaded = await readSourceFiles(sourceDirectory, names);
  const validated = validateDatasetObjects(loaded.rawDatasets, { names });
  const report = loaded.report;

  for (const issue of validated.report.errors) addImportIssue(report, issue);

  for (const name of names) {
    const identity = loaded.files[name];
    const records = loaded.rawDatasets[name];
    if (!identity) continue;

    report.datasets[name] = {
      recordCount: Array.isArray(records) ? records.length : 0,
      byteSize: identity.byteSize,
      sha256: identity.sha256,
    };

    if (
      enforceApprovedHashes &&
      identity.sha256 !== approvedDatasetHashes[name]
    ) {
      addImportIssue(report, {
        dataset: name,
        code: 'unapproved_source_hash',
        message: 'source hash differs from the audited baseline',
      });
    }
  }

  try {
    await verifySourceFileHashes(loaded.files);
  } catch (error) {
    addImportIssue(report, {
      dataset: 'source',
      code: 'source_changed',
      message: error.message,
    });
  }

  return {
    report,
    datasets: validated.datasets,
    files: loaded.files,
  };
}

export function decideInitialImport(state, identities) {
  const names = DATASET_NAMES;
  const runsByName = new Map();

  for (const run of state.importRuns) {
    const existing = runsByName.get(run.datasetName) ?? [];
    existing.push(run);
    runsByName.set(run.datasetName, existing);
  }

  for (const name of names) {
    const runs = runsByName.get(name) ?? [];
    if (runs.length > 1) {
      throw new Error(`Duplicate import-run records exist for ${name}`);
    }
    if (runs.length === 1 && runs[0].sha256 !== identities[name].sha256) {
      throw new Error(
        `Changed source hash requires reviewed import for ${name}`,
      );
    }
  }

  const exactRuns = names.map((name) => (runsByName.get(name) ?? [])[0]);
  const hasAnyRun = exactRuns.some(Boolean);
  const allCompleted = exactRuns.every((run) => run?.status === 'completed');

  if (allCompleted) {
    const runCountsMatch = exactRuns.every((run) => {
      const expected = expectedDatasetCounts[run.datasetName];
      const expectedInserted = run.datasetName === 'guide' ? 0 : expected;
      return (
        run.recordCount === expected && run.insertedCount === expectedInserted
      );
    });
    const expectedCountsMatch =
      state.counts.centers === expectedDatasetCounts.centers &&
      state.counts.requests === expectedDatasetCounts.requests &&
      state.counts.centerStatusHistory === expectedDatasetCounts.centers &&
      state.counts.requestStatusHistory === expectedDatasetCounts.requests &&
      state.counts.aiAssessments === expectedDatasetCounts.requests * 2;

    if (!runCountsMatch || !expectedCountsMatch) {
      throw new Error('Completed import hashes do not match database counts');
    }
    return 'noop';
  }

  if (hasAnyRun) {
    throw new Error(
      'Partial or incomplete initial import state requires review',
    );
  }
  if (state.applicationRecordCount !== 0) {
    throw new Error('Target application database is not empty');
  }

  return 'apply';
}

function requireApplyConfiguration({
  confirmed,
  trackingHmacKey,
  trackingCodeVersion,
  trackingHmacKeyVersion,
}) {
  if (!confirmed) {
    throw new Error('Initial import requires --confirm-initial-import');
  }
  if (Buffer.byteLength(trackingHmacKey ?? '', 'utf8') < 32) {
    throw new Error('Import HMAC key must contain at least 32 bytes');
  }
  for (const [name, value] of Object.entries({
    trackingCodeVersion,
    trackingHmacKeyVersion,
  })) {
    if (!Number.isInteger(value) || value < 1 || value > 32767) {
      throw new Error(`${name} must be a positive small integer`);
    }
  }
}

// The EGP expense of a delivered source request (null otherwise).
const expenseOf = (request) =>
  request.amount_spent === null ? null : toDecimalString(request.amount_spent);

export function buildInitialImportPlan(
  validationResult,
  { trackingHmacKey, trackingCodeVersion, trackingHmacKeyVersion },
) {
  const { datasets, files } = validationResult;
  const centers = datasets.centers.map((center) => ({
    sourceId: center.id,
    name: center.name,
    centerType: center.type,
    latitude: center.latitude,
    longitude: center.longitude,
    governorate: center.governorate,
    city: center.city,
    phoneRaw: center.phone,
    phonePublic: defaultPhonePublic({
      source: center.source,
      phoneRaw: center.phone,
    }),
    isDemonstration: isDemonstrationCenter({
      source: center.source,
      managedBy: center.managed_by,
      centerType: center.type,
    }),
    source: center.source,
    managedBy: center.managed_by,
    operationalStatus: centerStatusFromSource[center.operational_status],
    statusNote: center.status_note,
    statusUpdatedAt: new Date(center.status_updated_at),
  }));
  const centerHistory = datasets.centers.map((center) => ({
    centerSourceId: center.id,
    fromStatus: null,
    toStatus: centerStatusFromSource[center.operational_status],
    statusNote: center.status_note,
    changedByStaffId: null,
    actorType: 'import',
    createdAt: new Date(center.status_updated_at),
  }));
  const requests = datasets.requests.map((request) => ({
    sourceId: request.id,
    centerSourceId: request.center_id,
    trackingCodeDigest: createHmac('sha256', trackingHmacKey)
      .update(normalizeTrackingCode(request.tracking_code), 'utf8')
      .digest(),
    trackingCodeVersion,
    trackingHmacKeyVersion,
    requestText: request.text,
    sourceGovernorate: request.governorate,
    status: request.status,
    aiNeedType: request.need_type,
    aiPeopleCount: request.people_count,
    aiPriorityScore: request.priority_score,
    aiPriorityReason: request.priority_reason,
    amountSpent: expenseOf(request),
    createdAt: new Date(request.created_at),
    updatedAt: new Date(request.updated_at),
  }));
  const requestHistory = datasets.requests.map((request) => ({
    requestSourceId: request.id,
    fromStatus: null,
    toStatus: request.status,
    changedByStaffId: null,
    actorType: 'import',
    reason: null,
    amountSpent: expenseOf(request),
    createdAt: new Date(request.created_at),
  }));
  const aiAssessments = datasets.requests.flatMap((request) => [
    {
      requestSourceId: request.id,
      assessmentKind: 'classification',
      provider: 'legacy_import',
      providerVersion: null,
      providerMode: 'legacy_unknown',
      needType: request.need_type,
      peopleCount: request.people_count,
      priorityScore: null,
      priorityReason: null,
      inputFingerprint: null,
      createdAt: new Date(request.updated_at),
    },
    {
      requestSourceId: request.id,
      assessmentKind: 'priority',
      provider: 'legacy_import',
      providerVersion: null,
      providerMode: 'legacy_unknown',
      needType: null,
      peopleCount: null,
      priorityScore: request.priority_score,
      priorityReason: request.priority_reason,
      inputFingerprint: null,
      createdAt: new Date(request.updated_at),
    },
  ]);

  return {
    centers,
    centerHistory,
    requests,
    requestHistory,
    aiAssessments,
    importRuns: DATASET_NAMES.map((name) => ({
      datasetName: name,
      sha256: files[name].sha256,
      recordCount: datasets[name].length,
      insertedCount: name === 'guide' ? 0 : datasets[name].length,
    })),
  };
}

export async function applyInitialImport({
  validationResult,
  repository,
  confirmed,
  trackingHmacKey,
  trackingCodeVersion,
  trackingHmacKeyVersion,
  verifyIntegrity = verifySourceFileHashes,
}) {
  if (!validationResult.report.valid) {
    throw new Error('Initial import cannot run with validation errors');
  }
  requireApplyConfiguration({
    confirmed,
    trackingHmacKey,
    trackingCodeVersion,
    trackingHmacKeyVersion,
  });

  const identities = Object.fromEntries(
    Object.entries(validationResult.files).map(([name, file]) => [
      name,
      { sha256: file.sha256 },
    ]),
  );
  const state = await repository.inspectState(DATASET_NAMES);
  const action = decideInitialImport(state, identities);
  if (action === 'noop') return { action, counts: state.counts };

  await verifyIntegrity(validationResult.files);
  const plan = buildInitialImportPlan(validationResult, {
    trackingHmacKey,
    trackingCodeVersion,
    trackingHmacKeyVersion,
  });
  const counts = await repository.applyInitial(plan, {
    verifyBeforeCommit: () => verifyIntegrity(validationResult.files),
  });
  await verifyIntegrity(validationResult.files);

  return { action, counts };
}

export { DATASET_NAMES, DEFAULT_SOURCE_DIRECTORY, normalizeTrackingCode };

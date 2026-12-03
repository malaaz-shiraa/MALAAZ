import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

import { createImportsRepository } from '../src/modules/imports/imports.repository.js';
import {
  applyInitialImport,
  buildInitialImportPlan,
  decideInitialImport,
  normalizeTrackingCode,
  validateDatasetObjects,
  validateSourceDatasets,
} from '../src/modules/imports/imports.service.js';

const rootDirectory = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

function readDataset(name) {
  return JSON.parse(
    fs.readFileSync(
      path.join(rootDirectory, `data/source/${name}.json`),
      'utf8',
    ),
  );
}

const sourceDatasets = {
  centers: readDataset('centers'),
  requests: readDataset('requests'),
  guide: readDataset('guide'),
};

function minimalValidDatasets() {
  const request = structuredClone(sourceDatasets.requests[0]);
  const center = structuredClone(
    sourceDatasets.centers.find(({ id }) => id === request.center_id),
  );
  return {
    centers: [center],
    requests: [request],
    guide: [structuredClone(sourceDatasets.guide[0])],
  };
}

function emptyCounts() {
  return {
    centers: 0,
    requests: 0,
    staffUsers: 0,
    requestStatusHistory: 0,
    centerStatusHistory: 0,
    assignmentHistory: 0,
    priorityOverrides: 0,
    aiAssessments: 0,
  };
}

const identities = {
  centers: { sha256: 'a'.repeat(64) },
  requests: { sha256: 'b'.repeat(64) },
  guide: { sha256: 'c'.repeat(64) },
};

describe('dataset validation', () => {
  it('validates the complete audited datasets', async () => {
    const result = await validateSourceDatasets();

    expect(result.report.valid).toBe(true);
    expect(result.report.datasets.centers.recordCount).toBe(495);
    expect(result.report.datasets.requests.recordCount).toBe(200);
    expect(result.report.datasets.guide.recordCount).toBe(31);
  });

  it('rejects a missing field', () => {
    const datasets = minimalValidDatasets();
    delete datasets.centers[0].city;

    const result = validateDatasetObjects(datasets, { enforceCounts: false });

    expect(result.report.valid).toBe(false);
    expect(result.report.errors.some(({ field }) => field === 'city')).toBe(
      true,
    );
  });

  it('rejects an invalid field type', () => {
    const datasets = minimalValidDatasets();
    datasets.centers[0].latitude = '30.1';

    const result = validateDatasetObjects(datasets, { enforceCounts: false });

    expect(result.report.valid).toBe(false);
  });

  it('detects duplicate source identifiers', () => {
    const datasets = minimalValidDatasets();
    datasets.centers.push(structuredClone(datasets.centers[0]));

    const result = validateDatasetObjects(datasets, { enforceCounts: false });

    expect(
      result.report.errors.some(({ code }) => code === 'duplicate_value'),
    ).toBe(true);
  });

  it('detects broken request center references', () => {
    const datasets = minimalValidDatasets();
    datasets.requests[0].center_id = 'ctr_999';

    const result = validateDatasetObjects(datasets, { enforceCounts: false });

    expect(
      result.report.errors.some(({ code }) => code === 'broken_reference'),
    ).toBe(true);
  });

  it('rejects invalid timestamps', () => {
    const datasets = minimalValidDatasets();
    datasets.requests[0].updated_at = 'not-a-timestamp';

    const result = validateDatasetObjects(datasets, { enforceCounts: false });

    expect(result.report.valid).toBe(false);
  });

  it('rejects unsupported enum values', () => {
    const datasets = minimalValidDatasets();
    datasets.centers[0].type = 'warehouse';

    const result = validateDatasetObjects(datasets, { enforceCounts: false });

    expect(result.report.valid).toBe(false);
  });

  it('accepts a null people count', () => {
    const datasets = minimalValidDatasets();
    datasets.requests[0].people_count = null;

    const result = validateDatasetObjects(datasets, { enforceCounts: false });

    expect(result.report.valid).toBe(true);
  });
});

describe('data schema v1 compatibility', () => {
  it('accepts an out-of-service center with a note and maps it to MALAZ', () => {
    const datasets = minimalValidDatasets();
    datasets.centers[0].operational_status = 'out_of_service';
    datasets.centers[0].status_note = 'انقطاع الكهرباء';

    const validation = validateDatasetObjects(datasets, {
      enforceCounts: false,
    });
    expect(validation.report.valid).toBe(true);
    const plan = buildInitialImportPlan(
      { ...validation, files: identities },
      {
        trackingHmacKey: 'test-only-key-material-of-at-least-32-bytes',
        trackingCodeVersion: 1,
        trackingHmacKeyVersion: 1,
      },
    );
    expect(plan.centers[0]).toMatchObject({
      operationalStatus: 'temporarily_closed',
      statusNote: 'انقطاع الكهرباء',
    });
    expect(plan.centerHistory[0].toStatus).toBe('temporarily_closed');
  });

  it('rejects the shelter-only "full" state and unknown states', () => {
    for (const state of ['full', 'closed']) {
      const datasets = minimalValidDatasets();
      datasets.centers[0].operational_status = state;
      const result = validateDatasetObjects(datasets, { enforceCounts: false });
      expect(result.report.valid).toBe(false);
    }
  });

  it('requires amount_spent exactly for delivered requests', () => {
    const cases = [
      ['delivered', 1310, true],
      ['delivered', null, false],
      ['delivered', 0, false],
      ['delivered', -5, false],
      ['new', null, true],
      ['in_review', 200, false],
    ];
    for (const [status, amount, valid] of cases) {
      const datasets = minimalValidDatasets();
      datasets.requests[0].status = status;
      datasets.requests[0].amount_spent = amount;
      const result = validateDatasetObjects(datasets, { enforceCounts: false });
      expect(result.report.valid, `${status} ${amount}`).toBe(valid);
    }
  });

  it('requires the amount_spent field to be present', () => {
    const datasets = minimalValidDatasets();
    delete datasets.requests[0].amount_spent;
    const result = validateDatasetObjects(datasets, { enforceCounts: false });
    expect(result.report.valid).toBe(false);
  });

  it('accepts the maternal guide category and the needs_revision state', () => {
    const datasets = minimalValidDatasets();
    datasets.guide[0].category = 'maternal';
    datasets.guide[0].review_status = 'needs_revision';
    const result = validateDatasetObjects(datasets, { enforceCounts: false });
    expect(result.report.valid).toBe(true);
  });
});

describe('initial import state decisions', () => {
  it('rejects existing application records', () => {
    const counts = { ...emptyCounts(), centers: 1 };

    expect(() =>
      decideInitialImport(
        { counts, applicationRecordCount: 1, importRuns: [] },
        identities,
      ),
    ).toThrow('not empty');
  });

  it('rejects duplicate import hash records', () => {
    const importRuns = [
      { datasetName: 'centers', sha256: identities.centers.sha256 },
      { datasetName: 'centers', sha256: identities.centers.sha256 },
    ];

    expect(() =>
      decideInitialImport(
        { counts: emptyCounts(), applicationRecordCount: 0, importRuns },
        identities,
      ),
    ).toThrow('Duplicate import-run');
  });

  it('returns a no-op for a repeated identical completed import', () => {
    const counts = {
      ...emptyCounts(),
      centers: 495,
      requests: 200,
      centerStatusHistory: 495,
      requestStatusHistory: 200,
      aiAssessments: 400,
    };
    const importRuns = Object.entries(identities).map(
      ([datasetName, value]) => ({
        datasetName,
        sha256: value.sha256,
        status: 'completed',
        recordCount:
          datasetName === 'centers'
            ? 495
            : datasetName === 'requests'
              ? 200
              : 31,
        insertedCount:
          datasetName === 'centers'
            ? 495
            : datasetName === 'requests'
              ? 200
              : 0,
      }),
    );

    expect(
      decideInitialImport(
        { counts, applicationRecordCount: 1790, importRuns },
        identities,
      ),
    ).toBe('noop');
  });

  it('rejects a changed dataset hash', () => {
    const importRuns = [
      {
        datasetName: 'centers',
        sha256: 'd'.repeat(64),
        status: 'completed',
      },
    ];

    expect(() =>
      decideInitialImport(
        { counts: emptyCounts(), applicationRecordCount: 0, importRuns },
        identities,
      ),
    ).toThrow('Changed source hash');
  });
});

describe('transaction safety', () => {
  it('uses one transaction and propagates a write failure for rollback', async () => {
    let rolledBack = false;
    const transaction = {
      datasetImportRun: { createMany: vi.fn().mockResolvedValue({ count: 3 }) },
      center: {
        createMany: vi.fn().mockRejectedValue(new Error('write failed')),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (operation) => {
        try {
          return await operation(transaction);
        } catch (error) {
          rolledBack = true;
          throw error;
        }
      }),
    };
    const repository = createImportsRepository(prisma);

    await expect(
      repository.applyInitial({
        importRuns: [],
        centers: [],
      }),
    ).rejects.toThrow('rolled back');
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(rolledBack).toBe(true);
  });

  it('does not call persistence when existing records block the import', async () => {
    const datasets = minimalValidDatasets();
    const validation = validateDatasetObjects(datasets, {
      enforceCounts: false,
    });
    const validationResult = {
      ...validation,
      files: identities,
    };
    const repository = {
      inspectState: vi.fn().mockResolvedValue({
        counts: { ...emptyCounts(), requests: 1 },
        applicationRecordCount: 1,
        importRuns: [],
      }),
      applyInitial: vi.fn(),
    };

    await expect(
      applyInitialImport({
        validationResult,
        repository,
        confirmed: true,
        trackingHmacKey: 'x'.repeat(32),
        trackingCodeVersion: 1,
        trackingHmacKeyVersion: 1,
        verifyIntegrity: vi.fn(),
      }),
    ).rejects.toThrow('not empty');
    expect(repository.applyInitial).not.toHaveBeenCalled();
  });

  it('performs no writes for a repeated identical completed import', async () => {
    const datasets = minimalValidDatasets();
    const validation = validateDatasetObjects(datasets, {
      enforceCounts: false,
    });
    const validationResult = { ...validation, files: identities };
    const counts = {
      ...emptyCounts(),
      centers: 495,
      requests: 200,
      centerStatusHistory: 495,
      requestStatusHistory: 200,
      aiAssessments: 400,
    };
    const importRuns = [
      {
        datasetName: 'centers',
        sha256: identities.centers.sha256,
        status: 'completed',
        recordCount: 495,
        insertedCount: 495,
      },
      {
        datasetName: 'requests',
        sha256: identities.requests.sha256,
        status: 'completed',
        recordCount: 200,
        insertedCount: 200,
      },
      {
        datasetName: 'guide',
        sha256: identities.guide.sha256,
        status: 'completed',
        recordCount: 31,
        insertedCount: 0,
      },
    ];
    const repository = {
      inspectState: vi.fn().mockResolvedValue({
        counts,
        applicationRecordCount: 1790,
        importRuns,
      }),
      applyInitial: vi.fn(),
    };
    const verifyIntegrity = vi.fn();

    const result = await applyInitialImport({
      validationResult,
      repository,
      confirmed: true,
      trackingHmacKey: 'x'.repeat(32),
      trackingCodeVersion: 1,
      trackingHmacKeyVersion: 1,
      verifyIntegrity,
    });

    expect(result.action).toBe('noop');
    expect(repository.applyInitial).not.toHaveBeenCalled();
    expect(verifyIntegrity).not.toHaveBeenCalled();
  });
});

describe('legacy tracking-code protection', () => {
  it('normalizes the approved version 1 legacy format', () => {
    expect(normalizeTrackingCode(' mz-4346 ')).toBe('MZ4346');
  });

  it('stores only a deterministic 32-byte digest and approved versions', () => {
    const datasets = minimalValidDatasets();
    const validation = validateDatasetObjects(datasets, {
      enforceCounts: false,
    });
    const key = 'test-only-key-material-of-at-least-32-bytes';
    const plan = buildInitialImportPlan(
      { ...validation, files: identities },
      {
        trackingHmacKey: key,
        trackingCodeVersion: 1,
        trackingHmacKeyVersion: 1,
      },
    );
    const importedRequest = plan.requests[0];

    expect(importedRequest.trackingCodeDigest).toBeInstanceOf(Buffer);
    expect(importedRequest.trackingCodeDigest).toHaveLength(32);
    expect(importedRequest.trackingCodeVersion).toBe(1);
    expect(importedRequest.trackingHmacKeyVersion).toBe(1);
    expect(importedRequest).not.toHaveProperty('trackingCode');
    expect(JSON.stringify(importedRequest)).not.toContain(
      datasets.requests[0].tracking_code,
    );
  });

  it('rejects a missing import HMAC key before inspecting the database', async () => {
    const datasets = minimalValidDatasets();
    const validation = validateDatasetObjects(datasets, {
      enforceCounts: false,
    });
    const repository = {
      inspectState: vi.fn(),
      applyInitial: vi.fn(),
    };

    await expect(
      applyInitialImport({
        validationResult: { ...validation, files: identities },
        repository,
        confirmed: true,
        trackingHmacKey: undefined,
        trackingCodeVersion: 1,
        trackingHmacKeyVersion: 1,
      }),
    ).rejects.toThrow('at least 32 bytes');
    expect(repository.inspectState).not.toHaveBeenCalled();
  });
});

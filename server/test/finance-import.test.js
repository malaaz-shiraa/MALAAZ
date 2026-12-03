// Financial import (donations.json + request expenses): validation of the
// supplied files, planning against database state, and the run's
// all-or-nothing, dry-run and idempotency rules. PostgreSQL behaviour is
// covered by finance.database.test.js.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

import {
  FINANCE_DATASETS,
  FinanceImportError,
  formatFinanceReport,
  planFinanceImport,
  runFinanceImport,
  validateFinanceSources,
} from '../src/modules/imports/finance-import.js';
import { validateDatasetObjects } from '../src/modules/imports/imports.service.js';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const read = (name) =>
  JSON.parse(
    fs.readFileSync(path.join(root, `data/source/${name}.json`), 'utf8'),
  );
const source = {
  centers: read('centers'),
  requests: read('requests'),
  donations: read('donations'),
};

const validate = (datasets) =>
  validateDatasetObjects(datasets, {
    enforceCounts: false,
    names: FINANCE_DATASETS,
  });

function smallDatasets() {
  const earmarked = source.donations.find((d) => d.earmark_center_id);
  const general = source.donations.find(
    (d) => !d.earmark_center_id && d.channel !== 'in_kind',
  );
  const inKind = source.donations.find((d) => d.channel === 'in_kind');
  const delivered = source.requests.find((r) => r.status === 'delivered');
  const open = source.requests.find((r) => r.status === 'new');
  const centerIds = new Set([
    earmarked.earmark_center_id,
    delivered.center_id,
    open.center_id,
  ]);
  return structuredClone({
    centers: source.centers.filter((c) => centerIds.has(c.id)),
    requests: [delivered, open],
    donations: [earmarked, general, inKind],
  });
}

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function emptyState(datasets) {
  return {
    centers: new Map(
      datasets.centers.map((center, index) => [
        center.id,
        { id: uuid(100 + index), sourceId: center.id, centerType: center.type },
      ]),
    ),
    requests: new Map(
      datasets.requests.map((item, index) => [
        item.id,
        {
          id: uuid(200 + index),
          status: item.status,
          amountSpent: null,
          updatedAt: new Date(item.updated_at),
        },
      ]),
    ),
    donations: new Map(),
  };
}

describe('validating donations.json', () => {
  it('accepts the 300 supplied donations against the audited baseline', async () => {
    const result = await validateFinanceSources();
    expect(result.report.valid).toBe(true);
    expect(result.report.datasets.donations.recordCount).toBe(300);
    expect(result.datasets.donations).toHaveLength(300);
  });

  it('rejects broken or ineligible earmarked centers', () => {
    const datasets = smallDatasets();
    datasets.donations[0].earmark_center_id = 'ctr_999';
    const hospital = source.centers.find((c) => c.type === 'hospital');
    datasets.centers.push(structuredClone(hospital));
    datasets.donations[1].earmark_center_id = hospital.id;
    const result = validate(datasets);
    expect(result.report.errors.map((e) => e.code).sort()).toEqual([
      'broken_reference',
      'ineligible_center',
    ]);
  });

  it('rejects invalid amounts, channels, donor types and in-kind mismatches', () => {
    for (const patch of [
      { amount: 0 },
      { amount: -5 },
      { amount: '500' },
      { amount: 10.555 },
      { channel: 'paypal' },
      { donor_type: 'anonymous' },
      { channel: 'in_kind', in_kind_description: null },
      { created_at: '2026-11-14 08:09' },
      { extra: true },
    ]) {
      const datasets = smallDatasets();
      Object.assign(datasets.donations[1], patch);
      expect(validate(datasets).report.valid, JSON.stringify(patch)).toBe(
        false,
      );
    }
  });

  it('detects duplicate donation ids', () => {
    const datasets = smallDatasets();
    datasets.donations.push(structuredClone(datasets.donations[0]));
    expect(
      validate(datasets).report.errors.some(
        (e) => e.code === 'duplicate_value',
      ),
    ).toBe(true);
  });

  it('never reports donor names', () => {
    const datasets = smallDatasets();
    datasets.donations[0].donor_name = 7;
    const result = validate(datasets);
    expect(result.report.errors[0].field).toBe('[sensitive-field]');
  });
});

describe('planning against the database', () => {
  it('inserts new donations and fills empty expenses of delivered requests', () => {
    const datasets = validate(smallDatasets()).datasets;
    const plan = planFinanceImport(datasets, emptyState(datasets));

    expect(plan.donations.inserts).toHaveLength(3);
    const earmarked = plan.donations.inserts.find((row) => row.earmarkCenterId);
    expect(earmarked.earmarkCenterId).toMatch(/^00000000-/); // database id, not ctr_
    expect(
      plan.donations.inserts.every((row) => typeof row.amount === 'string'),
    ).toBe(true);
    // Only the delivered request carries an expense.
    expect(plan.expenses.total).toBe(1);
    expect(plan.expenses.updates).toEqual([
      expect.objectContaining({
        sourceId: datasets.requests[0].id,
        amountSpent: datasets.requests[0].amount_spent.toFixed(2),
        updatedAt: new Date(datasets.requests[0].updated_at), // kept
      }),
    ]);
  });

  it('skips identical existing records (idempotent)', () => {
    const datasets = validate(smallDatasets()).datasets;
    const state = emptyState(datasets);
    const first = planFinanceImport(datasets, state);
    for (const row of first.donations.inserts)
      state.donations.set(row.sourceId, row);
    for (const update of first.expenses.updates)
      state.requests.get(update.sourceId).amountSpent = update.amountSpent;

    const second = planFinanceImport(datasets, state);
    expect(second.donations.inserts).toEqual([]);
    expect(second.donations.skipped).toHaveLength(3);
    expect(second.expenses.updates).toEqual([]);
    expect(second.expenses.skipped.map((entry) => entry.code)).toEqual([
      'already_recorded',
    ]);
  });

  it('rejects, never replaces, conflicting stored values', () => {
    const datasets = validate(smallDatasets()).datasets;
    const state = emptyState(datasets);
    const [first] = planFinanceImport(datasets, state).donations.inserts;
    state.donations.set(first.sourceId, { ...first, amount: '1.00' });
    state.requests.get(datasets.requests[0].id).amountSpent = '1.00';

    const plan = planFinanceImport(datasets, state);
    expect(plan.donations.rejected.map((entry) => entry.code)).toEqual([
      'conflicting_record',
    ]);
    expect(plan.expenses.rejected.map((entry) => entry.code)).toEqual([
      'conflicting_expense',
    ]);
    expect(plan.expenses.updates).toEqual([]);
  });

  it('keeps the live status of a request staff changed since', () => {
    const datasets = validate(smallDatasets()).datasets;
    const state = emptyState(datasets);
    state.requests.get(datasets.requests[0].id).status = 'in_review';
    const plan = planFinanceImport(datasets, state);
    expect(plan.expenses.updates).toEqual([]);
    expect(plan.expenses.skipped.map((entry) => entry.code)).toEqual([
      'status_changed',
    ]);
  });

  it('rejects references missing from the database', () => {
    const datasets = validate(smallDatasets()).datasets;
    const state = emptyState(datasets);
    state.centers.clear();
    state.requests.clear();
    const plan = planFinanceImport(datasets, state);
    expect(plan.donations.rejected.map((entry) => entry.code)).toEqual([
      'missing_center',
    ]);
    expect(plan.expenses.rejected.map((entry) => entry.code)).toEqual([
      'missing_request',
    ]);
  });

  it('rejects an earmark to a database center that is not an aid center', () => {
    const datasets = validate(smallDatasets()).datasets;
    const state = emptyState(datasets);
    const earmarked = datasets.donations.find((d) => d.earmark_center_id);
    state.centers.get(earmarked.earmark_center_id).centerType = 'hospital';
    const plan = planFinanceImport(datasets, state);
    expect(plan.donations.rejected.map((entry) => entry.code)).toEqual([
      'ineligible_center',
    ]);
  });
});

describe('running the import', () => {
  function fakeRepository(state) {
    const writes = { donations: [], expenses: [], runs: [] };
    return {
      writes,
      withFinanceTransaction: vi.fn(async (operation, options) =>
        operation({
          loadFinanceState: async () => state,
          insertDonations: async (rows) => {
            if (options.readOnly) throw new Error('read-only transaction');
            writes.donations.push(...rows);
            return rows.length;
          },
          fillExpense: async (update) => {
            if (options.readOnly) throw new Error('read-only transaction');
            writes.expenses.push(update);
            return 1;
          },
          recordRuns: async (runs) => writes.runs.push(...runs),
        }),
      ),
    };
  }
  const validationResult = () => {
    const validated = validate(smallDatasets());
    return {
      ...validated,
      files: {
        donations: { sha256: 'a'.repeat(64) },
        requests: { sha256: 'b'.repeat(64) },
      },
    };
  };

  it('previews by default in a read-only transaction, writing nothing', async () => {
    const result = validationResult();
    const repository = fakeRepository(emptyState(result.datasets));
    const report = await runFinanceImport({
      validationResult: result,
      repository,
    });

    expect(repository.withFinanceTransaction.mock.calls[0][1]).toEqual({
      readOnly: true,
    });
    expect(report).toMatchObject({
      mode: 'dry-run',
      writes: 0,
      donations: { total: 3, inserted: 3, updated: 0, skipped: 0, rejected: 0 },
      requestExpenses: {
        total: 1,
        inserted: 0,
        updated: 1,
        skipped: 0,
        rejected: 0,
      },
    });
    expect(repository.writes.donations).toEqual([]);
  });

  it('requires explicit confirmation to apply', async () => {
    const result = validationResult();
    const repository = fakeRepository(emptyState(result.datasets));
    await expect(
      runFinanceImport({ validationResult: result, repository, apply: true }),
    ).rejects.toThrow('--confirm-finance-import');
    expect(repository.withFinanceTransaction).not.toHaveBeenCalled();
  });

  it('applies inserts, expenses and one run record per dataset', async () => {
    const result = validationResult();
    const repository = fakeRepository(emptyState(result.datasets));
    const verifyIntegrity = vi.fn();
    const report = await runFinanceImport({
      validationResult: result,
      repository,
      apply: true,
      confirmed: true,
      verifyIntegrity,
    });
    expect(report.writes).toBe(4);
    expect(repository.writes.donations).toHaveLength(3);
    expect(repository.writes.expenses).toHaveLength(1);
    expect(repository.writes.runs.map((run) => run.datasetName)).toEqual([
      'donations',
      'request_expenses',
    ]);
    expect(verifyIntegrity).toHaveBeenCalledTimes(2);
  });

  it('writes nothing when any record is rejected', async () => {
    const result = validationResult();
    const state = emptyState(result.datasets);
    state.requests.get(result.datasets.requests[0].id).amountSpent = '1.00';
    const repository = fakeRepository(state);
    const error = await runFinanceImport({
      validationResult: result,
      repository,
      apply: true,
      confirmed: true,
      verifyIntegrity: vi.fn(),
    }).catch((caught) => caught);

    expect(error).toBeInstanceOf(FinanceImportError);
    expect(error.report.requestExpenses.rejected).toBe(1);
    expect(repository.writes).toEqual({
      donations: [],
      expenses: [],
      runs: [],
    });
  });

  it('refuses to run on invalid sources', async () => {
    const result = validationResult();
    result.report = { ...result.report, valid: false };
    await expect(
      runFinanceImport({
        validationResult: result,
        repository: fakeRepository(),
      }),
    ).rejects.toThrow('validation errors');
  });

  it('prints counts and source ids only', async () => {
    const result = validationResult();
    const state = emptyState(result.datasets);
    state.requests.get(result.datasets.requests[0].id).status = 'in_review';
    const report = await runFinanceImport({
      validationResult: result,
      repository: fakeRepository(state),
    });
    const text = formatFinanceReport(report);
    expect(text).toContain(
      'donations: records=3 inserted=3 updated=0 skipped=0 rejected=0',
    );
    expect(text).toContain('[status_changed]');
    for (const donation of result.datasets.donations)
      if (donation.donor_name) expect(text).not.toContain(donation.donor_name);
    expect(text).not.toContain(result.datasets.requests[0].text);
  });
});

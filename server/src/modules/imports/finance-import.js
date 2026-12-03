// Incremental, idempotent import of the financial data of schema v1:
//   - donations.json → donations (insert-only, matched by source id), and
//   - amount_spent of delivered requests.json records → assistance_requests
//     (fills an EMPTY expense of a request that is still delivered).
//
// Nothing existing is ever replaced: a donation already imported with
// different values, or a request whose recorded expense differs, is
// REJECTED and the whole run writes nothing. Requests that staff changed
// since (no longer delivered) are skipped. Centers, ownership, request
// statuses, texts and history are never written.
import { toPiasters, toDecimalString } from '../../lib/money.js';
import {
  validateSourceDatasets,
  verifySourceFileHashes,
} from './imports.service.js';

export const FINANCE_DATASETS = ['centers', 'requests', 'donations'];

export class FinanceImportError extends Error {
  constructor(message, report) {
    super(message);
    this.name = 'FinanceImportError';
    this.report = report;
  }
}

export function validateFinanceSources(options = {}) {
  return validateSourceDatasets({ ...options, names: FINANCE_DATASETS });
}

const issue = (sourceId, code, message) => ({ sourceId, code, message });

function sameDonation(existing, wanted) {
  return (
    toPiasters(existing.amount) === toPiasters(wanted.amount) &&
    existing.channel === wanted.channel &&
    existing.donorType === wanted.donorType &&
    existing.donorName === wanted.donorName &&
    existing.country === wanted.country &&
    existing.earmarkNeedType === wanted.earmarkNeedType &&
    existing.earmarkCenterId === wanted.earmarkCenterId &&
    existing.inKindDescription === wanted.inKindDescription &&
    existing.createdAt.getTime() === wanted.createdAt.getTime()
  );
}

// Pure: what the import would do against the current database state.
//   state.centers:   Map source id → { id, centerType }
//   state.requests:  Map source id → { id, status, amountSpent, updatedAt }
//   state.donations: Map source id → stored donation
export function planFinanceImport(datasets, state) {
  const donations = { total: 0, inserts: [], skipped: [], rejected: [] };
  for (const source of datasets.donations) {
    donations.total += 1;
    let earmarkCenterId = null;
    if (source.earmark_center_id) {
      const center = state.centers.get(source.earmark_center_id);
      if (!center) {
        donations.rejected.push(
          issue(
            source.id,
            'missing_center',
            'earmarked center is not in the database',
          ),
        );
        continue;
      }
      if (center.centerType !== 'aid_center') {
        donations.rejected.push(
          issue(
            source.id,
            'ineligible_center',
            'earmarked center is not an aid center',
          ),
        );
        continue;
      }
      earmarkCenterId = center.id;
    }
    const row = {
      sourceId: source.id,
      amount: toDecimalString(source.amount),
      channel: source.channel,
      donorType: source.donor_type,
      donorName: source.donor_name,
      country: source.country,
      earmarkNeedType: source.earmark_need_type,
      earmarkCenterId,
      inKindDescription: source.in_kind_description,
      createdAt: new Date(source.created_at),
    };
    const existing = state.donations.get(source.id);
    if (!existing) donations.inserts.push(row);
    else if (sameDonation(existing, row))
      donations.skipped.push(
        issue(source.id, 'already_imported', 'identical record exists'),
      );
    else
      donations.rejected.push(
        issue(
          source.id,
          'conflicting_record',
          'stored donation differs; it is never replaced',
        ),
      );
  }

  const expenses = { total: 0, updates: [], skipped: [], rejected: [] };
  for (const source of datasets.requests) {
    if (source.amount_spent === null) continue;
    expenses.total += 1;
    const stored = state.requests.get(source.id);
    if (!stored) {
      expenses.rejected.push(
        issue(source.id, 'missing_request', 'request is not in the database'),
      );
      continue;
    }
    const wanted = toPiasters(source.amount_spent);
    if (stored.amountSpent !== null && stored.amountSpent !== undefined) {
      if (toPiasters(stored.amountSpent) === wanted)
        expenses.skipped.push(
          issue(source.id, 'already_recorded', 'same expense recorded'),
        );
      else
        expenses.rejected.push(
          issue(
            source.id,
            'conflicting_expense',
            'a different expense is recorded; it is never replaced',
          ),
        );
      continue;
    }
    if (stored.status !== 'delivered') {
      // Staff changed the request since the dataset was taken (e.g.
      // reopened it): the live status wins and no expense is recorded.
      expenses.skipped.push(
        issue(
          source.id,
          'status_changed',
          `request is ${stored.status} in the database, not delivered`,
        ),
      );
      continue;
    }
    expenses.updates.push({
      id: stored.id,
      sourceId: source.id,
      amountSpent: toDecimalString(source.amount_spent),
      // Filling the expense is not an operational change: updated_at stays.
      updatedAt: stored.updatedAt,
    });
  }
  return { donations, expenses };
}

export function summarizeFinancePlan(plan, { mode, files }) {
  return {
    mode,
    files: {
      donations: files.donations?.sha256 ?? null,
      requests: files.requests?.sha256 ?? null,
    },
    donations: {
      total: plan.donations.total,
      inserted: plan.donations.inserts.length,
      updated: 0,
      skipped: plan.donations.skipped.length,
      rejected: plan.donations.rejected.length,
    },
    requestExpenses: {
      total: plan.expenses.total,
      inserted: 0,
      updated: plan.expenses.updates.length,
      skipped: plan.expenses.skipped.length,
      rejected: plan.expenses.rejected.length,
    },
    // Only source ids and reasons: never donor names or request texts.
    issues: [
      ...plan.donations.rejected.map((entry) => ({
        dataset: 'donations',
        outcome: 'rejected',
        ...entry,
      })),
      ...plan.expenses.rejected.map((entry) => ({
        dataset: 'requests',
        outcome: 'rejected',
        ...entry,
      })),
      ...plan.expenses.skipped
        .filter((entry) => entry.code === 'status_changed')
        .map((entry) => ({
          dataset: 'requests',
          outcome: 'skipped',
          ...entry,
        })),
    ],
  };
}

export async function runFinanceImport({
  validationResult,
  repository,
  apply = false,
  confirmed = false,
  verifyIntegrity = verifySourceFileHashes,
}) {
  if (!validationResult.report.valid) {
    throw new Error('Finance import cannot run with validation errors');
  }
  if (apply && !confirmed) {
    throw new Error(
      'Applying the finance import requires --confirm-finance-import',
    );
  }
  const { datasets, files } = validationResult;
  const mode = apply ? 'apply' : 'dry-run';

  return repository.withFinanceTransaction(
    async (transaction) => {
      const state = await transaction.loadFinanceState({
        centerSourceIds: datasets.donations
          .map((donation) => donation.earmark_center_id)
          .filter(Boolean),
        requestSourceIds: datasets.requests
          .filter((request) => request.amount_spent !== null)
          .map((request) => request.id),
        donationSourceIds: datasets.donations.map((donation) => donation.id),
      });
      const plan = planFinanceImport(datasets, state);
      const report = summarizeFinancePlan(plan, { mode, files });
      if (!apply) return { ...report, writes: 0 };

      const rejected =
        report.donations.rejected + report.requestExpenses.rejected;
      if (rejected > 0) {
        throw new FinanceImportError(
          `${rejected} record(s) rejected; nothing was written`,
          { ...report, writes: 0 },
        );
      }
      await verifyIntegrity(files);
      const inserted = await transaction.insertDonations(
        plan.donations.inserts,
      );
      if (inserted !== plan.donations.inserts.length) {
        throw new FinanceImportError(
          'Donation insert count verification failed',
          report,
        );
      }
      for (const update of plan.expenses.updates) {
        const count = await transaction.fillExpense(update);
        if (count !== 1) {
          throw new FinanceImportError(
            'A request changed during the import; nothing was written',
            report,
          );
        }
      }
      await transaction.recordRuns([
        {
          datasetName: 'donations',
          sha256: files.donations.sha256,
          recordCount: report.donations.total,
          insertedCount: report.donations.inserted,
          updatedCount: 0,
        },
        {
          datasetName: 'request_expenses',
          sha256: files.requests.sha256,
          recordCount: report.requestExpenses.total,
          insertedCount: 0,
          updatedCount: report.requestExpenses.updated,
        },
      ]);
      await verifyIntegrity(files);
      return {
        ...report,
        writes: report.donations.inserted + report.requestExpenses.updated,
      };
    },
    { readOnly: !apply },
  );
}

export function formatFinanceReport(report) {
  const lines = [
    `Finance import (${report.mode === 'apply' ? 'applied' : 'dry run, nothing written'})`,
    `donations.json sha256=${report.files.donations}`,
    `requests.json sha256=${report.files.requests}`,
  ];
  for (const [label, counts] of [
    ['donations', report.donations],
    ['request expenses', report.requestExpenses],
  ]) {
    lines.push(
      `${label}: records=${counts.total} inserted=${counts.inserted} updated=${counts.updated} skipped=${counts.skipped} rejected=${counts.rejected}`,
    );
  }
  for (const entry of report.issues)
    lines.push(
      `- ${entry.outcome} ${entry.dataset} ${entry.sourceId}: [${entry.code}] ${entry.message}`,
    );
  lines.push(`Database writes performed: ${report.writes ?? 0}.`);
  return lines.join('\n');
}

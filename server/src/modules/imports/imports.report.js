const SENSITIVE_REQUEST_FIELDS = new Set([
  'text',
  'tracking_code',
  'priority_reason',
]);

// Donor names never appear in reports or logs.
const SENSITIVE_DONATION_FIELDS = new Set(['donor_name']);

export function createImportIssue({
  dataset,
  index = null,
  sourceId = null,
  field = null,
  code,
  message,
}) {
  const safeField =
    (dataset === 'requests' && SENSITIVE_REQUEST_FIELDS.has(field)) ||
    (dataset === 'donations' && SENSITIVE_DONATION_FIELDS.has(field))
      ? '[sensitive-field]'
      : field;

  return {
    dataset,
    index,
    sourceId,
    field: safeField,
    code,
    message,
  };
}

export function createValidationReport() {
  return {
    mode: 'validate',
    valid: true,
    datasets: {},
    errors: [],
  };
}

export function addImportIssue(report, issue) {
  report.valid = false;
  report.errors.push(createImportIssue(issue));
}

export function formatImportReport(report) {
  const lines = [`Dataset validation: ${report.valid ? 'PASSED' : 'FAILED'}`];

  for (const name of ['centers', 'requests', 'guide', 'donations']) {
    const dataset = report.datasets[name];
    if (!dataset) continue;
    lines.push(
      `${name}: records=${dataset.recordCount} bytes=${dataset.byteSize} sha256=${dataset.sha256}`,
    );
  }

  if (report.errors.length > 0) {
    lines.push(`Errors: ${report.errors.length}`);
    for (const issue of report.errors) {
      const location = [
        issue.dataset,
        issue.index === null ? null : `index=${issue.index}`,
        issue.sourceId ? `source_id=${issue.sourceId}` : null,
        issue.field ? `field=${issue.field}` : null,
      ]
        .filter(Boolean)
        .join(' ');
      lines.push(`- ${location}: [${issue.code}] ${issue.message}`);
    }
  }

  lines.push('Source records were not modified.');
  if (report.mode === 'validate') lines.push('Database writes performed: 0.');

  return lines.join('\n');
}

import { disconnectDatabase, prisma } from '../src/database/prisma.js';

const expectedConstraints = [
  [
    'centers',
    'centers_source_id_nonempty_check',
    `CHECK ("source_id" IS NULL OR btrim("source_id") <> '')`,
  ],
  ['centers', 'centers_name_nonempty_check', `CHECK (btrim("name") <> '')`],
  [
    'centers',
    'centers_latitude_range_check',
    `CHECK ("latitude" >= -90 AND "latitude" <= 90)`,
  ],
  [
    'centers',
    'centers_longitude_range_check',
    `CHECK ("longitude" >= -180 AND "longitude" <= 180)`,
  ],
  [
    'centers',
    'centers_governorate_nonempty_check',
    `CHECK (btrim("governorate") <> '')`,
  ],
  ['centers', 'centers_city_nonempty_check', `CHECK (btrim("city") <> '')`],
  ['centers', 'centers_source_nonempty_check', `CHECK (btrim("source") <> '')`],
  [
    'centers',
    'centers_updated_after_created_check',
    `CHECK ("updated_at" >= "created_at")`,
  ],
  [
    'assistance_requests',
    'assistance_requests_source_id_nonempty_check',
    `CHECK ("source_id" IS NULL OR btrim("source_id") <> '')`,
  ],
  [
    'assistance_requests',
    'assistance_requests_tracking_digest_length_check',
    `CHECK (octet_length("tracking_code_digest") = 32)`,
  ],
  [
    'assistance_requests',
    'assistance_requests_tracking_code_version_check',
    `CHECK ("tracking_code_version" > 0)`,
  ],
  [
    'assistance_requests',
    'assistance_requests_hmac_key_version_check',
    `CHECK ("tracking_hmac_key_version" > 0)`,
  ],
  [
    'assistance_requests',
    'assistance_requests_text_nonempty_check',
    `CHECK (btrim("request_text") <> '')`,
  ],
  [
    'assistance_requests',
    'assistance_requests_people_count_check',
    `CHECK ("ai_people_count" IS NULL OR "ai_people_count" > 0)`,
  ],
  [
    'assistance_requests',
    'assistance_requests_priority_pair_check',
    `CHECK (("ai_priority_score" IS NULL AND "ai_priority_reason" IS NULL) OR ("ai_priority_score" IS NOT NULL AND "ai_priority_reason" IS NOT NULL AND btrim("ai_priority_reason") <> ''))`,
  ],
  [
    'assistance_requests',
    'assistance_requests_updated_after_created_check',
    `CHECK ("updated_at" >= "created_at")`,
  ],
  [
    'staff_users',
    'staff_users_username_normalized_check',
    `CHECK ("username_normalized" = lower(btrim("username_normalized")) AND "username_normalized" <> '')`,
  ],
  [
    'staff_users',
    'staff_users_display_name_nonempty_check',
    `CHECK (btrim("display_name") <> '')`,
  ],
  [
    'staff_users',
    'staff_users_password_hash_nonempty_check',
    `CHECK (btrim("password_hash") <> '')`,
  ],
  [
    'staff_users',
    'staff_users_updated_after_created_check',
    `CHECK ("updated_at" >= "created_at")`,
  ],
  [
    'request_status_history',
    'request_status_history_status_changed_check',
    `CHECK ("from_status" IS NULL OR "from_status" <> "to_status")`,
  ],
  [
    'request_status_history',
    'request_status_history_terminal_reason_check',
    `CHECK ("to_status" NOT IN ('rejected', 'cancelled') OR ("reason" IS NOT NULL AND btrim("reason") <> ''))`,
  ],
  [
    'center_status_history',
    'center_status_history_status_changed_check',
    `CHECK ("from_status" IS NULL OR "from_status" <> "to_status")`,
  ],
  [
    'center_status_history',
    'center_status_history_unavailable_note_check',
    `CHECK ("to_status" = 'active' OR ("status_note" IS NOT NULL AND btrim("status_note") <> ''))`,
  ],
  [
    'request_assignment_history',
    'request_assignment_history_center_changed_check',
    `CHECK ("previous_center_id" <> "new_center_id")`,
  ],
  [
    'request_assignment_history',
    'request_assignment_history_reason_nonempty_check',
    `CHECK (btrim("reason") <> '')`,
  ],
  [
    'request_priority_overrides',
    'request_priority_overrides_score_changed_check',
    `CHECK ("previous_score" <> "new_score")`,
  ],
  [
    'request_priority_overrides',
    'request_priority_overrides_reason_nonempty_check',
    `CHECK (btrim("reason") <> '')`,
  ],
  [
    'ai_assessments',
    'ai_assessments_provider_nonempty_check',
    `CHECK (btrim("provider") <> '')`,
  ],
  [
    'ai_assessments',
    'ai_assessments_people_count_check',
    `CHECK ("people_count" IS NULL OR "people_count" > 0)`,
  ],
  [
    'ai_assessments',
    'ai_assessments_result_shape_check',
    `CHECK (("assessment_kind" = 'classification' AND "need_type" IS NOT NULL AND "priority_score" IS NULL AND "priority_reason" IS NULL) OR ("assessment_kind" = 'priority' AND "need_type" IS NULL AND "people_count" IS NULL AND "priority_score" IS NOT NULL AND "priority_reason" IS NOT NULL AND btrim("priority_reason") <> ''))`,
  ],
  [
    'dataset_import_runs',
    'dataset_import_runs_dataset_name_nonempty_check',
    `CHECK (btrim("dataset_name") <> '')`,
  ],
  [
    'dataset_import_runs',
    'dataset_import_runs_sha256_check',
    `CHECK ("sha256" ~ '^[0-9a-f]{64}$')`,
  ],
  [
    'dataset_import_runs',
    'dataset_import_runs_record_count_check',
    `CHECK ("record_count" IS NULL OR "record_count" >= 0)`,
  ],
  [
    'dataset_import_runs',
    'dataset_import_runs_inserted_count_check',
    `CHECK ("inserted_count" IS NULL OR "inserted_count" >= 0)`,
  ],
  [
    'dataset_import_runs',
    'dataset_import_runs_updated_count_check',
    `CHECK ("updated_count" IS NULL OR "updated_count" >= 0)`,
  ],
  [
    'dataset_import_runs',
    'dataset_import_runs_completed_after_started_check',
    `CHECK ("completed_at" IS NULL OR "completed_at" >= "started_at")`,
  ],
  [
    'idempotency_records',
    'idempotency_records_key_digest_length_check',
    `CHECK (octet_length("key_digest") = 32)`,
  ],
  [
    'idempotency_records',
    'idempotency_records_key_version_check',
    `CHECK ("key_version" > 0)`,
  ],
  [
    'idempotency_records',
    'idempotency_records_payload_fingerprint_length_check',
    `CHECK (octet_length("payload_fingerprint") = 32)`,
  ],
  [
    'idempotency_records',
    'idempotency_records_tracking_derivation_key_version_check',
    `CHECK ("tracking_derivation_key_version" > 0)`,
  ],
  [
    'idempotency_records',
    'idempotency_records_expiration_order_check',
    `CHECK ("expires_at" > "created_at")`,
  ],
  [
    'staff_sessions',
    'staff_sessions_token_digest_length_check',
    `CHECK (octet_length("token_digest") = 32)`,
  ],
  [
    'staff_sessions',
    'staff_sessions_csrf_digest_length_check',
    `CHECK (octet_length("csrf_digest") = 32)`,
  ],
  [
    'staff_sessions',
    'staff_sessions_expiry_check',
    `CHECK ("expires_at" > "created_at")`,
  ],
  [
    'staff_sessions',
    'staff_sessions_revocation_check',
    `CHECK ("revoked_at" IS NULL OR "revoked_at" >= "created_at")`,
  ],
  [
    'administrative_audit_logs',
    'administrative_audit_logs_membership_target_check',
    `CHECK (("target_type" = 'staff_membership' AND "membership_id" = "target_id") OR ("target_type" <> 'staff_membership' AND "membership_id" IS NULL))`,
  ],
  [
    'center_ownership_history',
    'center_ownership_history_change_check',
    `CHECK ("previous_organization_id" IS DISTINCT FROM "new_organization_id")`,
  ],
  [
    'center_ownership_history',
    'center_ownership_history_reason_nonempty_check',
    `CHECK (btrim("reason") <> '')`,
  ],
  [
    'assistance_requests',
    'assistance_requests_amount_spent_check',
    `CHECK ("amount_spent" IS NULL OR ("amount_spent" > 0 AND "status" = 'delivered'))`,
  ],
  [
    'request_status_history',
    'request_status_history_amount_spent_check',
    `CHECK ("amount_spent" IS NULL OR ("amount_spent" > 0 AND "to_status" = 'delivered'))`,
  ],
  [
    'donations',
    'donations_source_id_nonempty_check',
    `CHECK ("source_id" IS NULL OR btrim("source_id") <> '')`,
  ],
  ['donations', 'donations_amount_positive_check', `CHECK ("amount" > 0)`],
  [
    'donations',
    'donations_donor_name_nonempty_check',
    `CHECK ("donor_name" IS NULL OR btrim("donor_name") <> '')`,
  ],
  [
    'donations',
    'donations_country_nonempty_check',
    `CHECK (btrim("country") <> '')`,
  ],
  [
    'donations',
    'donations_in_kind_description_check',
    `CHECK (("channel" = 'in_kind') = ("in_kind_description" IS NOT NULL AND btrim("in_kind_description") <> ''))`,
  ],
  [
    'donation_idempotency_records',
    'donation_idempotency_records_key_digest_length_check',
    `CHECK (octet_length("key_digest") = 32)`,
  ],
  [
    'donation_idempotency_records',
    'donation_idempotency_records_key_version_check',
    `CHECK ("key_version" > 0)`,
  ],
  [
    'donation_idempotency_records',
    'donation_idempotency_records_payload_fingerprint_length_check',
    `CHECK (octet_length("payload_fingerprint") = 32)`,
  ],
  [
    'donation_idempotency_records',
    'donation_idempotency_records_expiration_order_check',
    `CHECK ("expires_at" > "created_at")`,
  ],
].map(([tableName, name, definition]) => ({
  tableName,
  name,
  definition,
}));

function normalizeDefinition(definition) {
  return definition
    .toLowerCase()
    .replace(/\bnot\s+in\b/g, '<> all array')
    .replace(/::[a-z_][a-z0-9_]*(?:\[\])?/g, '')
    .replace(/'(-?\d+(?:\.\d+)?)'/g, '$1')
    .replace(/\bcheck\b/g, '')
    .replace(/["\s()[\];]/g, '');
}

async function verifyConstraints() {
  const rows = await prisma.$queryRaw`
    SELECT
      constraint_record.conname AS "name",
      table_record.relname AS "tableName",
      constraint_record.contype::text AS "constraintType",
      constraint_record.convalidated AS "isValidated",
      constraint_record.connoinherit AS "isNoInherit",
      pg_catalog.pg_get_constraintdef(constraint_record.oid, true) AS "definition"
    FROM pg_catalog.pg_constraint AS constraint_record
    JOIN pg_catalog.pg_class AS table_record
      ON table_record.oid = constraint_record.conrelid
    JOIN pg_catalog.pg_namespace AS namespace_record
      ON namespace_record.oid = table_record.relnamespace
    WHERE namespace_record.nspname = 'public'
      AND constraint_record.contype = 'c'
    ORDER BY table_record.relname, constraint_record.conname
  `;

  const findings = [];
  const rowsByName = new Map();

  for (const row of rows) {
    const matches = rowsByName.get(row.name) ?? [];
    matches.push(row);
    rowsByName.set(row.name, matches);
  }

  for (const expected of expectedConstraints) {
    const matches = rowsByName.get(expected.name) ?? [];

    if (matches.length === 0) {
      findings.push(`${expected.name}: missing from ${expected.tableName}`);
      continue;
    }

    if (matches.length !== 1) {
      findings.push(`${expected.name}: found ${matches.length} definitions`);
      continue;
    }

    const [actual] = matches;

    if (actual.tableName !== expected.tableName) {
      findings.push(
        `${expected.name}: expected table ${expected.tableName}, found ${actual.tableName}`,
      );
    }

    if (actual.constraintType !== 'c') {
      findings.push(`${expected.name}: is not a CHECK constraint`);
    }

    if (!actual.isValidated) {
      findings.push(`${expected.name}: is not validated`);
    }

    if (actual.isNoInherit) {
      findings.push(`${expected.name}: is unexpectedly marked NO INHERIT`);
    }

    if (
      normalizeDefinition(actual.definition) !==
      normalizeDefinition(expected.definition)
    ) {
      findings.push(`${expected.name}: definition differs from the manifest`);
    }
  }

  const expectedByTableAndDefinition = new Map(
    expectedConstraints.map((constraint) => [
      `${constraint.tableName}:${normalizeDefinition(constraint.definition)}`,
      constraint.name,
    ]),
  );

  for (const row of rows) {
    if (
      rowsByName.has(row.name) &&
      expectedConstraints.some(({ name }) => name === row.name)
    ) {
      continue;
    }

    const duplicateOf = expectedByTableAndDefinition.get(
      `${row.tableName}:${normalizeDefinition(row.definition)}`,
    );

    if (duplicateOf) {
      findings.push(
        `${row.name}: unexpected duplicate of ${duplicateOf} on ${row.tableName}`,
      );
    }
  }

  if (findings.length > 0) {
    console.error(
      `Database constraint verification failed with ${findings.length} finding(s):`,
    );
    for (const finding of findings) console.error(`- ${finding}`);
    process.exitCode = 1;
    return;
  }

  console.log(
    `Database constraint verification passed: ${expectedConstraints.length} expected CHECK constraints are present and validated.`,
  );
}

try {
  await verifyConstraints();
} catch {
  // Database driver errors can contain connection details, so do not echo them.
  console.error('Database constraint verification could not be completed.');
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}

# Safe dataset import strategy

## Goals

- Preserve source JSON byte-for-byte.
- Validate everything before writing anything.
- Preserve source identifiers and relationships.
- Make identical reruns safe and observable.
- Never silently skip, coerce, truncate, or discard a record.
- Produce actionable errors without leaking sensitive request text.

## Source integrity baseline

The audited files (data schema v1, `data/schemas/malaz-data-schema.md`,
2 Dec 2026) currently have these identities:

| Dataset         | Records | SHA-256                                                            |
| --------------- | ------: | ------------------------------------------------------------------ |
| `centers.json`  |     495 | `bf203cfedef1dc571a3c4636dc022168b4f1eedd165065a56f8f42a41bd57f4e` |
| `requests.json` |     200 | `0627801eb3bf27a2954d362ca3663e21b8a86724c39a2ef4fe7e3fc047ec0a15` |
| `guide.json`    |      31 | `255264d797905cfce1a4302284a6ef2935ee6988aa361f2bc7a54a7d3f8eb244` |

Schema v1 differences from the first baseline: centers may be
`out_of_service` with a `status_note` (imported as MALAZ's
`temporarily_closed`; the shelter-only `full` state is rejected because MALAZ
stores no shelters), every request carries `amount_spent` (a positive EGP
amount when `delivered`, otherwise `null`), and the guide adds the `maternal`
category and the `needs_revision` review state. A database imported from the
first baseline is never re-imported silently: `apply-initial` reports the
changed hashes and stops.

An importer reads these files but never writes to `data/source/`.

## Import modes

### `validate`

Default and read-only. Parse all files, validate every record and cross-reference, calculate a planned-operation summary, and exit nonzero if any error exists.

### `apply-initial`

Allowed only when validation has zero errors and the destination contains no conflicting source IDs. Inserts the reviewed datasets in dependency order.

### Future `sync-reviewed`

Not part of the initial implementation. A changed source hash must produce a diff for human approval before any update. It must never behave like an automatic destructive upsert.

## Pipeline

### 1. Read and fingerprint

- Open each expected path explicitly; do not discover files with a broad glob.
- Calculate SHA-256 and byte size before parsing.
- Compare against the approved audit hash or require explicit acknowledgement of a new version.
- Check `dataset_import_runs` for `(dataset_name, sha256)`.
- If already completed, report a successful no-op.

### 2. Parse without transformation

- Decode as UTF-8 and parse JSON.
- Require a top-level array.
- Keep array index for error location and canonical guide presentation order.
- Do not trim, reformat, transliterate, normalize Unicode, or rewrite the source.
- Mapping to database columns happens in memory only after validation.

### 3. Validate every record with Zod

Use dataset-specific strict schemas based on the audited dictionaries.

Validation includes:

- Exact observed field set and actual types.
- Required presence and observed nullability.
- Unique IDs within each file.
- Coordinate and positive-integer checks.
- ISO timestamp parsing and `updated_at >= created_at`.
- Non-empty guide arrays containing only strings.
- Syntactically valid HTTPS source URLs.
- Observed categorical values, clearly versioned as import-contract values rather than universal business enums.

Use `safeParse` for each row so all errors can be collected rather than stopping at the first error.

### 4. Validate the whole dataset

- Expected record count may be reported but should not be the only integrity check.
- Detect exact duplicate records and duplicate unique fields.
- Validate each request `center_id` against center source IDs.
- Verify that request targets are aid centers under the audited import contract.
- Verify request governorate consistency while reporting rather than silently correcting it.
- Confirm source IDs do not conflict with an unrelated existing row.

### 5. Produce a dry-run report

Report:

- File hash, size, and record count.
- Valid and invalid record counts.
- Planned inserts and conflicts per table.
- Every error with dataset name, array index, source ID when safely available, field path, error code, and message.
- Cross-reference errors with the referencing source ID.

For requests, do not print full `text`, tracking code, or priority reason in error output. Refer to array index/source ID and field name.

If any error exists, perform zero database mutations.

### 6. Apply in dependency order

Recommended order:

1. Create an import-run `started` record.
2. In a transaction, insert centers and initial center-history events.
3. Insert staff-independent request records, resolving source center IDs to UUIDs.
4. Insert initial request-history events.
5. Insert legacy-import AI assessment records and recommendation snapshots without asserting they came from AI.
6. Verify inserted center/request counts and relationships inside the transaction.
7. Commit and mark the database import run `completed` with counts.

`guide.json` is validated and fingerprinted in the same release audit but is not inserted into PostgreSQL. It remains the canonical content file.

For PostgreSQL/Prisma transaction-duration safety, all content should be parsed and validated before opening the transaction. At this scale—695 database-bound center/request records, plus 24 file-backed guide articles—one database transaction is practical. If operational limits require per-dataset transactions, requests must never commit unless the approved center import is already committed and the run report must show partial state explicitly.

### 7. Re-fingerprint sources

Calculate hashes again after the process and compare with the pre-import values. A mismatch is a critical failure even if database writes succeeded; alert and investigate rather than rewriting either side.

## Idempotence and conflict policy

- `dataset_import_runs(dataset_name, sha256)` uniquely identifies an exact import.
- Unique `source_id` constraints prevent duplicate entity insertion.
- An exact completed hash is a reported no-op.
- If the hash is the same but database counts/checksums disagree, stop; do not “repair” automatically.
- If the hash changes, stop in initial mode and generate a reviewed diff.
- If a source ID already exists with different content, report a conflict. Never overwrite it in `apply-initial`.
- Do not use `skipDuplicates` as a substitute for reporting; it can hide incomplete imports.

## Source-to-database mappings

### Centers

- Map source `id` to `centers.source_id`.
- Map `type` to `center_type` explicitly.
- Map `phone` to `phone_raw` without normalization.
- Preserve source timestamps.
- Insert an initial status-history event with actor type `import` and null `from_status`.

### Requests

- Map source `id` to `assistance_requests.source_id`.
- Resolve source `center_id` to the center’s internal UUID.
- HMAC the normalized source tracking code with the current import lookup key; store both legacy format version and HMAC key version.
- Read the HMAC key from environment/secret management only. Never print the raw legacy code or key in dry runs, errors, or logs.
- Preserve source `governorate` as nullable `source_governorate`; current governorate is derived from the assigned center.
- Preserve request text and timestamps exactly at the value level.
- Store audited classification/priority values as recommendation snapshots.
- Create corresponding immutable assessments with provider `legacy_import`, unknown provider version, and provider mode `legacy_unknown`. Do not claim real AI origin.
- Insert an initial status-history event with actor type `import`.

### Guide

- Do not map guide articles into a database table.
- Validate the canonical file in full and preserve source array order, `steps`, `warnings`, source attribution, content timestamp, and `review_status`.
- Publish/cache the validated representation using the file hash or a manifest version derived from it.

## Transaction failure and reporting

- Any insert, count, foreign-key, or post-insert verification failure rolls back the transaction.
- Mark the import run failed outside the rolled-back transaction or emit a durable deployment report; implementation must choose one consistent approach.
- Error summaries must not include credentials, raw tracking codes, or full request text.
- Exit codes must distinguish validation failure, conflict, database failure, and source-integrity failure.

## Post-import verification

Required assertions:

- 495 centers, including exactly 12 aid centers.
- 200 requests, all resolving to aid centers.
- Canonical guide validation reports 24 articles, including 17 approved and 7 pending; no guide rows are expected in PostgreSQL.
- No duplicate source IDs or tracking digests.
- No orphan history or AI rows.
- Imported categorical distributions match the validated dry-run summary.
- Source hashes still match.

These counts validate this known dataset version; they are not permanent production limits.

## Implementation decisions still needed

1. Whether the initial three datasets commit and import are versioned together as one release identifier.
2. Whether the entire initial import uses one transaction or one dependency-aware transaction per dataset.
3. Where durable detailed import reports are stored.
4. Which HMAC key/version procedure is used in local, demo, and production environments.
5. Whether changed source files are ever synchronized or imports remain append-only snapshots.

## Financial import (`finance`)

`node scripts/import-datasets.js finance` (or `npm run data:finance -w
server`) imports the data schema v1 financial data into a database that
already holds the centers and requests:

- `donations.json` (300 records, audited hash
  `9822deaecea5aecb105ce031bafb73359db9fc2c8c30b4476c2e9743ab1af107`) into
  `donations`, matched by `source_id` (`don_0001`…), earmarked centers resolved
  through `centers.source_id` and required to be aid centers;
- `amount_spent` of delivered records in `requests.json` into
  `assistance_requests.amount_spent`, matched by `source_id`.

Rules:

- **Dry run by default**, inside a PostgreSQL `READ ONLY` transaction; writing
  needs `--apply --confirm-finance-import`.
- **Idempotent**: identical donations and already-recorded expenses are
  skipped; a repeated run writes nothing.
- **Never replaces**: a stored donation with different values, a different
  recorded expense, or a reference missing from the database is _rejected_,
  and then the whole run writes nothing.
- Requests staff changed since the dataset (no longer delivered) are
  _skipped_: the live status wins. The request's `updated_at` is kept when its
  expense is filled. Centers, ownership, statuses, texts and history are
  never written.
- One serializable transaction; source hashes are re-checked before commit; a
  `dataset_import_runs` row is recorded per dataset (`donations`,
  `request_expenses`) and source hash.
- The report lists inserted, updated, skipped and rejected counts and, for
  problems, source ids and reasons only (never donor names or request texts).

A fresh `apply-initial` import also stores `amount_spent` from
`requests.json`, so a later `finance` run only adds the donations.

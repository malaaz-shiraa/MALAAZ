# Proposed relational schema

## Design conventions

- `uuid` is the recommended internal primary-key type.
- `timestamptz` stores instants in time.
- `text` is preferred over arbitrary character limits unless a limit enforces a real rule.
- Proposed enums/check constraints must be approved before implementation.
- Every source field is mapped explicitly; no source field is silently discarded.
- `created_at` and `updated_at` below are proposed system metadata unless the source already provides the corresponding timestamp.

## `centers`

Purpose: store all 495 map locations and the operational state used by citizen and NGO workflows.

| Column               | PostgreSQL type          | Null? | Default/constraint                                          | Rationale                                                                                     |
| -------------------- | ------------------------ | ----: | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `id`                 | `uuid`                   |    No | PK; UUID default                                            | Internal identity independent of source format.                                               |
| `source_id`          | `text`                   |   Yes | Unique                                                      | Preserves `centers.id`; required by the importer, optional for future app-created records.    |
| `name`               | `text`                   |    No | Non-empty check                                             | Names are display values and are intentionally not unique.                                    |
| `center_type`        | proposed enum/text check |    No | Observed: `aid_center`, `hospital`, `clinic`, `water_point` | Renamed in persistence to avoid an ambiguous generic `type`; import mapping remains explicit. |
| `latitude`           | `numeric(9,6)`           |    No | `-90 <= value <= 90`                                        | Exact storage for six-decimal source coordinates.                                             |
| `longitude`          | `numeric(9,6)`           |    No | `-180 <= value <= 180`                                      | Exact storage for six-decimal source coordinates.                                             |
| `governorate`        | `text`                   |    No | Non-empty                                                   | Preserves the Arabic source label.                                                            |
| `city`               | `text`                   |    No | Non-empty                                                   | Preserves the source locality without assuming administrative level.                          |
| `phone_raw`          | `text`                   |   Yes | None                                                        | Preserves compound source phone text without pretending it is normalized.                     |
| `source`             | `text`                   |    No | Observed: `manual`, `osm`                                   | Keep extensible until provenance rules are approved.                                          |
| `managed_by`         | `text`                   |   Yes | None                                                        | Null for 483 supplied locations.                                                              |
| `operational_status` | proposed enum            |    No | Default `active`                                            | Proposed lifecycle is defined in `business-rules.md`.                                         |
| `status_note`        | `text`                   |   Yes | None                                                        | Proposed text type; source values are all null, so semantics need approval.                   |
| `status_updated_at`  | `timestamptz`            |    No | Current time for new rows                                   | Preserves source time on import.                                                              |
| `created_at`         | `timestamptz`            |    No | Current time                                                | System metadata.                                                                              |
| `updated_at`         | `timestamptz`            |    No | Application maintained                                      | System metadata; must change with editable center data.                                       |

Recommended indexes:

- Unique B-tree on `source_id`; PostgreSQL permits multiple nulls.
- B-tree on `(center_type, operational_status)` for active aid-center retrieval.
- B-tree on `(governorate, city)` for filters.
- Optional partial index on `id WHERE center_type = 'aid_center' AND operational_status = 'active'` after query plans justify it.

Do not add a uniqueness constraint on `name`; only 365 of 495 names are unique.

## `assistance_requests`

Purpose: store citizen requests, current assignment, workflow state, and current AI recommendation snapshot. Assignment and priority decisions are audited separately.

| Column                      | PostgreSQL type    | Null? | Default/constraint                      | Rationale                                                                                                |
| --------------------------- | ------------------ | ----: | --------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `id`                        | `uuid`             |    No | PK; UUID default                        | Non-public internal identity.                                                                            |
| `source_id`                 | `text`             |   Yes | Unique                                  | Preserves `requests.id` for imported records.                                                            |
| `center_id`                 | `uuid`             |    No | FK `centers(id)`; `ON DELETE RESTRICT`  | Current assignment; changes only through the audited reassignment use case.                              |
| `tracking_code_digest`      | `bytea`            |    No | Unique                                  | HMAC digest used for public lookup; raw code is returned once, not stored.                               |
| `tracking_code_version`     | `smallint`         |    No | Default current version; positive check | Identifies legacy versus current human-readable format.                                                  |
| `tracking_hmac_key_version` | `smallint`         |    No | Positive check                          | Identifies the secret key used for the digest without storing the secret.                                |
| `request_text`              | `text`             |    No | Non-empty; approved maximum required    | Sensitive Arabic free text.                                                                              |
| `source_governorate`        | `text`             |   Yes | None                                    | Preserves the audited source field for imports; current governorate is derived from the assigned center. |
| `status`                    | proposed enum      |    No | Default `new`                           | Current state; history is stored separately.                                                             |
| `ai_need_type`              | proposed need enum |   Yes | Observed values only                    | Current classification recommendation; null while assessment is unavailable.                             |
| `ai_people_count`           | `integer`          |   Yes | `> 0` when non-null                     | Unknown remains SQL null.                                                                                |
| `ai_priority_score`         | `integer`          |   Yes | No assumed global range                 | Current priority recommendation; observed import values are 5–86.                                        |
| `ai_priority_reason`        | `text`             |   Yes | Paired with score by application/check  | Human-readable recommendation reason.                                                                    |
| `created_at`                | `timestamptz`      |    No | Current time                            | Preserves source creation time on import.                                                                |
| `updated_at`                | `timestamptz`      |    No | Application maintained                  | Preserves source update time on import.                                                                  |

Recommended indexes:

- Unique B-tree on `source_id` and separately on `tracking_code_digest`.
- B-tree on `(status, created_at DESC)`.
- B-tree on `(center_id, status, created_at DESC)`.
- B-tree on `ai_need_type` for filters.
- B-tree on `ai_priority_score DESC` supports requests without overrides. Add a maintained effective-score projection only if measured override-aware sorting requires it.

Effective priority is the newest override score when present, otherwise `ai_priority_score`. The API labels its origin. Current governorate is joined from the current center; `source_governorate` is import provenance and is never rewritten during reassignment.

## `staff_users`

Purpose: authenticate NGO staff and identify human actors in audits.

| Column                | PostgreSQL type | Null? | Default/constraint        | Rationale                                                  |
| --------------------- | --------------- | ----: | ------------------------- | ---------------------------------------------------------- |
| `id`                  | `uuid`          |    No | PK; UUID default          | Internal identity.                                         |
| `username_normalized` | `text`          |    No | Unique; lowercase/trimmed | Case-insensitive login without requiring `citext`.         |
| `display_name`        | `text`          |    No | Non-empty                 | Audit/UI label.                                            |
| `password_hash`       | `text`          |    No | Never returned            | Store an Argon2id hash once authentication is implemented. |
| `is_active`           | `boolean`       |    No | Default true              | Revokes access without deleting history.                   |
| `last_login_at`       | `timestamptz`   |   Yes | None                      | Operational security metadata.                             |
| `created_at`          | `timestamptz`   |    No | Current time              | Audit metadata.                                            |
| `updated_at`          | `timestamptz`   |    No | Application maintained    | Audit metadata.                                            |

Recommended indexes: unique B-tree on `username_normalized`; optional index on `is_active` is unnecessary for a single demo account.

No role column is proposed for the single-NGO demo because there is no approved role model. Add roles only when permissions differ.

## `request_status_history`

Purpose: immutable audit of every request-state change.

| Column                | PostgreSQL type              | Null? | Default/constraint                                        |
| --------------------- | ---------------------------- | ----: | --------------------------------------------------------- |
| `id`                  | `uuid`                       |    No | PK; UUID default                                          |
| `request_id`          | `uuid`                       |    No | FK `assistance_requests(id)`; retention purge may cascade |
| `from_status`         | proposed request-status enum |   Yes | Null only for initial creation/import event               |
| `to_status`           | proposed request-status enum |    No | Must differ from `from_status` when non-null              |
| `changed_by_staff_id` | `uuid`                       |   Yes | FK `staff_users(id)`; `ON DELETE SET NULL`                |
| `actor_type`          | proposed enum/text check     |    No | Proposed: `system`, `staff`, `import`                     |
| `reason`              | `text`                       |   Yes | Required for rejection/cancellation if approved           |
| `created_at`          | `timestamptz`                |    No | Current time                                              |

Index `(request_id, created_at ASC)`. History rows are append-only; application roles receive no update operation.

## `center_status_history`

Purpose: immutable audit of center operational-state changes and notes.

| Column                | PostgreSQL type             | Null? | Default/constraint                                    |
| --------------------- | --------------------------- | ----: | ----------------------------------------------------- |
| `id`                  | `uuid`                      |    No | PK; UUID default                                      |
| `center_id`           | `uuid`                      |    No | FK `centers(id)`; `ON DELETE RESTRICT`                |
| `from_status`         | proposed center-status enum |   Yes | Null only for import/creation                         |
| `to_status`           | proposed center-status enum |    No | Must differ from `from_status` when non-null          |
| `status_note`         | `text`                      |   Yes | Required for damaging/closing states by proposed rule |
| `changed_by_staff_id` | `uuid`                      |   Yes | FK `staff_users(id)`; `ON DELETE SET NULL`            |
| `actor_type`          | proposed enum/text check    |    No | Proposed: `system`, `staff`, `import`                 |
| `created_at`          | `timestamptz`               |    No | Current time                                          |

Index `(center_id, created_at ASC)`. The current center row and history insert change in the same transaction.

## `request_assignment_history`

Purpose: immutable audit of every NGO-authorized reassignment. Initial assignment is stored on the request; this table records subsequent changes.

| Column               | PostgreSQL type | Null? | Default/constraint                                            |
| -------------------- | --------------- | ----: | ------------------------------------------------------------- |
| `id`                 | `uuid`          |    No | PK; UUID default                                              |
| `request_id`         | `uuid`          |    No | FK `assistance_requests(id)`; retention purge may cascade     |
| `previous_center_id` | `uuid`          |    No | FK `centers(id)`; `ON DELETE RESTRICT`                        |
| `new_center_id`      | `uuid`          |    No | FK `centers(id)`; `ON DELETE RESTRICT`; differs from previous |
| `staff_user_id`      | `uuid`          |    No | FK `staff_users(id)`; `ON DELETE RESTRICT`                    |
| `reason`             | `text`          |    No | Non-empty                                                     |
| `created_at`         | `timestamptz`   |    No | Current time                                                  |

Indexes: `(request_id, created_at ASC)`, `(previous_center_id, created_at)`, and `(new_center_id, created_at)`. Updating current `center_id` and inserting history are one transaction.

## `request_priority_overrides`

Purpose: immutable staff decisions that change effective priority without modifying AI recommendations.

| Column           | PostgreSQL type | Null? | Default/constraint                                        |
| ---------------- | --------------- | ----: | --------------------------------------------------------- |
| `id`             | `uuid`          |    No | PK; UUID default                                          |
| `request_id`     | `uuid`          |    No | FK `assistance_requests(id)`; retention purge may cascade |
| `staff_user_id`  | `uuid`          |    No | FK `staff_users(id)`; `ON DELETE RESTRICT`                |
| `previous_score` | `integer`       |    No | No assumed 0–100 constraint                               |
| `new_score`      | `integer`       |    No | No assumed 0–100 constraint; differs from previous        |
| `reason`         | `text`          |    No | Non-empty                                                 |
| `created_at`     | `timestamptz`   |    No | Current time                                              |

Index `(request_id, created_at DESC)`. `previous_score` is the effective score immediately before the action: the latest prior override, or the AI recommendation when no override exists. Imported scores are preserved exactly.

## Guide content (no database table)

For the competition version, `data/source/guide.json` remains canonical. The application validates it against the audited contract, retains source-array order, exposes `review_status`, and version-caches the complete representation. No `guide_articles` table, editing endpoint, or database import is proposed. Database-backed guide management is future scope.

## `ai_assessments`

Purpose: immutable provenance for classification and priority service invocations. This is preferable to storing only the latest recommendation on the request.

| Column              | PostgreSQL type    | Null? | Default/constraint                                        | Rationale                                                                                         |
| ------------------- | ------------------ | ----: | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `id`                | `uuid`             |    No | PK; UUID default                                          | Assessment identity.                                                                              |
| `request_id`        | `uuid`             |    No | FK `assistance_requests(id)`; retention purge may cascade | Assessment subject.                                                                               |
| `assessment_kind`   | proposed enum      |    No | `classification`, `priority`                              | The two required independent services.                                                            |
| `provider`          | `text`             |    No | Non-empty                                                 | Examples are configured provider names; source records import as `legacy_import`, not assumed AI. |
| `provider_version`  | `text`             |   Yes | None                                                      | Model/rule version when known.                                                                    |
| `provider_mode`     | proposed enum      |    No | `mock`, `production`, `legacy_unknown`                    | Separates known mock/production output without inventing provenance for imports.                  |
| `need_type`         | proposed need enum |   Yes | Classification-only result                                |
| `people_count`      | `integer`          |   Yes | Positive when non-null; classification-only result        |
| `priority_score`    | `integer`          |   Yes | Priority-only result; approved range pending              |
| `priority_reason`   | `text`             |   Yes | Priority-only result                                      |
| `input_fingerprint` | `bytea`            |   Yes | None                                                      | Optional digest for reproducibility without duplicating request text.                             |
| `created_at`        | `timestamptz`      |    No | Current time                                              | Assessment time.                                                                                  |

Use check constraints so classification rows contain classification fields and priority rows contain priority fields. Index `(request_id, assessment_kind, created_at DESC)`. Rows are append-only.

The request’s `ai_*` columns are a query-efficient current snapshot. They must be updated from a newly inserted assessment in the same transaction. Immutable assessments remain the provenance record.

## `idempotency_records`

Purpose: bind one public submission key and canonical payload to exactly one
request while keeping both the raw key and raw tracking code out of storage.

| Column                            | PostgreSQL type | Null? | Default/constraint                                      |
| --------------------------------- | --------------- | ----: | ------------------------------------------------------- |
| `id`                              | `uuid`          |    No | PK; `gen_random_uuid()`                                 |
| `key_digest`                      | `bytea`         |    No | Unique; exactly 32 bytes                                |
| `key_version`                     | `smallint`      |    No | Positive version of idempotency HMAC key                |
| `payload_fingerprint`             | `bytea`         |    No | Exactly 32 bytes; canonical center/text binding         |
| `tracking_derivation_key_version` | `smallint`      |    No | Positive version of separate tracking derivation key    |
| `request_id`                      | `uuid`          |    No | Unique FK to `assistance_requests(id)`; delete restrict |
| `created_at`                      | `timestamptz`   |    No | Database current time                                   |
| `expires_at`                      | `timestamptz`   |    No | `expires_at > created_at`; 30-day replay boundary       |

Indexes cover `expires_at` for retry expiry and `created_at` for the explicit
90-day retention cleanup. The application owns replay and cleanup timing; the
database checks structural validity and one-to-one ownership.

## `dataset_import_runs`

Purpose: record source hashes and outcomes, make reruns observable, and prevent accidental repeated imports. This additional entity exists solely for import safety and provenance.

| Column           | PostgreSQL type          | Null? | Default/constraint                                                             |
| ---------------- | ------------------------ | ----: | ------------------------------------------------------------------------------ |
| `id`             | `uuid`                   |    No | PK; UUID default                                                               |
| `dataset_name`   | `text`                   |    No | Approved dataset key                                                           |
| `sha256`         | `text`                   |    No | 64 lowercase hex characters                                                    |
| `status`         | proposed enum/text check |    No | `started`, `completed`, `failed`                                               |
| `record_count`   | `integer`                |   Yes | Non-negative when known                                                        |
| `inserted_count` | `integer`                |   Yes | Non-negative                                                                   |
| `updated_count`  | `integer`                |   Yes | Non-negative                                                                   |
| `error_summary`  | `text`                   |   Yes | Safe summary; detailed report remains outside DB if it may contain source text |
| `started_at`     | `timestamptz`            |    No | Current time                                                                   |
| `completed_at`   | `timestamptz`            |   Yes | None                                                                           |

Unique `(dataset_name, sha256)` prevents processing the exact same file twice. A changed hash requires an explicit reviewed import mode.

## Constraint examples

Illustrative SQL only—not a migration:

```sql
CHECK (latitude BETWEEN -90 AND 90),
CHECK (longitude BETWEEN -180 AND 180),
CHECK (ai_people_count IS NULL OR ai_people_count > 0),
CHECK (updated_at >= created_at)
```

Cross-table rules such as “assigned center must be an active aid center at creation” belong in a transactionally safe application use case because ordinary SQL check constraints cannot reference another table.

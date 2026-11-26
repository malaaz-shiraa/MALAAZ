# Database schema and migration safety review

## Review status

**PASS WITH REQUIRED FIXES**

- Blocking findings: **2**
- Non-blocking findings: **4**
- Migration recommendation: **Do not apply the proposed SQL yet.** The relational
  design and source-data fit pass review, but the reviewed SQL must first become
  an immutable Prisma migration artifact and its manually maintained constraints
  need a repeatable drift-verification process.

This was a read-only review. No migration was applied, no table was created, and
no source dataset was changed.

### Resolution

Both blocking findings were subsequently resolved: the reviewed SQL became the
managed `20261126170000_initial` Prisma migration, and the explicit 37-constraint
catalog verifier was added. The migration passed a disposable PostgreSQL 16
rehearsal before being separately approved and applied to `malaz_dev`. This
section records the later resolution without changing the original review result
or findings below.

## Scope and evidence

Reviewed:

- `server/prisma/schema.prisma`
- `server/prisma/proposed-migrations/0001_initial/migration.sql`
- all documents in `docs/database/` and `docs/data-dictionary/`
- all 495 center records, 200 request records, and 24 file-backed guide articles

The three source SHA-256 values still match the approved audit. Dataset checks
confirmed 495 unique center IDs, 200 unique request IDs, 200 unique legacy
tracking codes, valid request-to-center references, and no invalid source values
for the constraints reviewed below.

## Blocking findings

### B-01: the proposal is not yet a managed Prisma migration

The SQL is deliberately stored under `prisma/proposed-migrations/`, while Prisma
is configured to execute `prisma/migrations/`. Applying the proposal directly
would leave Prisma's migration history unaware of the schema. Regenerating a new
migration from `schema.prisma` would omit all 37 manual `CHECK` constraints.

Before application, create the real initial migration directory through the
approved workflow, replace its generated SQL with the reviewed SQL without
semantic changes, and review the final diff/checksum. Do not apply the proposal
as an ad-hoc `psql` or `prisma db execute` script.

### B-02: manual constraints require executable drift verification

The 37 checks exist only in SQL. Prisma 7.10.1 does not declare them in the
datamodel, so `prisma validate` and `prisma generate` cannot verify or recreate
them. Before migration approval, add a maintained constraint manifest or
post-migration verification test that queries `pg_constraint` for every expected
name and definition. Every future generated migration must be reviewed for table
replacement or constraint loss, and any new custom constraint must be added by
explicit migration SQL.

## Non-blocking findings

1. Request-owned audit rows use `ON DELETE CASCADE`. This matches the documented
   controlled retention purge, but an accidental request delete would also erase
   its audit trail. Ordinary repositories and the runtime role must not receive a
   general request-delete operation. Purging needs a separate, explicitly
   authorized service path and preferably a distinct database role.
2. Prisma `@updatedAt` is client-maintained, not a PostgreSQL trigger. Writes made
   outside Prisma must set `updated_at` correctly. Import and administrative
   tooling must not assume the database updates it automatically.
3. Approved workflow transitions and active-aid-center eligibility cannot be
   fully represented by the current checks. They remain mandatory transactional
   application rules, not database guarantees.
4. SQL syntax was inspected statically but was not executed, even inside a rolled
   back transaction, because this review forbids creating tables. Before the
   dedicated development database is changed, validate the final managed
   migration against a disposable empty PostgreSQL 16 database with the same
   settings and then discard that database.

## Model-by-model review

| Model                      | Identity and columns                                                                                                                                                                    | Relationships and referential actions                                                                            | Indexes/defaults                                                                      | Finding                                                                                                                      |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `Center`                   | UUID PK with `gen_random_uuid()`; nullable unique `source_id`; `numeric(9,6)` coordinates; nullable phone, manager, and status note; enum type/status; `timestamptz(6)` timestamps      | Current requests, both assignment-history center roles, and center history preserve the center with `RESTRICT`   | Type/status and governorate/city indexes; active and timestamp defaults               | Matches the approved design. Names are correctly non-unique.                                                                 |
| `AssistanceRequest`        | UUID PK; nullable unique source ID; required center UUID; unique `bytea` tracking digest; smallint versions; nullable AI classification/priority snapshots; nullable source governorate | Center is `RESTRICT`; request-owned histories, overrides, and assessments are `CASCADE` for controlled retention | Status/time, center/status/time, need, and priority indexes; status defaults to `new` | Source and application fields are separated correctly. Cascade needs the deletion safeguards described above.                |
| `StaffUser`                | UUID PK; unique normalized username; required display name and password hash; active flag; nullable last login; timestamps                                                              | Optional status actors use `SET NULL`; required assignment/priority actors use `RESTRICT`                        | Username unique index; UUID/time/active defaults                                      | Matches the single-NGO design and does not invent roles or permissions.                                                      |
| `RequestStatusHistory`     | UUID PK; nullable `from_status`; required `to_status`, actor type, and timestamp; optional staff and reason                                                                             | Request `CASCADE`; staff `SET NULL`                                                                              | `(request_id, created_at)`                                                            | Correct initial/import-event nullability. Append-only behavior must be enforced outside Prisma CRUD conventions.             |
| `CenterStatusHistory`      | UUID PK; nullable prior status, note, and staff; required target status, actor, timestamp                                                                                               | Center `RESTRICT`; staff `SET NULL`                                                                              | `(center_id, created_at)`                                                             | Compatible with initial active imports and null source notes.                                                                |
| `RequestAssignmentHistory` | UUID PK; required request, previous/new centers, staff, reason, timestamp                                                                                                               | Request `CASCADE`; both centers and staff `RESTRICT`                                                             | Request-time and both center-time indexes                                             | Correctly protects attributable reassignment evidence. Initial assignment remains on the request and is not duplicated here. |
| `RequestPriorityOverride`  | UUID PK; required request/staff, old/new integer scores, reason, timestamp                                                                                                              | Request `CASCADE`; staff `RESTRICT`                                                                              | `(request_id, created_at DESC)`                                                       | No unapproved score range. Immutable AI recommendation remains separate.                                                     |
| `AiAssessment`             | UUID PK; required kind/provider/mode; kind-specific nullable result columns; optional version/fingerprint; timestamp                                                                    | Request `CASCADE`                                                                                                | `(request_id, assessment_kind, created_at DESC)`                                      | Supports separate classification and priority providers and honest `legacy_unknown` provenance.                              |
| `DatasetImportRun`         | UUID PK; required name/hash/status; nullable counts, summary, completion time                                                                                                           | No foreign keys                                                                                                  | Unique `(dataset_name, sha256)`; start-time default                                   | Matches hash-addressed idempotence. It intentionally does not store sensitive detailed errors.                               |

All UUID foreign keys use PostgreSQL `uuid`. All persisted instants use
`timestamptz(6)`, which stores an instant independent of display timezone. The
schema uses database-generated UUIDs via PostgreSQL 16's core
`gen_random_uuid()` function; PostgreSQL 16 does not require a separate extension
for this function.

## Dataset compatibility

| Dataset fact                                                      | Schema representation                                                                                | Result                                                      |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 495 centers; 495 unique source IDs                                | `Center.sourceId` nullable for future rows, unique when present                                      | Compatible                                                  |
| 12 aid centers, 226 hospitals, 131 clinics, 126 water points      | Exact `CenterType` enum values                                                                       | Compatible                                                  |
| All center coordinates valid with at most six decimal places      | `numeric(9,6)` plus latitude/longitude checks                                                        | Compatible without rounding                                 |
| 423 null center phones                                            | `phoneRaw String?`                                                                                   | Compatible                                                  |
| All 495 source `status_note` values null                          | `statusNote String?`; initial active history permits null note                                       | Compatible                                                  |
| All source centers active                                         | `CenterOperationalStatus.active`, also the default                                                   | Compatible                                                  |
| 200 requests; 200 unique source IDs                               | `AssistanceRequest.sourceId` unique and nullable only for new application rows                       | Compatible                                                  |
| All request center references valid and point to aid centers      | Import resolves source IDs to UUID `centerId`                                                        | Compatible                                                  |
| 107 null people counts; remaining counts positive                 | Nullable integers plus positive-if-present checks                                                    | Compatible                                                  |
| Statuses `new`, `in_review`, `delivered`                          | Included in `RequestStatus`; approved future states are also present                                 | Compatible                                                  |
| Need values `food`, `medical`, `water`, `shelter`, `other`        | Exact `NeedType` enum values                                                                         | Compatible                                                  |
| Priority scores 5–86                                              | Unbounded PostgreSQL integer; no 0–100 assumption                                                    | Compatible                                                  |
| 200 unique `MZ-####` legacy codes                                 | Raw values remain only in source; importer stores 32-byte HMAC digests and positive version metadata | Compatible if the approved import key/version is configured |
| Source governorate always matches assigned center                 | Preserved as nullable `source_governorate`; current value is joined from current center              | Compatible and preserves provenance                         |
| Source timestamps are valid UTC and update is not before creation | `timestamptz(6)` plus ordering checks                                                                | Compatible                                                  |
| 24 guide articles: 17 approved, 7 pending                         | No guide table; canonical JSON remains file-backed                                                   | Compatible                                                  |

No source field needs truncation. Center `source`, `managed_by`, and raw phone text
remain text rather than being normalized or assigned invented vocabularies.

## CHECK constraint review

`Decision` values below mean **Approved** (directly documented), **Structural**
(safe integrity implementation of an approved representation), or **Unapproved**
(would require a new business decision). No constraint was classified
Unapproved.

| Constraint                                          | Purpose                                                                              | Source compatibility                                                            | Decision   | Finding                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------ |
| `centers_source_id_nonempty_check`                  | Optional source ID cannot be blank                                                   | All 495 are nonblank                                                            | Structural | Pass                                                               |
| `centers_name_nonempty_check`                       | Display name cannot be blank                                                         | All names nonblank                                                              | Approved   | Pass                                                               |
| `centers_latitude_range_check`                      | Latitude is between -90 and 90                                                       | All 495 valid                                                                   | Approved   | Pass                                                               |
| `centers_longitude_range_check`                     | Longitude is between -180 and 180                                                    | All 495 valid                                                                   | Approved   | Pass                                                               |
| `centers_governorate_nonempty_check`                | Governorate cannot be blank                                                          | All nonblank                                                                    | Approved   | Pass                                                               |
| `centers_city_nonempty_check`                       | City/locality cannot be blank                                                        | All nonblank                                                                    | Approved   | Pass                                                               |
| `centers_source_nonempty_check`                     | Provenance source cannot be blank                                                    | All nonblank                                                                    | Structural | Pass; does not restrict future source vocabulary                   |
| `centers_updated_after_created_check`               | Update time cannot precede creation                                                  | No source violation                                                             | Approved   | Pass                                                               |
| `assistance_requests_source_id_nonempty_check`      | Optional imported ID cannot be blank                                                 | All 200 nonblank                                                                | Structural | Pass                                                               |
| `assistance_requests_tracking_digest_length_check`  | Enforces 32-byte HMAC-SHA-256 digest                                                 | Import produces 32 bytes                                                        | Approved   | Pass; raw legacy code is not tested or stored                      |
| `assistance_requests_tracking_code_version_check`   | Format version must be positive                                                      | Import supplies approved legacy version                                         | Structural | Pass; does not assign a version number                             |
| `assistance_requests_hmac_key_version_check`        | HMAC key version must be positive                                                    | Import supplies configured key version                                          | Approved   | Pass                                                               |
| `assistance_requests_text_nonempty_check`           | Request text cannot be blank                                                         | All 200 nonblank                                                                | Approved   | Pass                                                               |
| `assistance_requests_people_count_check`            | AI people count is null or positive                                                  | 107 null; all others positive                                                   | Approved   | Pass; no unapproved maximum                                        |
| `assistance_requests_priority_pair_check`           | Priority score/reason are both absent or both present, with nonblank reason          | All imported pairs complete/nonblank                                            | Approved   | Pass                                                               |
| `assistance_requests_updated_after_created_check`   | Update time cannot precede creation                                                  | No source violation                                                             | Approved   | Pass                                                               |
| `staff_users_username_normalized_check`             | Username is trimmed, lowercase, and nonempty                                         | No source staff dataset                                                         | Approved   | Pass; application must use the same normalization                  |
| `staff_users_display_name_nonempty_check`           | Display name cannot be blank                                                         | No source staff dataset                                                         | Approved   | Pass                                                               |
| `staff_users_password_hash_nonempty_check`          | Password hash cannot be blank                                                        | No source staff dataset                                                         | Structural | Pass; algorithm verification remains application-side              |
| `staff_users_updated_after_created_check`           | Update time cannot precede creation                                                  | No source staff dataset                                                         | Structural | Pass                                                               |
| `request_status_history_status_changed_check`       | Noninitial event must change status                                                  | Initial import uses null `from_status`                                          | Approved   | Pass; it does not attempt to encode the full transition graph      |
| `request_status_history_terminal_reason_check`      | Rejection/cancellation requires a nonblank reason                                    | Existing imports contain no such initial statuses                               | Approved   | Pass; does not invent reopening permissions                        |
| `center_status_history_status_changed_check`        | Noninitial event must change status                                                  | Initial import uses null prior status                                           | Approved   | Pass                                                               |
| `center_status_history_unavailable_note_check`      | Every transition to a nonactive state requires a note                                | Initial active imports permit null note                                         | Approved   | Pass; matches the documented rule for transitions away from active |
| `request_assignment_history_center_changed_check`   | Previous and new center must differ                                                  | No source reassignment rows                                                     | Approved   | Pass                                                               |
| `request_assignment_history_reason_nonempty_check`  | Reassignment requires a reason                                                       | No source reassignment rows                                                     | Approved   | Pass                                                               |
| `request_priority_overrides_score_changed_check`    | Override must change effective score                                                 | No source override rows                                                         | Approved   | Pass; no numeric bands imposed                                     |
| `request_priority_overrides_reason_nonempty_check`  | Override requires a reason                                                           | No source override rows                                                         | Approved   | Pass                                                               |
| `ai_assessments_provider_nonempty_check`            | Provider provenance cannot be blank                                                  | Import uses documented `legacy_import`                                          | Approved   | Pass                                                               |
| `ai_assessments_people_count_check`                 | Classification count is null or positive                                             | Source values satisfy it                                                        | Approved   | Pass                                                               |
| `ai_assessments_result_shape_check`                 | Classification rows contain need/count only; priority rows contain score/reason only | Two legacy assessment rows per imported request can represent all source values | Approved   | Pass; correctly preserves service independence                     |
| `dataset_import_runs_dataset_name_nonempty_check`   | Dataset key cannot be blank                                                          | Known dataset names nonblank                                                    | Structural | Pass                                                               |
| `dataset_import_runs_sha256_check`                  | Hash is exactly 64 lowercase hex characters                                          | All approved hashes match                                                       | Approved   | Pass                                                               |
| `dataset_import_runs_record_count_check`            | Known record count cannot be negative                                                | Counts 495/200/24                                                               | Structural | Pass                                                               |
| `dataset_import_runs_inserted_count_check`          | Insert count cannot be negative                                                      | Planned counts nonnegative                                                      | Structural | Pass                                                               |
| `dataset_import_runs_updated_count_check`           | Update count cannot be negative                                                      | Initial import uses zero/null                                                   | Structural | Pass                                                               |
| `dataset_import_runs_completed_after_started_check` | Completion cannot precede start                                                      | No source import-run rows                                                       | Structural | Pass                                                               |

The checks intentionally do not establish staff permissions, reopening rights,
priority bands, retention periods, classification corrections, or assignment
rules for delivered requests.

## Deletion safety

### `RESTRICT`

- Centers cannot be deleted while referenced by current requests, center status
  history, or either side of assignment history.
- Staff cannot be deleted while they are the required actor for reassignment or
  priority override rows.
- These actions correctly prevent silent loss of operational identity and audit
  attribution. Normal lifecycle changes should use status/deactivation fields.

### `SET NULL`

- Optional staff references in request and center status histories become null
  only if a staff row is legally deleted.
- The event, actor type, transition, reason, and timestamp survive. Normal staff
  removal should still deactivate rather than delete the account.

### `CASCADE`

- Deleting an assistance request cascades to its status history, assignment
  history, priority overrides, and AI assessments.
- This is consistent with the approved possibility of a controlled privacy
  purge, but it is unsafe as a general application operation.
- Keep the database behavior only if the ordinary runtime cannot delete requests
  and the purge path is separately authorized, audited, and transactionally
  scoped. Otherwise, change these relations to `RESTRICT` and make the future
  retention job explicitly delete dependants in a reviewed transaction.

No center cascade exists, so center deletion cannot erase requests or history.

## Transactional integrity

The schema supports, but does not itself execute, the approved transaction
boundaries:

| Operation             | Required atomic work                                            | Concurrency requirement                                    |
| --------------------- | --------------------------------------------------------------- | ---------------------------------------------------------- |
| Request creation      | Insert request and initial status event                         | Lock/revalidate selected center before insertion           |
| Request status change | Conditional parent update and history insert                    | Lock request or update where status equals expected status |
| Center status change  | Update center/status timestamp and insert history               | Lock center row                                            |
| Reassignment          | Lock request/new center, update current center, insert history  | Recheck new center type/status under the same transaction  |
| Priority override     | Determine current effective score and insert override           | Lock request or serialize latest-override calculation      |
| AI assessment         | Insert immutable assessment and update current request snapshot | One transaction; never overwrite the assessment            |

For center closure versus submission, submission must acquire a row lock that
conflicts with the closure update, then recheck `center_type = aid_center` and
`operational_status = active`. Closure either commits first and submission
rejects the stale center, or submission commits while the center is still active.
An ordinary foreign key alone does not provide this guarantee.

Prisma implementation will require an interactive transaction and, where Prisma
does not expose the needed lock, a narrowly scoped parameterized raw
`SELECT ... FOR SHARE/UPDATE`. No such application code is part of this review.

## Prisma and SQL consistency

The nine tables, eight enums, UUID defaults, columns, nullability, unique indexes,
query indexes, and 12 foreign keys agree between `schema.prisma` and the generated
portion of the SQL.

The 37 `CHECK` constraints are SQL-only. Consequences:

- `prisma validate` does not validate them.
- `prisma generate` does not include them in the client contract.
- `migrate diff --from-empty --to-schema` omits them.
- Introspection may report unsupported database features, but that does not make
  Prisma their lifecycle owner.
- Ordinary PostgreSQL `ALTER TABLE ADD COLUMN` migrations generally preserve
  them, while table replacement or a regenerated baseline can lose them.

Safe maintenance approach:

1. Treat each checked-in migration SQL file as immutable after application.
2. Keep custom checks in the managed migration, not a separate ad-hoc script.
3. Maintain a version-controlled list of expected names and normalized
   definitions.
4. After migration in CI, query `pg_constraint` and fail if a required check is
   missing or differs.
5. Review every future Prisma-generated SQL file for destructive table rebuilds
   and check loss before application.
6. Add or change custom checks only through a new reviewed migration.
7. Never use `db push` as the production migration mechanism.

## Migration SQL safety

Static inspection found:

- no `DROP`, `TRUNCATE`, data `DELETE`, data `UPDATE`, or data `INSERT` statement;
- enum creation before tables and table creation before foreign keys;
- valid ordering of referenced tables;
- approved enum values only;
- 9 tables, 8 enum types, 18 indexes, 12 foreign keys, and 37 checks;
- explicit UUID defaults and `timestamptz(6)` precision;
- no PostGIS, `citext`, or other unapproved extension dependency;
- no guide table;
- no apparent PostgreSQL 16 syntax error by static inspection.

`gen_random_uuid()` is available in PostgreSQL 16 core. The proposal is suitable
for an empty dedicated database after B-01 and B-02 are resolved and the final
managed artifact passes a disposable-database rehearsal. It is not designed to
be rerun against a partially initialized schema because enum/table creation is
not idempotent.

## Required corrections before migration

1. Convert the approved proposal into the real initial Prisma migration under
   `server/prisma/migrations/<timestamp>_initial/migration.sql`; ensure its SQL is
   semantically identical to the reviewed proposal and includes all 37 checks.
2. Add an automated post-migration constraint verification covering names and
   definitions from `pg_constraint`.
3. Rehearse the final managed migration on a disposable empty PostgreSQL 16
   database without granting `CREATEDB` to `malaz_app`; use an administrator-
   provisioned disposable database or CI service database.
4. Before application APIs are introduced, prohibit ordinary request deletion
   and define a separately authorized retention-purge boundary. This does not
   require deciding the retention period now.

After corrections 1–3 pass review, the initial migration can be considered ready
for the empty dedicated MALAZ database. Correction 4 must be in place before any
runtime delete capability is implemented.

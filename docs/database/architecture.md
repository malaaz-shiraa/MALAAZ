# MALAZ database architecture

## Status of this document

This document records the approved architecture now implemented through managed
Prisma migrations. Observed dataset facts remain distinguished from application
rules and future proposals.

## Recommended architecture

Use one PostgreSQL database behind the existing Express modular monolith. Prisma should provide application-level database access and migrations after approval; Zod should validate HTTP and import boundaries. PostgreSQL constraints remain the final integrity layer.

```text
Citizen portal / NGO dashboard
              |
         Express API
              |
    application use cases
       /              \
 Zod contracts     domain rules
       \              /
        Prisma repositories
              |
          PostgreSQL
```

This project does not yet need independently deployed database services, event buses, read replicas, or a separate data warehouse. A modular monolith keeps transactions and debugging understandable while preserving module boundaries.

## Module ownership

| Module      | Owns                                                              | Important boundary                                                                                 |
| ----------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Centers     | `centers`, `center_status_history`                                | Only an authenticated center-status use case changes operational state.                            |
| Requests    | `assistance_requests`, request status/assignment/priority history | Public submission cannot set workflow, audit, priority, AI output, timestamps, or tracking digest. |
| Staff       | `staff_users`                                                     | Password hashes and session/authentication concerns never enter citizen responses.                 |
| Tenancy     | `organizations`, `staff_memberships`, center ownership history    | Ownership is explicit; source text such as `managed_by` never establishes authorization scope.     |
| Sessions    | `staff_sessions`                                                  | Opaque session and CSRF values are stored only as digests; revocation is server-side.              |
| Admin audit | `administrative_audit_logs`                                       | Administrative events are append-only and protected by a PostgreSQL immutability trigger.          |
| AI          | `ai_assessments`                                                  | Assessments are immutable; NGO priority decisions live in a separate append-only table.            |
| Guide       | Canonical `data/source/guide.json`                                | No competition-version guide table; review state remains in online and offline content.            |
| Import      | `dataset_import_runs`                                             | Source files are read-only and imports are hash-addressed and auditable.                           |
| Idempotency | `idempotency_records`                                             | A versioned digest binds one client key and payload to one request; raw keys are never persisted.  |

## Validation layers

1. **Source integrity:** calculate and compare SHA-256 hashes before and after import.
2. **Zod import schemas:** validate top-level shape, every record, observed categorical values, timestamps, coordinates, and cross-file references before database writes.
3. **Application rules:** enforce valid status transitions, authorization, active-center assignment, and human-override behavior.
4. **Database constraints:** enforce keys, nullability, uniqueness, foreign keys, ranges, and selected categorical vocabularies.
5. **Response mapping:** expose only purpose-specific fields. Database rows must never be serialized directly to citizens.

Zod improves error messages but is not a substitute for database constraints; concurrent requests can pass application validation simultaneously.

## Identifier strategy

Use internal UUID primary keys for application entities and retain supplied identifiers in nullable, unique `source_id` columns.

- Internal IDs are stable and do not inherit the limited widths of `ctr_001` and `req_0001`.
- `source_id` makes imports traceable and idempotent.
- Imported records require `source_id`; records created later by the application may leave it null.
- Foreign keys use internal UUIDs. Import code resolves source references before insertion.

This is approved. Center names are display values only and must never identify or join records.

## Transaction boundaries

- Creating a citizen request, its tracking digest, immutable AI assessments, initial status-history row, and idempotency record must be one serializable transaction.
- Changing request status and inserting history must be one transaction.
- Changing center status and inserting history must be one transaction.
- Reassigning a request and inserting assignment history must be one authorized transaction.
- Changing center ownership, inserting ownership history, and appending the administrative audit event must be one serializable transaction.
- Recording a priority override inserts an immutable override row; it never updates the original AI assessment.
- Recording an AI assessment and updating the request’s current recommendation snapshot must be one transaction.
- Each dataset import should validate completely before writes and perform its database changes in a transaction. Centers must be imported before requests.

## Time handling

Use PostgreSQL `timestamptz` and UTC at persistence/API boundaries. The dashboard may present Africa/Cairo local time. Never store a local wall-clock time without its offset.

## Deletion and audit posture

Normal API operations should not hard-delete centers, requests, staff, or history. Lifecycle fields model operational state. A separately authorized retention job may purge a request and its dependent history/assessments after the approved retention period.

Idempotency records are operational replay metadata. They remain for 90 days,
then an explicit maintenance command may delete only those records. Deleting an
idempotency record never deletes its request or audit history. The deterministic
tracking digest collision guard prevents a late retry from creating a duplicate
after replay metadata expires.

## Extensions and deployment assumptions

- UUIDs can be generated by the application or PostgreSQL. If database-generated, use `gen_random_uuid()` and ensure the supported PostgreSQL version provides it.
- PostGIS is not required for the current design because nearest-center calculation occurs on the client and only 495 public locations exist.
- `citext` is not required. Store a normalized lowercase staff username with a normal unique constraint.
- Connection credentials must come from environment/secret management, never source control.

## Security boundaries

- Citizen GPS coordinates are not database fields and must be rejected by request-input schemas.
- Public tracking lookup uses an HMAC digest, not a queryable raw code.
- HMAC secrets live in managed environment/secret storage and are versioned independently from tracking-code formats.
- Request text is sensitive operational data and must be redacted from routine logs.
- Staff password hashes are write-only from the perspective of response DTOs.
- AI provider payloads must not duplicate request text unless an approved provider/audit policy explicitly requires it.
- Database roles should follow least privilege in deployment; the application role should not own the database.

### Prisma toolchain residual risk

Prisma `7.10.1` currently brings `effect@3.20.0` through the development-time
`prisma -> @prisma/config` chain. That Effect version is covered by
`GHSA-7589-6fvf-x4pw` / `CVE-2026-121707`, a regular-expression denial-of-service
issue in multi-string `Schema.TemplateLiteral` decoding. MALAZ does not use that
API, and Prisma configuration is static, developer-controlled input rather than
an application request surface. No dependency override or Prisma downgrade is
approved. Keep Prisma CLI tooling outside the public runtime path, never execute
it with citizen-controlled configuration, and upgrade the aligned Prisma 7
packages when an official patched release is available.

## Explicitly deferred

- Request workflow permissions by staff role, including reassignment eligibility and reopening.
- Center creation and deletion UI; this milestone manages ownership of existing centers only.
- Automatic or inferred organization ownership; all current source centers remain unassigned.
- Geospatial/PostGIS queries.
- Analytics warehouse or event streaming.

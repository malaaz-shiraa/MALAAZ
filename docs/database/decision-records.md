# MALAZ architecture decision record

## Status

Accepted and reflected in the managed PostgreSQL/Prisma implementation. Entries
that describe unresolved policy remain proposals until separately approved.

## Decisions

### ADR-001: Internal identity and source identity

- Use UUID primary keys for database entities.
- Preserve supplied center/request IDs in unique `source_id` columns.
- Foreign keys reference UUIDs.
- Center names are display data and never identifiers.

Reason: source formats have fixed widths and names are demonstrably non-unique. Separate identities preserve traceability without coupling production relationships to files.

### ADR-002: Request workflow

Use `new`, `in_review`, `delivered`, `rejected`, and `cancelled`. Valid normal transitions are:

- `new` -> `in_review`, `rejected`, or `cancelled`
- `in_review` -> `delivered`, `rejected`, or `cancelled`

`delivered`, `rejected`, and `cancelled` are terminal. Reopening is privileged, explicit, and audited.

### ADR-003: Center workflow and assignment eligibility

Use `active`, `temporarily_closed`, `damaged`, and `permanently_unavailable`. Only active aid centers accept new assignments. The backend validates and transactionally rechecks existence, type, and status before accepting a request.

Existing requests are never silently reassigned.

### ADR-004: Explicit request reassignment

NGO staff may explicitly reassign a request. The current request center and an immutable `request_assignment_history` row change in one transaction. History records request, previous/new centers, actor, reason, and timestamp. The new center must pass current assignment eligibility checks.

### ADR-005: Priority provenance and overrides

AI assessments are immutable. NGO priority changes are append-only `request_priority_overrides` rows recording previous/new score, actor, reason, and time. No 0–100 constraint is assumed; imported scores are preserved exactly.

### ADR-006: Public tracking codes

New codes use a MALAZ prefix and 12 cryptographically random Crockford Base32 characters. Store only a unique HMAC-SHA-256 digest, format version, and HMAC-key version. Legacy codes remain unchanged in source files and are digested during import.

HMAC keys live in secret management, are environment-specific, and rotate by version. Old lookup keys remain available until dependent requests expire because raw codes are intentionally unavailable for re-HMACing.

### ADR-007: Guide content remains file-backed

`data/source/guide.json` is canonical for the competition version. There is no guide table or editing API. The application validates the file, preserves source order and `review_status`, labels pending articles online and offline, and versions caches from the content hash. Database-backed editing is future scope.

### ADR-008: Nullable people count and time

Unknown `people_count` is SQL null, never zero. Present values are positive integers. Persist instants as UTC `timestamptz` and preserve audited source timestamps.

### ADR-009: Request governorate

Current governorate is derived from the current assigned center. Imported request governorate is preserved separately as nullable `source_governorate` for provenance and does not change on reassignment. New requests do not duplicate derived governorate.

### ADR-010: Idempotent citizen submission

Use a dedicated one-to-one `idempotency_records` table. A UUID v4 client key is
HMAC-digested with a versioned idempotency secret and bound to a canonical
payload fingerprint. The tracking code is deterministically derived from that
key with a separate versioned HMAC secret, so a lost response can be replayed
without storing the raw key or code. The request, initial audit history, AI
assessments, tracking digest, and idempotency record commit in one serializable
transaction. Exact replay lasts 30 days, records are retained 90 days, and the
future offline queue expires after 7 days.

## Consequences

- The proposed base schema has no `guide_articles` table.
- Reassignment and priority decisions add two immutable audit entities.
- Effective priority requires the latest override, falling back to the current AI recommendation.
- Assignment operations must coordinate with concurrent center closure using row locking or an equivalent serializable guarantee.
- Public lookup depends on reliable HMAC secret-version management.
- Classification/people-count manual correction remains a separate unresolved design question.

## Remaining approvals

- Staff authorization levels for rejection, cancellation, reopening, and reassignment by request state.
- Numeric priority bounds and operational bands.
- Manual classification/people-count correction model.
- Tracking-code expiry and compromised-key response.
- Retention and backup-deletion periods.
- Future guide/category editorial ordering.

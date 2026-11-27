# Database relationships

## Entity relationship diagram

```mermaid
erDiagram
    CENTERS ||--o{ ASSISTANCE_REQUESTS : "current assignment"
    CENTERS ||--o{ CENTER_STATUS_HISTORY : "has status events"
    CENTERS ||--o{ REQUEST_ASSIGNMENT_HISTORY : "previous center"
    CENTERS ||--o{ REQUEST_ASSIGNMENT_HISTORY : "new center"
    ASSISTANCE_REQUESTS ||--o{ REQUEST_STATUS_HISTORY : "has status events"
    ASSISTANCE_REQUESTS ||--o{ REQUEST_ASSIGNMENT_HISTORY : "has reassignments"
    ASSISTANCE_REQUESTS ||--o{ REQUEST_PRIORITY_OVERRIDES : "has priority decisions"
    ASSISTANCE_REQUESTS ||--o{ AI_ASSESSMENTS : "receives recommendations"
    ASSISTANCE_REQUESTS ||--o| IDEMPOTENCY_RECORDS : "has submission identity"
    STAFF_USERS o|--o{ REQUEST_STATUS_HISTORY : "changes status"
    STAFF_USERS o|--o{ CENTER_STATUS_HISTORY : "changes center status"
    STAFF_USERS ||--o{ REQUEST_ASSIGNMENT_HISTORY : "authorizes"
    STAFF_USERS ||--o{ REQUEST_PRIORITY_OVERRIDES : "authorizes"

    CENTERS {
        uuid id PK
        text source_id UK
        text name
        text center_type
        decimal latitude
        decimal longitude
        text operational_status
    }

    ASSISTANCE_REQUESTS {
        uuid id PK
        text source_id UK
        uuid center_id FK
        bytea tracking_code_digest UK
        smallint tracking_hmac_key_version
        text request_text
        text source_governorate
        text status
        int ai_priority_score
    }

    STAFF_USERS {
        uuid id PK
        text username_normalized UK
        text password_hash
        boolean is_active
    }

    REQUEST_STATUS_HISTORY {
        uuid id PK
        uuid request_id FK
        uuid changed_by_staff_id FK
        text from_status
        text to_status
        timestamptz created_at
    }

    CENTER_STATUS_HISTORY {
        uuid id PK
        uuid center_id FK
        uuid changed_by_staff_id FK
        text from_status
        text to_status
        timestamptz created_at
    }

    REQUEST_ASSIGNMENT_HISTORY {
        uuid id PK
        uuid request_id FK
        uuid previous_center_id FK
        uuid new_center_id FK
        uuid staff_user_id FK
        text reason
        timestamptz created_at
    }

    REQUEST_PRIORITY_OVERRIDES {
        uuid id PK
        uuid request_id FK
        uuid staff_user_id FK
        int previous_score
        int new_score
        text reason
        timestamptz created_at
    }

    AI_ASSESSMENTS {
        uuid id PK
        uuid request_id FK
        text assessment_kind
        text provider
        text provider_mode
        timestamptz created_at
    }

    DATASET_IMPORT_RUNS {
        uuid id PK
        text dataset_name
        text sha256
        text status
    }

    IDEMPOTENCY_RECORDS {
        uuid id PK
        bytea key_digest UK
        smallint key_version
        bytea payload_fingerprint
        smallint tracking_derivation_key_version
        uuid request_id FK,UK
        timestamptz created_at
        timestamptz expires_at
    }
```

The guide is intentionally absent: `guide.json` remains canonical for the competition version and is not imported into a guide table.

## Cardinality and deletion behavior

| Parent             | Child                                        | Cardinality                      | Recommended delete behavior                                                 |
| ------------------ | -------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------- |
| Center             | Assistance request                           | One-to-many                      | `RESTRICT`; current and historical assignments must remain resolvable.      |
| Center             | Center status history                        | One-to-many                      | `RESTRICT` during normal operations.                                        |
| Center             | Request assignment history                   | One-to-many in both center roles | `RESTRICT`; never erase reassignment evidence.                              |
| Assistance request | Status, assignment, priority, and AI records | One-to-many                      | An approved retention purge may cascade in one controlled transaction.      |
| Assistance request | Idempotency record                           | One-to-zero-or-one               | `RESTRICT`; cleanup deletes the child only and never deletes the request.   |
| Staff user         | Status-history actor                         | One-to-many, optional on child   | `SET NULL` only if staff deletion is legally required; normally deactivate. |
| Staff user         | Assignment/priority actor                    | One-to-many, required on child   | `RESTRICT`; these NGO-authorized decisions require an attributable actor.   |

## Assignment and reassignment

Initial creation must validate that the selected center:

1. Exists.
2. Has `center_type = 'aid_center'`.
3. Has `operational_status = 'active'`.
4. Remains eligible until request insertion commits.

The transaction obtains a shared lock on the center row (or an equivalent serializable/locking guarantee), validates it, and inserts the request. Center closure obtains a conflicting update lock. Therefore either submission commits against an active center before closure, or closure commits first and submission fails cleanly; no stale interleaving is accepted.

Reassignment is an explicit authenticated command. In one transaction it:

1. Locks the request and proposed new center.
2. Revalidates the new center using the same eligibility rules.
3. Verifies the new center differs from the current center.
4. Updates `assistance_requests.center_id`.
5. Inserts `request_assignment_history` with both centers, staff actor, reason, and time.

No closure job or status transition silently reassigns requests.

## Status-history consistency

The current parent status is a query snapshot and history is the audit log. Both change in one transaction. The invariant is:

```text
parent.status == most recent history.to_status
```

Use a conditional update on the expected current state or a row lock so concurrent staff actions cannot create conflicting transitions.

## Priority relationship

AI assessments are immutable. `assistance_requests.ai_priority_score` is the current recommendation snapshot for efficient reads; its originating immutable assessment remains available.

Priority overrides are append-only. Effective score is:

```text
latest request_priority_overrides.new_score, if present
otherwise assistance_requests.ai_priority_score
```

Each override records the effective previous score, new score, staff actor, reason, and time. It never updates an AI assessment.

## Governorate rule

For current application behavior, governorate is derived by joining the request’s current assigned center. The audited request field is preserved only as nullable `source_governorate` on imported rows. It is provenance, not current routing data, and does not change on reassignment.

## Source mapping

| Source relationship/value            | Database representation                                                                             |
| ------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `requests.center_id` -> `centers.id` | Resolve `centers.source_id`, then store the center UUID.                                            |
| Center/request IDs                   | Preserve in unique `source_id`; internal UUID remains PK.                                           |
| Center names                         | Display only; never keys or joins.                                                                  |
| Request governorate                  | Preserve in `source_governorate`; derive current governorate from center.                           |
| Legacy tracking code                 | Normalize in memory, HMAC with a versioned secret, store digest and versions; never store raw code. |
| Guide article                        | Remains in canonical `guide.json`; no database relationship.                                        |

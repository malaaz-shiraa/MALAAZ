# Proposed business rules

## Rule status

The source datasets demonstrate values, not workflows. Milestone 2.1 approves the request and center states/transitions documented below; remaining policy questions are listed at the end.

## Request lifecycle

### Observed states

- `new`
- `in_review`
- `delivered`

### Approved additional states

- `rejected`: the NGO determines the request is invalid, duplicate, unsafe, or outside scope.
- `cancelled`: the requester or an authorized staff workflow cancels before delivery.

These states are operationally useful because forcing every non-fulfilled request into `delivered` would corrupt reporting. However, citizen cancellation is not safe to expose using only an enumerable tracking code. Initially, cancellation should be staff-only or deferred until a stronger possession token/workflow exists.

### Approved transitions

```mermaid
stateDiagram-v2
    [*] --> new
    new --> in_review
    new --> rejected
    new --> cancelled
    in_review --> delivered
    in_review --> rejected
    in_review --> cancelled
    delivered --> [*]
    rejected --> [*]
    cancelled --> [*]
```

Recommendations:

- Terminal states are `delivered`, `rejected`, and `cancelled`.
- Do not permit arbitrary backward transitions in the initial version.
- Reopening a terminal request, if later required, must be an explicit privileged action with a reason and history event.
- Require a reason for `rejected` and `cancelled`.
- A request transition and its history row are atomic.

## Center lifecycle

### Observed state

- `active` for all 495 source records.

### Approved application states

- `active`: accepts new request assignments.
- `temporarily_closed`: unavailable now but expected to reopen.
- `damaged`: unavailable due to damage and awaiting assessment/repair.
- `permanently_unavailable`: retired and not expected to reopen.

The last three are proposed, not observed in the source.

### Approved transitions

```mermaid
stateDiagram-v2
    [*] --> active
    active --> temporarily_closed
    temporarily_closed --> active
    active --> damaged
    temporarily_closed --> damaged
    damaged --> active
    damaged --> temporarily_closed
    active --> permanently_unavailable
    temporarily_closed --> permanently_unavailable
    damaged --> permanently_unavailable
    permanently_unavailable --> [*]
```

Recommendations:

- `permanently_unavailable` is terminal except for a separately authorized data-correction operation.
- Require `status_note` for every transition away from `active`, especially `damaged` and `permanently_unavailable`.
- Retain the center record and history; never delete it merely because it closes.

## Center closure behavior

### New requests

- The client filters cached/public data to active aid centers and calculates distance locally.
- The backend rechecks that the submitted `center_id` is still an active aid center.
- If it is unavailable, reject submission with a conflict-style response and an updated safe center list or retry instruction.
- Do not accept the stale assignment and do not calculate from citizen coordinates on the server.

### Existing `new` requests

- Keep the existing assignment.
- Flag the closed-center condition in the NGO dashboard.
- Require an explicit staff decision. Never reassign silently.

### Existing `in_review` requests

- Keep the assignment and workflow state.
- Show a high-visibility operational warning.
- Staff decide whether fulfillment can continue, the request must be rejected/cancelled, or the approved explicit reassignment workflow is used.

### Delivered requests

- No assignment change is needed; historical center identity must remain available.

### Explicit reassignment

- Only authenticated NGO staff may reassign.
- The new center must pass the same active-aid-center validation as a new submission.
- The request row and new center are locked during the transaction.
- Updating `center_id` and inserting `request_assignment_history` are atomic.
- History records previous center, new center, staff actor, reason, and timestamp.
- Closure itself never triggers reassignment.

## Priority recommendations and overrides

- The only observed score range is 5–86. Do not impose a 0–100 constraint from that evidence.
- Store the current AI recommendation in `ai_priority_score` and `ai_priority_reason`.
- Store every service result in immutable `ai_assessments` with provider/version/mock metadata.
- Store each staff decision as an immutable `request_priority_overrides` row containing request, actor, previous score, new score, reason, and timestamp.
- Never replace, edit, or delete the original recommendation when staff override it.
- Dashboard effective priority is the latest override score, otherwise the AI recommendation, and must label the origin.
- A manual override requires a reason.
- The valid numeric range and operational bands remain unresolved and must be approved before a database check is added.

Whether classification and people-count corrections need their own audited override mechanism remains unresolved; they must not reuse the priority-override table.

## People count

- SQL null means unknown/not available; do not encode unknown as 0.
- If present, the value must be a positive integer.
- The API should render null as “unknown” in Arabic rather than implying zero people.
- The approved priority override design does not define people-count correction; any future correction must remain separate from the AI recommendation.
- A maximum plausible value requires business approval; the observed maximum of 50 is not necessarily a domain maximum.

Whether “not stated,” “classification unable to infer,” and “staff confirmed unknown” need separate reason codes remains unresolved.

## Tracking codes

### Proposed format

Use a human-readable code such as:

```text
MZ-7K9D-4Q2H-X8PM
```

Generate 12 Crockford Base32 characters from cryptographically secure randomness, grouped for readability. Twelve Base32 characters provide about 60 bits of entropy. Exclude ambiguous characters and normalize case/separators on input.

### Storage

- Show the raw code once after successful submission.
- Store an HMAC-SHA-256 digest using a dedicated server secret, `tracking_code_version`, and `tracking_hmac_key_version`.
- Apply a unique constraint to the digest and retry generation on the extremely unlikely collision.
- Before issuing a new code, compute lookup candidates under retained keys so a raw code is not reused across key versions.
- Import legacy `MZ-####` codes under a legacy version using the same HMAC lookup mechanism.
- Never log raw codes or include them in analytics URLs.

HMAC is important for legacy four-digit codes: an ordinary unsalted hash could be reversed by enumerating the small namespace if the database leaked.

### HMAC secret management and rotation

- Keep keys in deployment secret management, never `.env.example`, source control, logs, or the database.
- Give every key an immutable version; new codes use the current key version.
- Because raw codes are not stored, old digests cannot be re-HMACed during routine rotation. Retain prior lookup keys until their requests expire.
- At lookup, normalize the supplied code, compute candidate digests with the small set of active lookup keys, and query those digests without logging the code.
- Remove an old key only after all rows using its version have expired or been invalidated.
- A suspected key compromise requires an incident decision: invalidate affected lookups and issue replacement access where possible. Merely adding a new key does not protect existing digests.
- Separate keys by environment and restrict secret access to the API runtime.

### Public lookup controls

- Apply rate limits by IP/network signals and global abuse limits.
- Return the same generic response shape/timing for unknown and unauthorized-looking codes where practical.
- Return only public status, safe center display information, and approved timestamps.
- Do not return request text, internal notes, priority reasons, AI metadata, staff identities, or history.
- Consider short-lived abuse lockouts without permanently blocking disaster-area networks.

## Guide articles online and offline

- `data/source/guide.json` is canonical for the competition version; no guide database table or editing API is introduced.
- Validate the complete file at build/startup and preserve `review_status`, sources, arrays, and source order.
- Approved articles may be shown normally.
- Pending articles are shown with an explicit persistent “pending expert review” label, matching the approved competition behavior.
- The service worker must cache review status and source attribution with content.
- Use the validated guide file hash (or a manifest version derived from it) as the cache/version identifier.
- Offline clients may retain an older article, so display its content update timestamp and review label.
- Emergency numbers and the fictional `23202` label must remain distinguishable.
- Preserve source-array order; authoritative future editorial/category ordering remains unresolved.
- Database-backed authoring is future scope.

## Data retention proposal

Request text may contain volunteered personal or medical information even though MALAZ does not ask for identity.

Recommended starting policy, subject to NGO/legal approval:

- Keep active request text while the request is operational.
- Delete or irreversibly redact request text 90 days after a terminal state.
- Retain non-identifying operational aggregates longer.
- Purge associated AI input fingerprints/assessment details on the same schedule unless a shorter provider policy applies.
- Retain minimal status audit metadata only if an approved accountability requirement justifies it; otherwise purge it with the request.
- Provide an emergency/demo-environment purge procedure after demonstrations.
- Never copy request text into normal logs, error trackers, analytics, or import error output.
- Restrict full request text to authenticated staff with a demonstrated operational need.

The 90-day period is a recommendation, not an established legal requirement. The NGO must approve the final period, legal basis, access roles, backup expiration, and deletion procedure.

## Concurrency rules

- Status changes use a conditional update such as “update where current status equals expected status.”
- Request creation locks or otherwise serializes against the selected center row, then rechecks existence, aid-center type, and active status before insert. Center closure uses a conflicting update lock.
- Reassignment applies the same locked validation to the new center and locks the request before updating it.
- Citizen submission requires a client-generated UUID v4 idempotency key. Store
  only its versioned HMAC-SHA-256 digest and a payload fingerprint; never store
  the raw key.
- An identical retry may replay the original public result for 30 days. The same
  key with a different center or text is rejected. Idempotency metadata is kept
  for 90 days and removed only by an explicit cleanup job.
- The future browser offline queue expires pending entries after 7 days. That
  client rule does not shorten the server's 30-day retry window.
- Request creation, initial history, AI assessments, tracking digest, and the
  idempotency record commit atomically at serializable isolation.

## Public launch rules (v1.2.0, approved 4 Dec 2026)

Migration `20261204130000_public_launch_safety` adds these rules. It changes
flags and constraints only; it deletes and rewrites no data.

### Demonstration centers

- `centers.is_demonstration` marks synthetic records. At migration time it
  was set on the 12 baseline aid centers (`source = 'manual'`,
  `managed_by = 'ملاذ'`, type `aid_center`). The importer sets it the same
  way (`center-classification.js`).
- Demonstration centers are never public (list, detail, statistics), never
  offered to citizens, never accepted as a request center, reassignment
  target or donation earmark, and can't be edited. Staff still see them,
  labelled, so existing requests and their history stay readable.

### Published phone numbers

- `centers.phone_public` (default `true`) decides whether `phone_raw` is
  published. `phone_raw` is never altered.
- At migration time it was set to `false` on the 29 OSM records whose every
  number is an Egyptian mobile number (`01[0125]` + 8 digits, with optional
  `+20`/`0020`), because these may be personal phones. Records that mix a
  landline with a mobile number stay public (12 records; review pending).
- Platform administrators can publish or hide a number per center.

### Requests pending triage

- When no verified aid center is available, a citizen may submit without a
  center. `assistance_requests.center_id` is then `NULL`.
- CHECK `assistance_requests_center_required_check`: a request without a
  center may only be `new`, `rejected` or `cancelled`. It can't be accepted
  (`in_review`) or delivered until a platform administrator routes it to a
  center with an explicit, reasoned reassignment.
- Assignment history records `previous_center_id = NULL` for that first
  routing. Tracking codes and history are preserved throughout.
- Only platform administrators see these requests (organization scope is
  derived from the center). Reopening a rejected or cancelled request
  without a center returns it to `new`.

### Center records

- Platform administrators create and edit centers (`POST` and
  `PATCH /admin/centers`). Each change is one serializable transaction with
  an optimistic version check, and it writes `center_created` or
  `center_updated` to the immutable administrative audit log (phone numbers
  are never copied into the audit).
- A center's type is locked once requests or donations reference it.
- Activation and deactivation go through the existing status endpoint and
  `center_status_history`.

## Decisions still requiring approval

1. Which staff permissions authorize cancellation, rejection, and privileged reopening.
2. Which request statuses may be reassigned and whether delivered requests are excluded.
3. Priority numeric bounds and operational bands.
4. Whether classification/people-count fields can be manually corrected and how those changes are audited.
5. Meaning of null people count and whether reason codes are needed.
6. Tracking-code expiry and compromised-key response policy.
7. Future guide/category ordering beyond source-array order.
8. Request retention period and backup-deletion schedule.

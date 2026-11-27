# MALAZ API v1 contract

Base path: `/api/v1`. JSON responses use `{ "success": true, "data": ... }`.
Lists also include `meta`. Errors use:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request input",
    "details": {}
  }
}
```

Validation details never contain request text, tracking codes, credentials, or
database values. Times are ISO 8601 UTC strings. IDs in API paths are internal
UUIDs; source dataset IDs are not public API identifiers.

## Public centers

### `GET /centers`

Query parameters:

| Name               | Type        | Rules                                                                |
| ------------------ | ----------- | -------------------------------------------------------------------- |
| `page`             | integer     | Default 1; minimum 1                                                 |
| `pageSize`         | integer     | Default 25; 1–100                                                    |
| `search`           | string      | Case-insensitive name/city search; maximum 100 characters            |
| `governorate`      | string      | Exact match                                                          |
| `city`             | string      | Exact match                                                          |
| `type`             | enum        | `aid_center`, `hospital`, `clinic`, `water_point`                    |
| `status`           | enum        | `active`, `temporarily_closed`, `damaged`, `permanently_unavailable` |
| `minLat`, `maxLat` | number pair | Latitude bounds; both required together                              |
| `minLng`, `maxLng` | number pair | Longitude bounds; both required together                             |

Response items contain `id`, `name`, `type`, `location`, `phone`, `managedBy`,
`operationalStatus`, `statusNote`, and `statusUpdatedAt`.

### `GET /centers/:id`

Returns the same center DTO. Invalid UUIDs return 400; missing centers return 404.

## Public request submission

### `POST /requests`

Rate limit: 5 attempts per minute per source IP in the single-process demo.
Every submission also requires an `Idempotency-Key` header containing a UUID v4.
The client creates one key for a logical submission and reuses that exact key
for every retry; it must create a new key for a new citizen request.
The strict request body contains exactly:

```json
{
  "center_id": "active-aid-center-uuid",
  "text": "نحتاج إلى مياه شرب لخمسة أشخاص"
}
```

Names, phone numbers, GPS coordinates, citizen-selected classifications, and
client-supplied workflow or priority values are rejected. The browser may use
GPS locally to choose a center, but sends only the center UUID and Arabic request
text. Text is required and limited to 5,000 characters.

The server revalidates that the center is an active aid center. It runs separate
deterministic mock classification and priority providers, then creates the
request, initial `new` status history, and two immutable AI assessment rows in
one serializable transaction. Mock provenance is explicit; recommendations do
not represent an NGO decision.

The first successful response is `201` with `Idempotency-Replayed: false`:

```json
{
  "success": true,
  "data": {
    "tracking_code": "MZ-7K9D-4Q2H-X8PM",
    "status": "new",
    "created_at": "2026-11-27T00:00:00.000Z"
  }
}
```

An exact retry within 30 days returns `200`, `Idempotency-Replayed: true`, and
the same public response (including the same tracking code). Reusing a key with
a different center or request text returns `IDEMPOTENCY_PAYLOAD_MISMATCH` (409).
Retries after the 30-day retry window return `IDEMPOTENCY_RETRY_EXPIRED` (409).

The raw code is deterministically derived from the idempotency key using a
dedicated HMAC secret, returned to the citizen, and never stored. It is not
derived from request text. New codes use format version 2 (12 Crockford Base32
characters); imported `MZ-####` codes remain version 1. The lookup HMAC,
idempotency-key HMAC, and tracking-derivation HMAC are separate key domains.

Possible public errors include `VALIDATION_ERROR` (400),
`CENTER_NOT_ELIGIBLE` (409), `RATE_LIMITED` (429), and
`TRACKING_UNAVAILABLE`, `IDEMPOTENCY_KEY_UNAVAILABLE`, or
`TRACKING_DERIVATION_KEY_UNAVAILABLE` (503). Clients may retry transport errors,
429, and 5xx responses with the same key. Validation errors, payload mismatch,
and expired-key errors require citizen action and must not be retried blindly.
An exhausted database serialization retry returns
`IDEMPOTENCY_CONCURRENCY_FAILED` (503).

## NGO request API

All `/requests` endpoints require a trusted staff context. No login/session
contract or staff bootstrap policy has been approved, so the production default
authenticator creates no context and these routes return 401. HTTP headers or
body fields cannot self-assert staff identity. A future authentication component
must populate the server-side context and must not alter these DTO contracts.

Protected request reads are therefore unavailable through the default runtime
until authentication is connected. Mutations additionally pass through an
isolated authorization-policy hook that defaults to deny with
`AUTHORIZATION_POLICY_UNCONFIGURED`. Their transactional domain logic is
implemented and tested, but no mutation is operational until both authentication
and an approved authorization policy are wired.

The list DTO intentionally excludes request text. The protected detail DTO adds
`requestText`, `priorityReason`, and `sourceGovernorate`. Neither DTO exposes
tracking digests, tracking/key versions, source IDs, staff identities, AI
provider internals, or audit rows.

### `GET /requests`

| Query                      | Type         | Rules                                                                                                |
| -------------------------- | ------------ | ---------------------------------------------------------------------------------------------------- |
| `page`, `pageSize`         | integer      | Defaults 1/25; maximum page size 100                                                                 |
| `status`                   | enum         | `new`, `in_review`, `delivered`, `rejected`, `cancelled`                                             |
| `needType`                 | enum         | `food`, `medical`, `water`, `shelter`, `other`                                                       |
| `centerId`                 | UUID         | Current assigned center                                                                              |
| `createdFrom`, `createdTo` | ISO datetime | Inclusive; from must not exceed to                                                                   |
| `prioritySort`             | enum         | `asc` or `desc`; sorts effective priority (latest override, otherwise AI recommendation), nulls last |

### `GET /requests/:id`

Returns the protected request-detail DTO.

### `PATCH /requests/:id/status`

```json
{ "status": "in_review", "reason": "Optional operational note" }
```

The general route accepts only `in_review` and `delivered`. Approved transitions
are enforced atomically and a status-history row is appended once the unresolved
staff authorization policy is supplied.

### `POST /requests/:id/reject`

### `POST /requests/:id/cancel`

Both require `{ "reason": "..." }` and append status history in the same
transaction as the request update. They are not operational under the default
deny authorization policy.

### `POST /requests/:id/reopen`

Requires a privileged trusted context and a reason. It currently returns
`REOPEN_POLICY_UNRESOLVED` without writing because the target state and staff
permission policy are not approved.

### `POST /requests/:id/reassign`

```json
{ "centerId": "uuid", "reason": "..." }
```

The implementation transactionally validates an active aid center, conditionally
updates the request, and appends assignment history. The production policy
boundary currently denies execution because eligible request states and staff
permissions remain unresolved.

### `POST /requests/:id/priority-overrides`

```json
{ "score": 42, "reason": "..." }
```

Once authorized, appends an override without modifying AI assessments. Only
PostgreSQL integer limits are validated; no operational score range or priority
bands are assumed. The default runtime denies this mutation until its staff
permission policy is approved.

## Public tracking

### `POST /tracking/lookup`

```json
{ "trackingCode": "MZ-1234" }
```

Input is normalized without logging and rate-limited per process/IP. The current
contract supports imported legacy format version 1 and new Crockford Base32
format version 2 with HMAC key version 1.
Successful responses contain only status, update time, and safe center display
information. They never contain request text, priority/AI data, staff identity,
history, a tracking digest, or HMAC metadata.

The current in-memory limiter is suitable for the single-process competition
demo. A shared limiter is required before multi-instance deployment. A retained
key configuration contract and key-removal/expiry policy remain unapproved; the
service therefore does not invent additional key environment variables.

Tracking lookup is limited to 10 attempts per minute per source IP in the
single-process demo.

## Public emergency guide

### `GET /guide`

Returns all 24 validated canonical articles in original source-array order.
Optional exact filters are `category` and `reviewStatus`. Each DTO contains:

- `id`, `category`, `icon`, `title`, and `summary`;
- ordered `steps` and `warnings` arrays;
- `source`, `sourceUrl`, `reviewStatus`, and `updatedAt`.

### `GET /guide/:id`

Returns one article or 404. Content remains file-backed; no guide database table
is used. Clients must display a persistent expert-review warning whenever
`reviewStatus` is `pending_expert_review`, and must preserve source attribution.

## Status codes

- `200`: successful read or mutation
- `201`: priority override created
- `400`: invalid input
- `401`: trusted staff context missing
- `403`: active/privileged staff requirement failed
- `404`: resource or tracking code not found
- `409`: invalid transition, concurrency conflict, or ineligible center
- `429`: tracking rate limit exceeded
- `503`: required authorization/reopening/reassignment policy or tracking key unavailable

## Remaining security policy decisions

- Password hashing parameters, login/session/token format, expiry, revocation,
  CSRF posture, and staff provisioning.
- Permission levels for reject, cancel, reopen, reassign, and priority override.
- Which request states permit reassignment, especially delivered requests.
- Reopening target state and authorization.
- Retained HMAC-key configuration, lookup expiry, and compromised-key response.
- Distributed rate limiting for more than one API process.

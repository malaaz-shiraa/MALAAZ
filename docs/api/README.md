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
`source`, `operationalStatus`, `statusNote`, and `statusUpdatedAt`.

Public-launch rules (migration `20261204130000_public_launch_safety`):

- **Demonstration centers are never public.** Rows with
  `centers.is_demonstration = true` (the 12 synthetic aid centers of the
  baseline) are excluded from this list, from `GET /centers/:id` (404), from
  public statistics and from every citizen routing path.
- **Unpublished phones.** When `centers.phone_public = false`, `phone` is
  `null`. The number stays stored in `phone_raw` and is visible to platform
  administrators. The 29 OSM records whose numbers are all Egyptian mobile
  numbers were set this way at migration time.
- `source` (`osm`, `staff`, …) lets the client credit OpenStreetMap (ODbL)
  on records that come from it.

### `GET /centers/:id`

Returns the same center DTO. Invalid UUIDs return 400; missing and
demonstration centers return 404.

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

`center_id` may be `null` when no verified aid center is available. The
request is then **pending triage**: it is stored without a center
(`assistance_requests.center_id IS NULL`), only platform administrators see it,
and they route it with `POST /requests/:id/reassign`. The citizen is told this
before and after submitting. A request without a center can be `new`,
`rejected` or `cancelled` only (database CHECK
`assistance_requests_center_required_check`); accepting or delivering it first
needs a center (`409 CENTER_ASSIGNMENT_REQUIRED`).

When `center_id` is set, the server revalidates that it is an active,
non-demonstration aid center. It assesses
the text once, before the transaction, with the configured AI provider (local
deterministic rules by default; see `docs/ai/integration.md`). Then it creates
the request, initial `new` status history, and two immutable AI assessment rows
in one serializable transaction. Provenance is explicit; recommendations do
not represent an NGO decision.

The first successful response is `201` with `Idempotency-Replayed: false`:

```json
{
  "success": true,
  "data": {
    "tracking_code": "MZ-7K9D-4Q2H-X8PM",
    "status": "new",
    "created_at": "2026-11-27T00:00:00.000Z",
    "urgent": false,
    "pending_triage": false
  }
}
```

`pending_triage` is `true` when the request was submitted without a center.

`urgent` is the AI's advisory urgency flag. When it is `true`, the citizen app
reminds the citizen to call the ambulance (123). It never changes the workflow.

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

All protected `/requests` endpoints require a valid server-side staff session.
Request reads are global for `platform_admin` and restricted through explicit
center ownership for NGO memberships. HTTP input cannot self-assert identity or
organization scope. All mutations require CSRF proof and enforce the approved
role for the request's current organization on the server.

The list DTO intentionally excludes request text. The protected detail DTO adds
`requestText`, `priorityReason`, `sourceGovernorate`, sanitized histories, AI
recommendations, and server-derived UI capabilities. Neither DTO exposes
tracking digests, tracking/key versions, source IDs, staff identities, AI
provider internals, or audit rows.

### `GET /requests`

| Query                      | Type         | Rules                                                                                                |
| -------------------------- | ------------ | ---------------------------------------------------------------------------------------------------- |
| `page`, `pageSize`         | integer      | Defaults 1/25; maximum page size 100                                                                 |
| `status`                   | enum         | `new`, `in_review`, `delivered`, `rejected`, `cancelled`                                             |
| `needType`                 | enum         | `food`, `medical`, `water`, `shelter`, `other`                                                       |
| `centerId`                 | UUID         | Current assigned center                                                                              |
| `pendingTriage`            | `true`       | Requests without a center (platform administrators; others always get an empty page)                 |
| `createdFrom`, `createdTo` | ISO datetime | Inclusive; from must not exceed to                                                                   |
| `prioritySort`             | enum         | `asc` or `desc`; sorts effective priority (latest override, otherwise AI recommendation), nulls last |

### `GET /requests/:id`

Returns the protected request-detail DTO.

### `PATCH /requests/:id/status`

```json
{ "status": "in_review", "reason": "Optional operational note" }
{ "status": "delivered", "amount_spent": 1310 }
```

The general route accepts only `in_review` and `delivered`. Approved transitions
are enforced atomically and a status-history row is appended.

Delivering records the expense (data schema v1): `amount_spent` (EGP, positive,
at most two decimals, at most 10,000,000) is **required** for `delivered` and
refused for any other status (`400`). Status, `amount_spent`, `updated_at` and
the history row (which also stores the amount) commit in one serializable
transaction. A delivered request is terminal, so a repeated delivery returns
`409 INVALID_STATUS_TRANSITION` and never changes the recorded amount. Only
`ngo_admin`, `ngo_operator` (own organization) and `platform_admin` may
deliver; `ngo_viewer` cannot. The response is
`{ "id", "status", "amountSpent" }`, and request DTOs carry `amountSpent`
(`null` until delivered; requests delivered before this field existed have
none). The database allows an amount only on a delivered request.

### `POST /requests/:id/reject`

### `POST /requests/:id/cancel`

Both require `{ "reason": "..." }` and append status history in the same
transaction as the request update.

### `POST /requests/:id/reopen`

Platform administrator only. Requires a reason and reopens a terminal request
to `in_review` (to `new` when it has no center yet), appending status history
atomically. Reopening a delivered
request clears its `amount_spent` (it is no longer delivered); the delivery's
history row keeps the amount.

### `POST /requests/:id/reassign`

```json
{ "centerId": "uuid", "reason": "..." }
```

The implementation transactionally validates an active, non-demonstration aid
center, conditionally updates a `new` or `in_review` request, and appends
assignment history. Routing a pending-triage request records
`previousCenterId: null` in that history. NGO
administrators are limited to active aid centers in the same organization;
platform administrators may perform an explicit cross-organization reassignment.

### `GET /requests/:id/eligible-centers`

Returns only active aid centers eligible for the authenticated actor's explicit
reassignment scope.

### `POST /requests/:id/priority-overrides`

```json
{ "score": 42, "reason": "..." }
```

Appends an override without modifying AI assessments. Only
PostgreSQL integer limits are validated; no operational score range or priority
bands are assumed.

## Organization dashboard

### `GET /dashboard/centers`

Requires an authenticated staff session with `dashboard:read`.

NGO staff receive only centers whose `organization_id` belongs to one of their
active memberships in an active organization. Ownership is never inferred from
`managed_by`, names or location. Platform administrators receive every owned
center and every unowned center that holds requests.

Each item has `id`, `name`, `type`, `operationalStatus`, `statusNote`,
`statusUpdatedAt`, `location` (governorate, city, latitude, longitude),
`organization`, and `requests` (`total`, `open` = new + in review, and
`byStatus`). Query parameters are ignored; scope comes only from the session.

### `GET /dashboard/finance`

Requires an authenticated staff session with `dashboard:read` (every staff
role, read-only). Aggregates only, `Cache-Control: no-store`, one
repeatable-read snapshot, money summed in piasters. The scope comes only from
the session and follows explicit center ownership, like the rest of the
dashboard:

| Figure    | Platform administrators | Organization staff                               |
| --------- | ----------------------- | ------------------------------------------------ |
| Requests  | all                     | requests at the organization's own centers       |
| Expenses  | all                     | `amount_spent` of requests at its own centers    |
| Donations | all donations           | only donations **earmarked for its own centers** |
| Centers   | all centers             | its own centers                                  |

`donationsBasis` says which (`all_donations` or
`donations_earmarked_to_own_centers`). No donor name, type or country is ever
returned here, for any role; donor names stay on `GET /donations`
(`donations:read`, platform administrators only). An account without an active
membership gets an empty scope (all zeros).

Fields: `scope`, `requests` (`total`, `byStatus`, `delivered`,
`withRecordedExpense`, `deliveredWithoutExpense`), `expenses` (`total`,
`averagePerDelivered` = total ÷ requests with a recorded expense, `byNeedType`,
`byCenter` with `deliveredRequests`), `donations` (`total`, `count`, `funding`
= `general` / `earmarked` / `earmarkedToNeedType` / `earmarkedToCenter` each
`{ amount, count }`, `earmarkedByNeedType`, `byCenter`), `centers` (`total`,
`byType`, `byOperationalStatus`).

## Staff center status

See `center-status-policy.md` for `GET`/`PATCH /centers/:id/status`.

## Public tracking

### `POST /tracking/lookup`

```json
{ "trackingCode": "MZ-1234" }
```

Input is normalized without logging and rate-limited per process/IP. Three
formats are accepted, always (codes are never regenerated or invalidated):

| Version | Format              | Issued for                                                                 | Space                            |
| ------- | ------------------- | -------------------------------------------------------------------------- | -------------------------------- |
| 1       | `MZ-1234`           | imported legacy requests                                                   | 10⁴                              |
| 2       | `MZ-7K9D-4Q2H-X8PM` | new requests (**default**, `MALAZ_TRACKING_CODE_FORMAT=long`)              | 32¹² ≈ 1.2 × 10¹⁸ (60 bits)      |
| 3       | `MZ-7K29`           | new requests only with `MALAZ_TRACKING_CODE_FORMAT=short` (demonstrations) | 32⁴ − 10⁴ = 1,038,576 (~20 bits) |

**Alphabet:** Crockford base-32 (`0-9`, `A-Z` without `I`, `L`, `O`, `U`).
Short codes are never all digits, so they can't clash with version 1.

**Input** may be lowercase, contain spaces or any dash variant
(`‐ ‑ ‒ – — −`), use Arabic-Indic or Persian digits, use the look-alikes
`O`/`I`/`L` (read as `0`/`1`/`1`) or omit the `MZ` prefix.

**Short codes (v3):**

- **Generation.** The code is derived with HMAC-SHA256 (keyed with the
  server's derivation secret) from the citizen's random idempotency key.
  It's unpredictable without the secret, and a retried submission gets the
  same code. Only an HMAC digest is stored.
- **Collisions.** The birthday bound makes a collision likely after about
  1,200 requests, so up to 8 independent candidates are tried. The first
  one not already in the database is taken (the digest is also unique in
  the database). An existing request is never overwritten. If every
  candidate is taken, the answer is `503 TRACKING_CODE_UNAVAILABLE`. A
  retried submission returns exactly the code issued the first time.
- **Enumeration.** One guess hits an active request with probability
  active ÷ 1,038,576. Besides the per-IP limit, failed short-code lookups
  are capped **globally**: 30 per 10 minutes, then a 10-minute pause for
  short codes only. Each client also has 5 per 10 minutes. The answer is
  `429 TRACKING_TEMPORARILY_LIMITED` with `Retry-After`; long codes are
  unaffected. Even so, an attacker can make about 4,300 wrong guesses a
  day, which is about 4 hits a day with 1,000 active requests. The guard
  is in memory and per process.
- **Response.** A lookup returns only status, times and the center, never
  the request text, for every format.

**Recommendation for production:** keep the long default. If a shorter
code is needed, use 8 characters, `MZ-XXXX-XXXX` (40 bits, about 10¹²),
with a shared limiter. Or keep 4 characters only together with a second
factor that the citizen knows, such as the chosen center or a short PIN.
A 4-character code must not be the only credential.
Successful responses contain the approved citizen-tracking contract
(owner-approved policy):

```json
{
  "status": "in_review",
  "submittedAt": "2026-11-20T08:00:00.000Z",
  "updatedAt": "2026-11-21T09:00:00.000Z",
  "history": [
    { "status": "new", "at": "2026-11-20T08:00:00.000Z" },
    { "status": "in_review", "at": "2026-11-21T09:00:00.000Z" }
  ],
  "center": {
    "id": "…",
    "name": "…",
    "city": "…",
    "governorate": "…",
    "operationalStatus": "active"
  },
  "pendingTriage": false
}
```

- `pendingTriage` is `true` while the request has no center yet (submitted
  when no verified center was available); `center` is then `null`. The code
  keeps working after the request is routed, and its history is preserved.
- `history` holds recorded status changes only: at most 50, oldest first.
  Entries with the same timestamp follow the status chain (`from → to`), with a
  stable fallback. An entry without a timestamp has `"at": null` and is listed
  last; times are never invented.
- Entries created by the initial dataset import carry `"imported": true`. Their
  time is the record's creation time, not when the status was reached, so
  clients must not present it as the time of that stage.
- Unknown or legacy status values are passed through unchanged for safe display.

The response never contains request text, staff names or IDs, staff notes,
rejection or cancellation reasons, assignment history, organization data, AI
or priority data, audit events, actor types, a tracking digest, or HMAC
metadata. Tests in `server/test/tracking-contract.test.js` enforce the exact
field list. HMAC lookup, timing-safe comparison and rate limiting are
unchanged.

The current in-memory limiter is suitable for the single-process competition
demo. A shared limiter is required before multi-instance deployment. A retained
key configuration contract and key-removal/expiry policy remain unapproved; the
service therefore does not invent additional key environment variables.

Tracking lookup is limited to 10 attempts per minute per source IP in the
single-process demo.

## Donations

Prototype payments (plan-add.pdf): the donor chooses a channel and an amount
and the donation is recorded immediately; no payment is processed. All amounts
are EGP; an in-kind donation records its estimated value.

### `POST /donations` (public)

Requires an `Idempotency-Key: <UUID v4>` header (`400` without one), exactly
like `POST /requests`. A retry with the same key and the same donation returns
the original receipt with `200` and `Idempotency-Replayed: true` instead of
recording a second donation; the first submission answers `201` with
`Idempotency-Replayed: false`. The same key with a different donation is
`409 IDEMPOTENCY_PAYLOAD_MISMATCH` and records nothing; after 30 days a retry is
`409 IDEMPOTENCY_RETRY_EXPIRED`. Simultaneous submissions with one key create
exactly one donation (unique key digest in `donation_idempotency_records`);
different keys are independent. Only an HMAC digest of the key and a SHA-256
fingerprint of the donation are stored, and they are removed after 90 days by
`npm run db:cleanup-idempotency` (the donations themselves are kept).

```json
{
  "amount": 500,
  "channel": "vodafone_cash",
  "donor_type": "individual",
  "donor_name": null,
  "country": "مصر",
  "earmark_need_type": "water",
  "earmark_center_id": "<center UUID>",
  "in_kind_description": null
}
```

| Field                 | Rules                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------ |
| `amount`              | Required number, positive, finite, at most two decimals, at most 10,000,000                            |
| `channel`             | `vodafone_cash`, `etisalat_cash`, `orange_cash`, `instapay`, `bank_transfer`, `card`, `in_kind`        |
| `donor_type`          | `individual`, `organization`, `company`, `government`                                                  |
| `donor_name`          | Optional, at most 120 characters; missing, `null` or blank = anonymous                                 |
| `country`             | Optional, defaults to `مصر`                                                                            |
| `earmark_need_type`   | Optional `food`, `water`, `medical`, `shelter`, `other`; `null` = general donation                     |
| `earmark_center_id`   | Optional center UUID; must be an existing **aid center** (`409 EARMARK_CENTER_NOT_ELIGIBLE` otherwise) |
| `in_kind_description` | Required for `in_kind` (at most 300 characters), refused for every other channel                       |

Unknown fields (including `id` and `created_at`, which the server sets) are
rejected. `201` returns a receipt without donor details:
`{ id, amount, currency, channel, earmarkNeedType, earmarkCenter, createdAt }`.
Limited to 10 donations per minute per connection.

### `GET /donations` (staff)

Requires a staff session with `donations:read`, which only `platform_admin`
holds (organization roles get `403`): it lists donors' names. Query: `page`,
`pageSize` (max 100), `channel`, `donorType`, `earmarkNeedType` (a need type or
`general`), `earmarkCenterId`, `anonymous` (`true`/`false`), `createdFrom`,
`createdTo`. Each row has `id`, `sourceId`, `amount`, `currency`, `channel`,
`donorType`, `donorName`, `anonymous`, `country`, `earmarkNeedType`,
`earmarkCenter`, `inKindDescription`, `createdAt`; `meta` adds the filtered
`totalAmount`. Responses are `Cache-Control: no-store`.

## Public statistics

Aggregates only, no session needed, `Cache-Control: no-store` (a new donation
or expense shows on the next request), 60 requests per minute per connection.
Neither endpoint returns a donor name, a single donation, a request text,
tracking code, priority or individual status.

### `GET /stats/public`

Data schema v1: `incoming = SUM(donations.amount)`,
`expenses = SUM(requests.amount_spent)`, `balance = incoming − expenses`.

- `totals`: `incoming`, `expenses`, `balance`, `donationCount`,
  `deliveredRequests`, `averageExpensePerDelivered` (expenses ÷ requests with a
  recorded expense, rounded to the piaster; `null` without one)
- `funding`: `general` (no need type and no center), `earmarked`,
  `earmarkedToNeedType`, `earmarkedToCenter`, each `{ amount, count }`;
  `general + earmarked = incoming`
- `centers`: `total`, `byType`, `byOperationalStatus` (counts only)
- `expensesByNeedType`: `[{ needType, amount }]`
- `expensesByCenter`: `[{ centerId, centerName, city, governorate, amount }]`
- `deliveredRequestsByNeedType`: `[{ needType, delivered, total }]`
- `donationsByDate`: `[{ date, amount, count }]`, days in Cairo time
- `donationsByChannel`: `[{ channel, amount, count }]`, all seven channels

All figures come from one repeatable-read snapshot; money is summed in
piasters. Requests the AI did not classify are grouped as `unclassified`.

### `GET /stats/shortages`

A need type is **underfunded** when the donations earmarked for it are below
`MALAZ_FUNDING_SHORTAGE_THRESHOLD` × its expenses (default `0.5`, the rule in
plan-add.pdf). This is about earmarked funds per need type only, not the
overall balance: general donations are reported separately as
`unearmarkedIncoming` and are not counted by the rule. Each entry of
`needTypes` has `earmarkedIncoming`, `expenses`, `coverageRatio` (`null`
without expenses), `underfunded` and `shortfall` (earmarked donations still
needed to reach the threshold); `underfunded` lists the flagged need types.
With the supplied datasets only `medical` is underfunded (1,750 earmarked vs
27,540 spent).

## Public emergency guide

### `GET /guide`

Returns all 31 validated canonical articles in original source-array order.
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
- `201`: priority override or donation created
- `400`: invalid input
- `401`: trusted staff context missing
- `403`: authentication, CSRF, organization scope, or role authorization failed
- `404`: resource or tracking code not found
- `409`: invalid transition, concurrency conflict, or ineligible center
- `429`: rate limit exceeded
- `503`: required tracking key unavailable or a domain policy cannot be completed safely

## Remaining security policy decisions

- Retained HMAC-key configuration, lookup expiry, and compromised-key response.
- Distributed rate limiting for more than one API process.

## Citizen conversation

`POST /api/v1/conversation/turn` is public (no account), rate limited to 40
per minute per client, strictly validated, and stores nothing. It takes
`{message, pending_field, draft, asked}`, where `draft` is
`{has_description, need_types, people_count, people_count_status}`. It
returns the merged `draft`, the `asked` list, `adds_detail`, `next` (`step`,
`message`, `suggestions`), `understanding` and `provenance`.

It never creates a request. The request is still created by
`POST /api/v1/requests` after the citizen confirms. Contract:
`docs/ai/conversation-contract.md`.

## AI (classification and priority)

Every citizen submission is assessed once by the configured provider:
by default the local deterministic rules (`malaz_deterministic_mock`,
version 4), or the AI team's assessment service when `AI_PROVIDER=remote`.
Any remote failure falls back to the local rules.

- **AI 1, classification:** `need_type`, `people_count` and the advisory
  indicators `is_vulnerable`, `is_urgent` and `is_request`.
- **AI 2, priority:** `priority_score` from the agreed formula, and an
  Arabic `priority_reason` that lists each factor in canonical order:
  `احتياج طبي + فئة أولى بالرعاية + حالة عاجلة + 5 أفراد`.

The providers understand Egyptian dialect, Arabic-Indic digits and common
Franco-Arabic. `people_count` stays `null` when the text does not state it.
The priority is a suggestion: staff see the score and the reason, and decide
or override.

Each assessment is stored with its provider, version and mode. Request detail
returns them as `aiAssessments[]` (`kind`, `provider`, `providerVersion`,
`providerMode`, values, `createdAt`). Imported seed requests carry mode
`legacy_unknown`.

The plan's AI contract is also exposed for signed-in staff only. Both POST
endpoints require a session and CSRF, are rate limited (30 per minute), and
store nothing. They always use the local rules, so they never send text to
the remote service:

| Method | Path                  | Body                                                                             | Returns                                                                           |
| ------ | --------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| POST   | `/api/v1/ai/classify` | `{ text }`                                                                       | `needType`, `peopleCount`, `isVulnerable`, `isUrgent`, `isRequest` and provenance |
| POST   | `/api/v1/ai/priority` | `{ needType, peopleCount?, isVulnerable?, isUrgent?, isRequest?, daysWaiting? }` | `priorityScore`, `priorityReason` and provenance                                  |
| GET    | `/api/v1/ai/health`   | (platform administrators only)                                                   | `mode` (`mock` or `remote`) and, for remote, reachability; never the URL or key   |

Booleans must be JSON booleans and `daysWaiting` is an integer 0–365.
Unknown fields (including the former `text`) are rejected.

They are not public, because a public text-analysis endpoint would invite
abuse. The plan does not specify access for them.

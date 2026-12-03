# AI integration guide (MALAZ side)

This guide describes how the MALAZ API uses an AI assessment and how to
switch between the local provider and the AI team's service. The external
contract for the AI team is in [handoff.md](handoff.md), and its
machine-readable form is
[assessment-contract.openapi.json](assessment-contract.openapi.json).
**The contract is proposed and pending confirmation by the AI team.**

The AI team's delivered classifier now runs as an internal, assessment-only
service implementing this contract (Gemini disabled until approved):
[assessment-service.md](assessment-service.md).

The citizen chat has its **own, separate** conversation provider, with its
own `CONVERSATION_AI_*` configuration:
[conversation-contract.md](conversation-contract.md).

## Ownership

Express and PostgreSQL remain the system of record. They own:

- request creation, center validation and center assignment;
- tracking codes, status and history;
- organization isolation, authentication, RBAC and CSRF;
- persistence, idempotency, audit and privacy.

The AI service **only assesses text**. Its own `POST /requests`, tracking
and list endpoints are not used, and there is no second request database.

## Providers

| `AI_PROVIDER`    | What answers                                                        | Stored `provider`                   | `providerMode`   |
| ---------------- | ------------------------------------------------------------------- | ----------------------------------- | ---------------- |
| `mock` (default) | local deterministic rules (`malaz_deterministic_mock`, version `4`) | `malaz_deterministic_mock`          | `mock`           |
| `remote`         | AI service, real model result                                       | `malaz_ai_service:gemini`           | `production`     |
| `remote`         | AI service, its own keyword fallback (`fallback_used: true`)        | `malaz_ai_service:keyword_fallback` | `production`     |
| `remote`         | service failed or answered badly, so the local rules answered       | `malaz_deterministic_mock`          | `mock`           |
| (seed import)    | the plan's labelled data                                            | as imported                         | `legacy_unknown` |

Staff see the source in the request detail. The labels are:

- **نموذج ذكاء اصطناعي**: a model result;
- **تصنيف احتياطي بالكلمات (خدمة الذكاء الاصطناعي)**: the service's keyword fallback;
- **نموذج محاكاة محلي**: the local rules;
- **منقول من البيانات الأصلية**: imported data.

A fallback is never labelled as Gemini. The remote label is accepted only
when it matches the schema, and a non-fallback result must name a known
model (`gemini`).

## Assessment flow

1. The citizen submits a center and text. Express validates both and checks
   the idempotency key.
2. **A replay (same key) never calls the AI.** It returns the stored response.
3. Otherwise the text is assessed **once, before the database transaction**.
   A remote call therefore never holds locks and is never repeated by the
   serialization retries.
4. The transaction re-checks the center, creates the request, its history and
   two `ai_assessments` rows (classification and priority) with provenance.
5. The citizen response includes `urgent` (a boolean), read from the stored
   reason. A replay returns the same value.

The submission never fails because of the AI.

## The remote adapter

The adapter is `server/src/modules/ai/providers/remote-assessment.provider.js`.
It uses Node built-ins only (`fetch`, `AbortSignal`), and it is wrapped by
`resilient-ai.service.js`.

- **Sends** `{ text, people_count: null, days_waiting: 0 }` and nothing else.
  It never sends a tracking code, GPS, center, staff identity, session,
  audit data or database ID.
- **Auth:** `Authorization: Bearer <AI_REMOTE_API_KEY>`.
- **Deadline:** `AI_REMOTE_TIMEOUT_MS` (default 3000) is the total time,
  including reading the body. The HTTP request is aborted when it runs out.
  The wrapper adds a 250 ms safety margin.
- **Untrusted response:**
  - only `200` with `application/json` is accepted, up to 16 KiB;
  - redirects are refused, not followed;
  - the schema is strict: there is no string-to-boolean coercion and an
    unknown need type is rejected (unknown extra fields are ignored);
  - `priority_score` must equal the agreed formula applied to the returned
    fields (else `AI_CONTRACT_MISMATCH`). The canonical reason is then stored.
- **Errors** become codes only:
  - `AI_TIMEOUT`, `AI_UNREACHABLE`;
  - `AI_AUTH_FAILED` (401/403), `AI_RATE_LIMITED` (429), `AI_UPSTREAM_ERROR`
    (5xx), `AI_REDIRECT_REFUSED`, `AI_BAD_STATUS`;
  - `AI_INVALID_OUTPUT`, `AI_RESPONSE_TOO_LARGE`, `AI_UNTRUSTED_PROVENANCE`,
    `AI_CONTRACT_MISMATCH`.

  Only the code is logged. The text, key, URL and response body are never
  logged.

- **Fallback:** on any error, the local rules answer, recorded as `mock`.

## Priority formula

Both providers use the same formula. It lives in
`server/src/modules/ai/priority-formula.js`, from the AI team's design, and
it reproduces all 200 seed scores and reasons exactly.

| Factor                                   | Points                   |
| ---------------------------------------- | ------------------------ |
| medical / water / food / shelter / other | 50 / 45 / 35 / 35 / 15   |
| vulnerable group                         | +15                      |
| urgent (danger to life)                  | +15                      |
| people count ≥ 5                         | + count, capped at 15    |
| waiting days                             | +2 per day, capped at 10 |
| not a request for help                   | score is 5               |
| final score                              | capped at 100            |

The reason lists the factors in a fixed order with fixed wording, joined by
`+`:

```
احتياج طبي + فئة أولى بالرعاية + حالة عاجلة + 5 أفراد
```

**Waiting days: decision.** Assessment happens once, at submission, so
`days_waiting` is always `0`. Stored and imported scores are never
re-scored, and there is no background job. Staff use the request age and
the sort order to see how long a request has waited. Re-scoring as requests
age is an open question for the AI team.

## Indicators

`is_vulnerable`, `is_urgent` and `is_request` are **not new columns**, so
no migration is needed. They are carried by the canonical reason tokens:

- `فئة أولى بالرعاية` (vulnerable);
- `حالة عاجلة` (urgent);
- `مش طلب مساعدة` (not a request).

`reasonIndicators()` reads them back on the server and in
`client/src/lib/ai.js`.

- **Staff detail:** chips show the indicators, with the note "لا تغيّر حالة
  الطلب تلقائيًا؛ القرار للفريق".
- **Citizen:** when `urgent` is true, the confirmation shows an advisory to
  call the ambulance (123).
- **Advisory only.** AI urgency never changes status, assignment or
  workflow. Staff decide and can override the priority with a mandatory
  reason, kept in immutable history.

## Centers

MALAZ keeps its existing center statuses and selection:

- the citizen picks a center;
- Express re-checks eligibility inside the transaction.

The AI design's `out_of_service` status, AI-driven center selection and
automatic reassignment are **not** adopted. The AI service never sees or
chooses a center.

## Configuration

These variables are server-side only. Never use `VITE_` variables for them,
and never commit values.

| Variable                | Default      | Rule                                                                                              |
| ----------------------- | ------------ | ------------------------------------------------------------------------------------------------- |
| `AI_PROVIDER`           | `mock`       | `mock` or `remote`                                                                                |
| `AI_REMOTE_BASE_URL`    | (empty)      | required for remote; `https://`, or `http://` on loopback only; no credentials, query or fragment |
| `AI_REMOTE_ASSESS_PATH` | `/v1/assess` | absolute path                                                                                     |
| `AI_REMOTE_HEALTH_PATH` | `/health`    | absolute path                                                                                     |
| `AI_REMOTE_API_KEY`     | (empty)      | 16–512 printable characters; required for remote in production                                    |
| `AI_REMOTE_TIMEOUT_MS`  | `3000`       | 200–15000                                                                                         |

The URL comes only from configuration, never from a request. An invalid
configuration stops the server at startup.

- **Activate:** set `AI_PROVIDER=remote` with the URL and key, then restart.
- **Disable:** set `AI_PROVIDER=mock` (or remove it), then restart.

`GET /api/v1/ai/health` (platform administrators only) reports the mode and
whether the service is reachable. It never reports the URL or key.

## Staff test endpoints

These require a session and CSRF, allow 30 requests per minute, and store
nothing. They always use the local rules, even in remote mode, so text that
staff type for testing is never sent to the AI service:

- `POST /api/v1/ai/classify` with `{ text }`;
- `POST /api/v1/ai/priority` with `{ needType, peopleCount?, isVulnerable?, isUrgent?, isRequest?, daysWaiting? }`.

Details are in `docs/api/README.md`.

## Privacy

- Citizen text may contain personal, family or medical information.
  **Before real data is sent to the AI service, its data processing must be
  approved**, including any model provider it calls, such as Gemini.
- Only the text is sent. GPS never leaves the browser.
- The server never logs request text, tracking codes or credentials.
- Tests use synthetic text only.

## Testing

- `server/test/support/fake-ai-service.js` is a local HTTP server
  (127.0.0.1, random port) that plays the AI service.
- `server/test/ai.remote.test.js` covers the request shape and auth, valid
  answers, malformed and oversized answers, HTTP errors, redirects, the
  timeout and abort, provenance, fallback, logging, a replay without a call,
  and the center check.
- `server/test/ai-remote.database.test.js` runs against an isolated database
  (`MALAZ_RUN_AI_REMOTE_DATABASE_TESTS=1`).

## Accuracy of the local rules

The local rules were measured on the seed data (`data/source/requests.json`,
200 labelled requests, Egyptian dialect). Version 4 adds the indicators;
need-type and count rules are unchanged from version 3.

| Measure                                 | Result                       |
| --------------------------------------- | ---------------------------- |
| need type exact                         | 181 / 200                    |
| people count exact (93 labelled)        | 71 / 93                      |
| invented count where the label is empty | 4 / 107                      |
| urgent                                  | 24 found, 0 false, 9 missed  |
| vulnerable                              | 54 found, 12 false, 1 missed |

**These numbers are in-sample.** The rules were written while looking at
this same data, so they measure fit, not accuracy. They must not be
presented as validated. A real model needs a held-out test set it never
saw. The tests in `server/test/ai.providers.test.js` only guard against
accidental breakage.

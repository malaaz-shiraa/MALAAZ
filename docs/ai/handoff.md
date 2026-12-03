# MALAZ ↔ AI service: integration handoff

> **Status: proposed contract, pending confirmation by the AI team.**
> The machine-readable form is
> [assessment-contract.openapi.json](assessment-contract.openapi.json).
> MALAZ already implements and tests its side against it, with a local fake
> service. MALAZ has not connected to the real service or to any model.

> The citizen chat uses a second, separate contract for understanding chat
> messages: [conversation-contract.md](conversation-contract.md).

> Implementation status: the delivered classifier is wrapped as
> `ai/assess_api.py` and integrated behind this contract; see
> [assessment-service.md](assessment-service.md).

## 1. Who does what

| MALAZ (Express + PostgreSQL)                                     | AI service (FastAPI)              |
| ---------------------------------------------------------------- | --------------------------------- |
| creates and stores requests, tracking codes, status, history     | assesses one text, stores nothing |
| validates centers and assigns them                               | does not see or choose centers    |
| authentication, roles, organization isolation, audit, privacy    | checks a single service key       |
| idempotency: one assessment per new request, no call on a replay | answers within the deadline       |

MALAZ will **not** call the service's `POST /requests`, tracking or list
endpoints. The service needs no request database for MALAZ.

## 2. Endpoint

`POST {AI_REMOTE_BASE_URL}/v1/assess`

**Headers:**

```
Content-Type: application/json
Accept: application/json
Authorization: Bearer <service key>
```

**Request:**

```json
{
  "text": "عندنا 5 أفراد منهم طفل رضيع ومحتاجين أكل",
  "people_count": null,
  "days_waiting": 0
}
```

- `text`: 1–5000 characters, already trimmed. It can be Egyptian dialect,
  MSA or Franco-Arabic.
- `people_count`: always `null`. MALAZ never states a count; the service
  extracts it from the text.
- `days_waiting`: always `0` (assessment happens once, at submission).

**Response `200`, `application/json`, at most 16 KiB:**

```json
{
  "need_type": "food",
  "people_count": 5,
  "is_vulnerable": true,
  "is_urgent": false,
  "is_request": true,
  "priority_score": 55,
  "priority_reason": "احتياج غذاء + فئة أولى بالرعاية + 5 أفراد",
  "provider": "gemini",
  "provider_version": "gemini-2.0-flash-2026.12",
  "fallback_used": false
}
```

| Field              | Rule                                                                     |
| ------------------ | ------------------------------------------------------------------------ |
| `need_type`        | `food` \| `water` \| `medical` \| `shelter` \| `other`                   |
| `people_count`     | integer 1–500, or `null` when the text does not say. **Never guess.**    |
| `is_vulnerable`    | JSON boolean (not `"true"` or `1`)                                       |
| `is_urgent`        | JSON boolean: danger to life now                                         |
| `is_request`       | JSON boolean: `false` for thanks, volunteering, etc.                     |
| `priority_score`   | integer 0–100, **equal to the formula below**                            |
| `priority_reason`  | 1–1000 characters                                                        |
| `provider`         | `^[a-z0-9][a-z0-9_.-]{0,39}$`; `gemini` for a model answer               |
| `provider_version` | `^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,79}$`                                    |
| `fallback_used`    | `true` when the service's keyword fallback answered instead of the model |

Extra fields are ignored.

**curl examples (synthetic text only):**

```bash
curl -sS -X POST "$AI_REMOTE_BASE_URL/v1/assess" \
  -H 'Content-Type: application/json' -H "Authorization: Bearer $AI_REMOTE_API_KEY" \
  --data '{"text":"محتاجين مياه شرب لعيلة من 6 أفراد","people_count":null,"days_waiting":0}'

curl -sS "$AI_REMOTE_BASE_URL/health" -H "Authorization: Bearer $AI_REMOTE_API_KEY"
```

## 3. Health

`GET {AI_REMOTE_BASE_URL}/health` returns `200` when the service is ready.
The body is not read. MALAZ shows reachability only to platform
administrators, and it never processes citizen text on this route.

## 4. Auth

A single shared service key is sent as a bearer token. The service returns
`401` or `403` when the key is wrong. Keys live in server environments or a
secret store, never in Git and never in a browser.

## 5. Timeouts, errors and fallback

- MALAZ waits **3 seconds in total** (configurable from 0.2 to 15 s), then
  aborts.
- Redirects are refused.
- Any error makes MALAZ use its own local rules, so the citizen's request is
  always saved. Errors include:
  - a timeout, or a status other than `200`;
  - non-JSON or more than 16 KiB;
  - a schema violation or a score that differs from the formula.
- Please answer `429` when overloaded, and `5xx` on internal failure. Don't
  send `200` with a partial result.

## 6. Provenance

| Service answer                                 | MALAZ records                       |
| ---------------------------------------------- | ----------------------------------- |
| `provider: "gemini"`, `fallback_used: false`   | `malaz_ai_service:gemini`           |
| `fallback_used: true` (any provider label)     | `malaz_ai_service:keyword_fallback` |
| any other provider with `fallback_used: false` | rejected, local rules answer        |
| error or invalid answer                        | `malaz_deterministic_mock` (local)  |

The service's keyword fallback must set `fallback_used: true`. It must never
claim to be `gemini`.

## 7. Priority formula (must match exactly)

```
base:  medical 50 · water 45 · food 35 · shelter 35 · other 15
+15    is_vulnerable
+15    is_urgent
+min(people_count, 15)   when people_count >= 5
+min(2 × days_waiting, 10)
is_request = false  →  score 5, reason "مش طلب مساعدة"
cap at 100
```

**Canonical reason:** list the factors in this order, joined by `+`:

1. the need: `احتياج طبي`, `احتياج مياه`, `احتياج غذاء`, `احتياج إيواء` or
   `احتياج أخرى`;
2. `فئة أولى بالرعاية`;
3. `حالة عاجلة`;
4. `N أفراد`;
5. `منتظر من N يوم`.

MALAZ stores the canonical reason that it rebuilds from your fields, so
staff always see consistent wording.

This formula reproduces all 200 seed scores and reasons. That proves the
formula matches the labels. It does **not** prove how well a model detects
the flags.

## 8. What MALAZ does with the result

- The score is a **suggestion**. Staff sort by it and can override it, with
  a mandatory reason that is kept in history.
- `is_urgent` shows a chip to staff and an advisory to the citizen to call
  the ambulance (123). It **never** changes status, assignment or workflow.
- `is_vulnerable` and `is_request` are shown to staff only.
- **Centers:** MALAZ does not use `out_of_service`, AI center choice or
  automatic rerouting. The citizen picks the center and MALAZ validates it.

## 9. Privacy

- MALAZ sends **only the text**. It never sends:
  - tracking codes, GPS or center;
  - staff identities, sessions or tokens;
  - audit data or database IDs.
- The text may contain personal, family or medical information. **Before
  any real data is sent, the service's data processing must be approved**,
  including what it sends to Gemini, retention and logging.
- Please don't log request text, and don't use it for training without that
  approval.
- Use synthetic text in all testing.

## 10. Configuration and local testing (MALAZ side)

```bash
# server/.env (never committed)
AI_PROVIDER=remote                 # mock = local rules (default)
AI_REMOTE_BASE_URL=https://ai.example.internal   # http only on 127.0.0.1/localhost/::1
AI_REMOTE_ASSESS_PATH=/v1/assess
AI_REMOTE_HEALTH_PATH=/health
AI_REMOTE_API_KEY=<16–512 characters, required in production>
AI_REMOTE_TIMEOUT_MS=3000
```

- **Activate:** set the variables above and restart the API.
- **Disable:** set `AI_PROVIDER=mock` and restart.
- **Check:** `GET /api/v1/ai/health`, signed in as a platform administrator.
- **Local testing:** run the service on `http://127.0.0.1:<port>`, or use the
  fake in `server/test/support/fake-ai-service.js`. Then run
  `npm test --prefix server`.

## 11. Questions for the AI team

1. Do you confirm the path `/v1/assess`, the `/health` route and bearer auth?
2. Do you confirm the field names and types, especially strict booleans and
   a `null` count when the text has none?
3. Which `provider` and `provider_version` values will you send, and when is
   `fallback_used` true?
4. Is the reason wording above acceptable as canonical?
5. Should requests be re-scored as they wait (`days_waiting`), or is a
   single assessment at submission enough?
6. Should `is_request: false` have any effect beyond the score of 5 and a
   staff chip?
7. Has the data processing been approved, covering Gemini terms, region,
   retention and logging?
8. Can you answer within 3 seconds at the 95th percentile? If not, what
   timeout do you need?
9. Do you have a held-out labelled set to report real accuracy?

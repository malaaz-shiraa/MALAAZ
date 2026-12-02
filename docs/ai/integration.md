# AI integration guide (for the AI team)

MALAZ ships with **deterministic stand-in providers**
(`malaz_deterministic_mock`, version 3). They are rule-based, not machine
learning. They behave the same way every time, call no network and send no
citizen text anywhere. Replacing them with a real model is a provider swap;
nothing else in the product needs to change.

## The contract

```
AI 1, classification: text → { needType, peopleCount }
AI 2, priority:       { needType, peopleCount, text } → { priorityScore, priorityReason }
```

| Field            | Type / range                                           | Notes                                                            |
| ---------------- | ------------------------------------------------------ | ---------------------------------------------------------------- |
| `needType`       | `food` \| `medical` \| `water` \| `shelter` \| `other` | `other` when unsure                                              |
| `peopleCount`    | integer 1–500, or `null`                               | `null` when the text does not say. Never guess.                  |
| `priorityScore`  | integer 0–100                                          | A **suggestion**. Staff decide and can override it.              |
| `priorityReason` | Arabic text                                            | List the factors used, e.g. `احتياج غذاء + 9 أفراد + حالة عاجلة` |

Each provider exposes `metadata = { provider, providerVersion, providerMode }`.
`providerMode` is `mock` for the stand-in and `production` for a real model.
Each assessment is stored with this provenance in `ai_assessments`, so staff
always see which system produced a suggestion: request detail → tab
**تقييمات الذكاء الاصطناعي**. Bump `providerVersion` whenever behaviour
changes.

## Exact contract a real provider must return

`aiService.assessRequest(text)` may be sync or async. It must resolve to the
following shape, validated by `assessmentSchema` in
`server/src/modules/ai/resilient-ai.service.js`:

```js
{
  classification: {
    needType: 'food' | 'medical' | 'water' | 'shelter' | 'other',
    peopleCount: integer 1..500 | null,   // null = not stated; never guess
    provider: string, providerVersion: string, providerMode: 'production',
  },
  priority: {
    priorityScore: integer 0..100,
    priorityReason: string, 1..1000 chars, Arabic, factors joined by " + ",
    provider: string, providerVersion: string, providerMode: 'production',
  },
}
```

Input: the citizen's text exactly as submitted, already validated to 1–5000
characters after trimming. It can be Egyptian dialect, MSA or Franco-Arabic.
Nothing else is passed: no location, no identity, no center.

## How a real provider is called (already in place)

- **Once per new request.** The assessment runs **before** the database
  transaction, so a remote call never holds locks and is never repeated by
  serialization retries. A replayed submission (same idempotency key) does
  not call the AI at all. Covered by tests in
  `server/test/citizen-api.test.js`.
- **Resilience.** `createResilientAiService({ primary, timeoutMs = 3000, logger })`
  wraps the real provider:
  - **Timeout:** after `timeoutMs` the deterministic stand-in answers instead.
  - **Errors** (network, exceptions): the stand-in answers.
  - **Invalid output** (unknown need type, count of 0, score outside 0–100,
    empty reason, missing provenance): rejected, and the stand-in answers.
  - In every fallback case the stored provenance is `mock`, so staff see the
    suggestion did not come from the real model.
  - Only an error code (`AI_TIMEOUT`, `AI_PROVIDER_ERROR`,
    `AI_INVALID_OUTPUT`) is logged, never the text.
  - The citizen's submission never fails because of the AI.

  Tests: `server/test/ai.resilient.test.js`.

- **Switching** is a wiring change in `server/src/app.js`, where the default
  requests service is created:

  ```js
  createRequestsService(createRequestsRepository(prismaClient), {
    aiService: createResilientAiService({
      primary: createAiService({
        classificationProvider: realClassifier,
        priorityProvider: realPrioritizer,
      }),
      logger,
    }),
  });
  ```

  Provider objects follow the stand-ins:
  - `classify(text)` returns `{ needType, peopleCount }`;
  - `assess({ needType, peopleCount, text })` returns
    `{ priorityScore, priorityReason }`;
  - each has `metadata = { provider, providerVersion, providerMode: 'production' }`.

  No database or UI change is needed: provenance columns and the
  **تقييمات الذكاء الاصطناعي** tab already show the provider, version and
  mode. The assessment card shows "نموذج ذكاء اصطناعي" for production results
  and "نموذج محاكاة" for the stand-in.

- **Human authority.** Scores are suggestions. Staff can override the
  priority (with a mandatory reason, kept in immutable history) and decide
  every status change. The model never changes a request's status.

## Staff test endpoints

Signed-in staff only (session and CSRF, 30 requests per minute, nothing
stored):

- `POST /api/v1/ai/classify` with `{ text }`;
- `POST /api/v1/ai/priority` with `{ needType, peopleCount?, text? }`.

| Answer | Meaning                                                    |
| ------ | ---------------------------------------------------------- |
| 401    | no session                                                 |
| 403    | missing CSRF token                                         |
| 400    | body violates the schema (strict: unknown fields rejected) |
| 429    | rate limited                                               |

Details: `docs/api/README.md`.

## Privacy rules (non-negotiable)

- **Do not send citizen text to an external AI provider** without a new,
  explicit privacy decision. The text may contain health and family
  information.
- Never send or log location. GPS never leaves the browser.
- Do not log request text or tracking codes. The server redacts both.

## Accuracy: what can and cannot be claimed

Seed data (`data/source/requests.json`, 200 labelled requests, Egyptian
dialect):

| Measure                                       | v1  | v2 and v3 (same rules, tanween fix) |
| --------------------------------------------- | --- | ----------------------------------- |
| need type exact                               | 25% | 91%                                 |
| people count exact (93 labelled)              | 0%  | 76%                                 |
| invented count where the label is empty (107) | n/a | 4                                   |

**These numbers are in-sample.** The v2–v3 rules were written while looking at
this same data, so they measure fit, not generalization. They are **not** an
independent validation and must not be presented as model accuracy. A real
model needs a held-out test set that it never saw.
`server/test/ai.providers.test.js` keeps a regression floor (88% / 72% / 5%)
only to catch accidental breakage.

# AI integration guide (for the AI team)

MALAZ ships with **deterministic stand-in providers**
(`malaz_deterministic_mock`, version 2). They are rule-based, not machine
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

## Where to plug in

- `server/src/modules/ai/providers/mock-classification.provider.js`:
  `classify(text)`.
- `server/src/modules/ai/providers/mock-priority.provider.js`:
  `assess({ needType, peopleCount, text })`.
- `server/src/modules/ai/index.js`: `createDefaultAiService()` wires the
  providers.

Providers are called synchronously inside the submission. A remote model
needs:

- an async provider;
- a strict timeout, with a fallback to the stand-in and its own provenance;
- no retries that delay the citizen.

Endpoints for testing (signed-in staff only, CSRF, rate limited, nothing
stored): `POST /api/v1/ai/classify` and `POST /api/v1/ai/priority`. See
`docs/api/README.md`.

## Privacy rules (non-negotiable)

- **Do not send citizen text to an external AI provider** without a new,
  explicit privacy decision. The text may contain health and family
  information.
- Never send or log location. GPS never leaves the browser.
- Do not log request text or tracking codes. The server redacts both.

## Accuracy: what can and cannot be claimed

Seed data (`data/source/requests.json`, 200 labelled requests, Egyptian
dialect):

| Measure                                       | v1  | v2  |
| --------------------------------------------- | --- | --- |
| need type exact                               | 25% | 91% |
| people count exact (93 labelled)              | 0%  | 76% |
| invented count where the label is empty (107) | n/a | 4   |

**These numbers are in-sample.** The v2 rules were written while looking at
this same data, so they measure fit, not generalization. They are **not** an
independent validation and must not be presented as model accuracy. A real
model needs a held-out test set that it never saw.
`server/test/ai.providers.test.js` keeps a regression floor (88% / 72% / 5%)
only to catch accidental breakage.

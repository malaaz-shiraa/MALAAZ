# Conversation provider contract (citizen assistant)

> **Status: proposed, pending confirmation by the AI team.** Version 0.2.
> Implemented on both sides: MALAZ's rules and local provider, and the private
> Python service (`ai/conversation_core.py`, `POST /v1/conversation/turn`,
> Gemini disabled until approved; see [assessment-service.md](assessment-service.md)).
> Machine-readable form:
> [conversation-contract.openapi.json](conversation-contract.openapi.json).
> MALAZ implements and tests its side today with a local deterministic
> provider. No citizen text has been sent to any external service.

This contract is **separate from the assessment contract**
([handoff.md](handoff.md)). They have different jobs:

| Provider     | Job                                                     | Called                                        |
| ------------ | ------------------------------------------------------- | --------------------------------------------- |
| Conversation | understand **one chat message** while the citizen types | `POST /api/v1/conversation/turn`, per message |
| Assessment   | classify and prioritise the **final request text**      | once, when the request is created             |

## 1. Architecture

```
browser (state, draft, transcript, center, review)
   │  message + structured context only
   ▼
Express  POST /api/v1/conversation/turn      (public, stateless, rate limited)
   ├─ conversation.contract.js   strict schemas (input, provider output, reply)
   ├─ conversation.service.js    orchestrator: provider → validate → fallback
   ├─ conversation.policy.js     business rules: merge, next question, wording
   └─ providers/                 mock (default) │ remote (future)
                                       │
   request creation stays in the existing POST /api/v1/requests
   (center eligibility, idempotency, tracking code, assessment, audit)
```

1. **Understanding:** the provider reads one message.
2. **Validation:** the strict output schema; any problem uses the fallback.
3. **State:** the browser keeps the draft. The policy merges each answer with
   fixed rules.
4. **Request creation:** unchanged. The citizen reviews and confirms; the
   browser calls `POST /requests` once, with an idempotency key.

The provider **never** creates records, chooses a center, sees a location,
an identity, a tracking code or an ID, sets a status or decides a priority.

## 2. Endpoint the AI service implements

`POST {CONVERSATION_AI_REMOTE_BASE_URL}/v1/conversation/turn`, with
`Authorization: Bearer <key>`, JSON in and out, a 200 response of at most
16 KiB, and a total deadline of 2.5 s.

### Input (exactly this; nothing else is ever sent)

```json
{
  "message": "أنا عندي طفلين ومحتاج أكل ومياه ومش عارف أروح فين",
  "context": {
    "pending_field": "description",
    "draft": {
      "has_description": false,
      "need_types": [],
      "people_count": null,
      "people_count_status": "not_mentioned"
    },
    "asked": []
  }
}
```

| Field                            | Meaning                                                                                              |
| -------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `message`                        | the latest citizen message, 1–2000 characters                                                        |
| `pending_field`                  | what the citizen is answering: `description`, `needs`, `people_count`, `center`, `review`, or `null` |
| `draft.has_description`          | whether a description exists (its text is **not** sent)                                              |
| `draft.need_types`               | needs recognized so far: `food`, `water`, `medical`, `shelter`, `other`                              |
| `draft.people_count` / `_status` | see the statuses below                                                                               |
| `asked`                          | questions already asked (`description`, `needs`, `people_count`)                                     |

Earlier messages are not sent. If more context is needed, raise it as a
question for MALAZ (section 9) rather than assuming it.

### Output (strict: any unknown field rejects the whole answer)

```json
{
  "intent": "describe_need",
  "need_types": { "add": ["food", "water"], "remove": [] },
  "people_count": { "value": 3, "status": "proposed" },
  "adds_detail": true,
  "confidence": { "need_types": 0.85, "people_count": 0.5 },
  "next_question": { "field": "people_count", "text": "يعني انتو 3 أشخاص؟" },
  "suggested_replies": ["أيوه", "مش متأكد"],
  "provider": "gemini",
  "provider_version": "conv-2027.01",
  "fallback_used": false
}
```

| Field                           | Rule                                                                                                                                         |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `intent`                        | `describe_need`, `answer`, `correction`, `decline`, `greeting`, `not_request` or `unclear`                                                   |
| `need_types.add/remove`         | supported needs only, unique, never the same need in both lists                                                                              |
| `people_count.status`           | `stated` (said or confirmed), `proposed` (implied, e.g. "عندي طفلين"), `declined` ("مش متأكد"), `conflicting` (two numbers), `not_mentioned` |
| `people_count.value`            | an integer from 1 to 500 when `stated` or `proposed`, otherwise `null`                                                                       |
| `adds_detail`                   | `true` if the message describes the need, so it becomes part of the citizen's description                                                    |
| `confidence.*`                  | 0–1                                                                                                                                          |
| `next_question`                 | optional: `{field, text ≤ 300}`; used only when `field` equals what the rules chose                                                          |
| `suggested_replies`             | at most 4, each up to 40 characters                                                                                                          |
| `provider` / `provider_version` | `^[a-z0-9][a-z0-9_.-]{0,39}$` / `^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,79}$`                                                                        |
| `fallback_used`                 | `true` if the service's own fallback answered; its question text is then ignored                                                             |

**Rejected:** extra fields, `"true"` instead of `true`, a value that doesn't
match its status, an unsupported need, a non-JSON body or anything that isn't
a 200 response, more than 16 KiB, a redirect, or a timeout. When an answer is
rejected, MALAZ answers with its local provider (provenance `fallback`) and
logs only an error code.

### Version 0.2 additions

| Field | Rule |
| --- | --- |
| `intent` | also `question` (about MALAZ) and `out_of_scope` |
| `faq_topic` | set **exactly** when `intent` is `question`: `how_it_works`, `tracking`, `privacy`, `centers`, `emergency`, `offline`, `after_submission`, `regular_form` |
| `is_urgent` | danger to life now (bleeding, labour, unconscious, injury needing an ambulance) |

The model never writes answers. For a question, MALAZ shows its own
**approved** text for the topic (`conversation.policy.js` `FAQ_ANSWERS`):
facts from the app only (ambulance 123, police 122, privacy, tracking,
offline queue, no promised response time). An `out_of_scope` message gets a
fixed redirect. Neither moves the conversation, and neither counts as a
question asked. `is_urgent` adds MALAZ's approved advisory to the reply;
the workflow doesn't change. A model-worded `next_question` is shown only
if it contains no digits, links or e-mail addresses.

## 3. Rules MALAZ applies (the provider can't override them)

- **The description is the only required field.** The citizen's own words
  are stored verbatim; `adds_detail` decides which messages become part of
  it.
- **Need type:** asked at most once, and only if no supported need was
  recognized. An answer that names no supported need becomes `other`.
- **People count (optional):**
  - asked at most once, never forced;
  - an implied count is **proposed** and kept only after the citizen
    confirms it;
  - "not sure" is accepted only as an answer to the count question;
  - an explicit count is never replaced by an implied one;
  - two different numbers lead to one clarifying question.
- **Corrections** typed at the center choice or the review update the draft
  and return there.
- **The citizen picks the center** from the active centers list (or uses
  "nearest", calculated on the device). Express re-checks eligibility when
  the request is created.
- **Wording:** questions come from MALAZ templates. A provider question is
  used only for the same field the rules chose.

## 4. What reaches the request API

**Version 0.2.** When the citizen confirmed needs or a count, the text is:

```
[ملخص راجعه المواطن] الاحتياجات: مياه، مأوى | عدد الأشخاص: 5
<the citizen's words, verbatim: including retracted needs and old counts>
```

Both assessment providers (Node `reviewed-summary.js`, Python
`reviewed_summary.py`) treat that first line as authoritative. The stored
primary need is the most critical confirmed need (medical > water > food >
shelter > other); the count is the confirmed count, or none if the citizen
didn't know. Vulnerability and urgency still come from the citizen's words.
All confirmed needs stay visible to staff in the text. There's no API
change and no migration.

Previous behaviour (v0.1), kept below for reference:

The existing `POST /api/v1/requests` receives `{center_id, text}` as
before. `text` is the citizen's description **verbatim**, plus a confirmed
count only when the text doesn't already state it:

- no count in the text: `…\nعددنا N أفراد`;
- a different count in the text (the citizen corrected it):
  `تصحيح من المواطن: عددنا N\n…`.

Need types shown in the review are **not** sent as fields. The assessment
derives the need type from the text, as before.

## 5. Privacy

- Only the latest message and the structured context leave the browser.
  The description, earlier messages, center, location and identifiers never
  do.
- Express stores nothing from a turn and logs no message text.
- **Before a real provider receives citizen text, its data processing must
  be approved:** model vendor terms, region, retention, logging and
  training use. The text may contain personal, family or medical
  information.
- Use synthetic text in all testing.

## 6. Configuration (server only, never `VITE_`)

```bash
CONVERSATION_AI_PROVIDER=mock            # remote = the AI team's service
CONVERSATION_AI_REMOTE_BASE_URL=          # https only; http only on loopback
CONVERSATION_AI_REMOTE_TURN_PATH=/v1/conversation/turn
CONVERSATION_AI_REMOTE_HEALTH_PATH=/health
CONVERSATION_AI_REMOTE_API_KEY=           # 16–512 chars; required in production
CONVERSATION_AI_REMOTE_TIMEOUT_MS=2500    # 200–10000
```

These settings are independent of the `AI_*` assessment settings. An
invalid configuration stops the API at startup.

## 7. Connecting the real provider (later)

1. The AI team confirms this contract (section 9) and implements
   `/v1/conversation/turn`, plus `/health`.
2. The data processing is approved (section 5).
3. Test locally against the service on `http://127.0.0.1:<port>`:
   `CONVERSATION_AI_PROVIDER=remote`, plus the URL and key. Run
   `npm test --prefix server`; the fake service in
   `server/test/support/fake-ai-service.js` documents the expected
   behaviour.
4. Run a held-out evaluation with synthetic or approved data: intent, needs,
   count status and wrongly invented counts.
5. Set the variables on the server and restart. To disable, set
   `CONVERSATION_AI_PROVIDER=mock` and restart.
6. Watch the logs for `AI_*` codes. Answers that fall back are labelled
   `fallback`; the chat footer says "rules, not AI" unless a remote model
   answered.

## 8. Tests in MALAZ

| File                                                           | Covers                                                                                                                                                                                |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/test/conversation.provider.test.js`                    | multiple needs, Egyptian dialect, formal Arabic, Franco-Arabic, Arabic-Indic and Persian digits, family composition, implied counts, conflicts, self-corrections, removals, greetings |
| `server/test/conversation.service.test.js`                     | the policy, multi-message context, corrections, invalid JSON shapes, timeout, provider down, fallback, provenance                                                                     |
| `server/test/conversation.remote-api.test.js`                  | the HTTP adapter against a fake service, the route (strict validation, rate limit, no-store), configuration                                                                           |
| `client/src/chat/assistant.test.js`, `client/src/App.test.jsx` | browser state, minimal requests, the guided fallback, draft migration, a single submission                                                                                            |

## 9. Questions for the AI team

1. Do you confirm the endpoint, bearer auth, the 2.5 s deadline and the
   16 KiB limit?
2. Is the single-message context enough? If not, which minimal extra
   context do you need (for example the last assistant question), and why?
3. Can the model reliably separate `stated` from `proposed` counts, and
   avoid inventing counts?
4. Do you want to propose question wording (`next_question`), or should
   MALAZ's templates stay authoritative?
5. Which `provider` / `provider_version` values will you send, and when is
   `fallback_used` true?
6. Should the conversation and the assessment run in one service, or
   separately?
7. Data processing: vendor terms, region, retention, logging, and no use
   for training.
8. What held-out data and metrics will you report (intent, needs, count
   status, invented counts)?

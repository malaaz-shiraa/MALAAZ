# MALAZ citizen conversation — first implementation

> **Superseded in part.** The chat now understands free-form messages through
> `POST /api/v1/conversation/turn` (a deterministic provider today), with these
> guided questions kept as the fallback. See
> [conversation-contract.md](conversation-contract.md). The request text is now
> sent verbatim (a count is added, never cut out).

## Scope

This release adds an optional guided conversation at `/chat`. The existing citizen form at `/request` remains unchanged and is still available from the home page and the chat screen.

The first implementation is deliberately a deterministic conversation flow, not a language model. It gathers:

1. The citizen's original free-text description.
2. An optional people count, with Arabic-Indic and Persian digits accepted.
3. The citizen's selected active aid center, manually or using device-only geolocation.

The citizen sees a review step and must explicitly confirm before submission.

## Integration boundary

The chat does not create a separate backend, endpoint, database, request table, tracking code, or AI provider. On confirmation it uses the existing `POST /api/v1/requests` contract through `api.submitRequest`, including the existing `Idempotency-Key` behavior. The current MALAZ assessment pipeline therefore runs once as it does for a normal form submission, after citizen confirmation.

When a count is explicitly supplied in the chat, the request text includes a plain Arabic phrase (`عددنا N أفراد`) that the current deterministic assessment provider can parse. No separate untrusted `people_count` field is accepted from the browser.

## Offline and local draft behavior

- The conversation draft is stored in a dedicated IndexedDB database (`malaz-chat-drafts`), separate from the request outbox.
- The draft expires after 24 hours and can be deleted from the chat screen.
- The draft is deleted after the server confirms the request or the request is successfully queued offline.
- If submission is offline, the same existing request outbox and idempotent synchronizer are used.
- The scripted prompts work locally; center selection requires the active center list to be available (from the service-worker cache or network). If it is unavailable, the citizen can switch to the existing form.
- Geolocation is used only in the browser to calculate the nearest active center. Only the selected `center_id` is submitted.

## AI handoff

No chat text is sent to the AI team's service in this release. The AI team's current assessment-only contract is unchanged and is called only through the existing request submission flow. A future conversational provider needs a separately agreed contract for turn input, structured slots, safety behavior, timeouts, provenance, and retention before it can replace the deterministic script.

## Files

- `client/src/pages/ConversationPage.jsx` — chat UI, guided steps, review and submission.
- `client/src/chat/conversation.js` — deterministic input normalization.
- `client/src/chat/draft-store.js` — 24-hour IndexedDB draft persistence.
- `client/src/chat/*.test.js` — parser and draft-store tests.

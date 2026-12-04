# MALAZ PWA and offline architecture

## Scope

The citizen portal is an installable Arabic RTL PWA. PostgreSQL remains the
source of truth. IndexedDB is a temporary device-local queue; a locally saved
request is never presented as received by the NGO.

## Service worker lifecycle

`vite-plugin-pwa` builds `client/src/service-worker.js` with `injectManifest`.
The generated build precaches the application shell, local assets, icons, and
offline fallback. Registration is immediate, but a waiting update is activated
only after the citizen selects **تحديث الآن**. Activation removes obsolete
`malaz-*` caches and claims open clients.

**Icons.** `client/public/icons/malaz.svg` is the only source logo. Run
`node scripts/generate-icons.mjs` after changing it: it writes the square
`malaz-icon.svg`, `icon-192/512.png`, the maskable `icon-maskable-192/512.png`
(artwork inside the 80% safe circle, verified pixel by pixel),
`apple-touch-icon.png` and `client/public/favicon.ico`, all on the logo's own
background colour, never stretched or cropped. The manifest lists them in
`client/src/pwa/config.js`. The source logo and the large PNGs aren't
precached (`globIgnores` in `vite.config.js`). When cached public data
changes shape, bump `PUBLIC_API_CACHE_NAME` (now `malaz-public-api-v2`) so
old entries are dropped at activation.

Background Sync registers the `malaz-sync-requests` tag where supported. The
service worker only notifies open clients; request bodies remain in IndexedDB
and synchronization uses the same foreground service. Startup, `online`, page
visibility, and manual retry work without Background Sync.

## Cache policy

| Resource                        | Strategy                       | Privacy rule                                                   |
| ------------------------------- | ------------------------------ | -------------------------------------------------------------- |
| Application shell/static assets | Prec Cache First               | Versioned with the production build                            |
| Emergency guide API             | Network First, cached fallback | Cached responses retain review warnings and are labeled stale  |
| Public centers API              | Network First, cached fallback | Cached responses are explicitly labeled stale                  |
| Citizen request API             | Never cached                   | POST responses and request text never enter Cache Storage      |
| Tracking lookup                 | Never cached                   | Tracking results and codes remain outside Cache Storage        |
| Staff APIs/authentication       | Never cached                   | Private operational data is excluded                           |
| Donations and statistics        | Never cached                   | Donation receipts and live figures always come from the server |

Only successful JSON guide/center responses enter the public runtime cache.
Errors are not cached. A cached API response receives `X-Malaz-Cache: stale`,
which the UI converts into a visible warning. Navigation falls back to the
cached SPA shell, then `offline.html` if the shell has never been cached.
Static cache matching ignores the development server's `Vary: Origin` header;
cache scope and exact same-origin URLs still prevent cross-origin reuse.

## IndexedDB schema

Database: `malaz-offline`, version 1. Store: `pending-requests`.

Each record contains:

- local UUID;
- center UUID and citizen text;
- original UUID v4 idempotency key;
- SHA-256 payload fingerprint used only for local duplicate prevention;
- creation and seven-day expiration timestamps;
- status, attempt count, optional next-attempt time;
- safe error kind/code without server details or sensitive values.

It never contains GPS coordinates, tracking codes, credentials, HMAC secrets,
or server environment data. Request text is necessarily stored unencrypted by
the browser: IndexedDB is origin-isolated but not protection against a
compromised device, browser profile, extension, or XSS. Citizens are warned not
to clear site data before synchronization.

## Queue lifecycle

1. Validate center, text, and idempotency UUID before insertion.
2. Repeated clicks with the same active payload return the existing entry.
3. Preserve the first idempotency key across every retry and reload.
4. Mark the entry `syncing` before network submission.
5. Delete it only after a definitive successful first response or replay.
6. Keep retryable failures with a safe classification and next-attempt time.
7. Keep permanent validation/conflict failures for citizen review.
8. At seven days, mark the entry expired and never submit it automatically.
9. Explicit “create a new attempt” creates a new key and record before removing
   the expired record, so a storage failure cannot silently lose the text.

Tracking codes from successful synchronization live only in React memory for
immediate display. They are not written back into the queue.

## Synchronization and retry

Only one synchronization run is active in a browser context. Where supported,
the Web Locks API extends that lock across tabs of the same origin; server-side
idempotency remains the final duplicate barrier. A record left `syncing` after a
tab crash is safely retried with its original key. Entries are processed
independently so one failure does not block later entries.

- Network and HTTP 5xx: exponential delay, capped at one hour.
- HTTP 429: honor `Retry-After` when supplied; otherwise use backoff.
- Validation 4xx: mark `needs_review` and stop automatic retries.
- Idempotency mismatch/expired response: mark `conflict`; never generate a key.
- Unknown errors: treat as retryable network failure, never as success.
- HTTP success/replay: remove only after response confirmation and show the
  returned tracking code in the current UI session.

The server's 30-day retry and 90-day record-retention windows remain independent
from the browser's seven-day queue expiry.

## Browser limitations

Background Sync and install prompts vary by browser and platform. Foreground
event triggers remain the supported fallback. Storage may be evicted under
device pressure or private-browsing rules. Quota and initialization failures are
shown to the citizen; MALAZ does not claim local persistence when insertion
fails. Installation and service workers require HTTPS outside localhost.

## Build-tool residual risk

The pinned `vite-plugin-pwa@2.0.0` is the current maintained release and is used
only during the frontend build. Its `workbox-build@7.4.1` dependency currently
pulls `glob@11.1.0` and `minimatch@10.2.6`, covered by
`GHSA-3g3m-2fjr-6pw4` and `GHSA-g3hv-75wg-m249`. MALAZ supplies fixed,
version-controlled glob patterns and does not expose this build pipeline to
citizen input. As checked on 2026-11-28, `vite-plugin-pwa@2.0.0` and its required
`workbox-build@7.4.1` are still the latest compatible releases. Patched
`glob@14.0.6` and `minimatch@11.0.9` are outside Workbox's declared major-version
ranges. npm's proposed fix is a major downgrade to `vite-plugin-pwa` 1.1.0, so
no forced fix or unverified override is applied. Track an upstream patched
Workbox/plugin release and keep build jobs isolated from untrusted repositories.

## Verification

Run a production preview because service workers are disabled in ordinary Vite
development mode:

```bash
npm run build
npm run preview --workspace client -- --host 127.0.0.1
```

Visit once online, verify the manifest and service worker in browser developer
tools, then switch the Network panel to Offline. Confirm the shell, cached guide,
and cached centers load with stale warnings. Submit a request offline, reload,
open `/offline-requests`, restore connectivity, and confirm exactly one server
request using the original `Idempotency-Key`.

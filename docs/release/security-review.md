# Security review (release preparation and public launch, 4 Dec 2026)

> **Public launch update (v1.2.0).** §2.1, §2.2, §3.1, §3.2 and §4 were
> resolved for the launch of https://malaaz.0xcode7.xyz. The changes are
> marked **Resolved** below. The production host itself is described in
> [production-deployment.md](production-deployment.md).

**Scope.** The whole repository at the release-preparation commits, the
running demo (read-only checks) and the throwaway test stacks.

**Method.**

- Source review of every module.
- Behaviour checks in the server and RBAC test suites.
- Real-Chrome end-to-end checks (`tests/browser/e2e.mjs`).
- `npm audit` and the secret scan.

No live Gemini call was made and no existing database was modified.

Earlier, still-valid detail: `docs/security/staff-authentication.md` and
`docs/security/data-retention.md`.

## Summary

The application-level controls are sound. Server-side RBAC, organization
isolation, CSRF, Argon2id, HMAC tracking codes, idempotency, private
responses never cached and sanitized errors are all implemented and
tested.

**Resolved for the public launch (v1.2.0):**

- data licensing and the published phone numbers (§3);
- the staff password policy (§2.2; MFA deliberately deferred, see there);
- the web origin's security headers, served by nginx (§4).

**Still open:** multi-instance rate limiting (§2.5; production runs one
instance, which is correct), and the smaller items in §2.3, §2.4, §2.6 to
§2.8.

## 1. Controls verified

| Area                      | Implementation                                                                                                                                                                                                                   | Evidence                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Password hashing          | Argon2id (`server/src/modules/auth/auth.service.js`). A dummy hash for unknown users equalizes timing.                                                                                                                           | `auth.service.test.js`                                                               |
| Sessions                  | 256-bit random token; only its digest is stored. HttpOnly, `SameSite=Strict`, `Secure` in production; 8 hours; revoked on logout, on password change (all sessions) and by an administrator.                                     | `authorization.test.js`, `production-hardening.test.js`                              |
| CSRF                      | Double-submit cookie plus `X-CSRF-Token`, compared to a digest stored with the session (timing-safe), on every staff mutation.                                                                                                   | `authorization.test.js`, e2e (all staff actions go through it)                       |
| CORS                      | None: the API is same-origin only. Cross-origin browsers can't send credentials.                                                                                                                                                 | `app.js` (no CORS middleware)                                                        |
| RBAC                      | Permissions per role on the server. Organization scope comes from the session, never from the client. Platform-only actions (reopen, donor list, administration) are checked before any lookup, so there is no existence oracle. | `rbac-matrix.api.test.js` (role × own, foreign, unowned and missing), e2e workflow 4 |
| Organization isolation    | Queries are filtered by the actor's organizations. Other organizations' requests return 404 on read and 403 on platform-only actions.                                                                                            | RBAC matrix, e2e (partner)                                                           |
| Validation                | zod on every body and query (`middleware/validate.js`); unknown keys rejected (`.strict()`); 100 KB JSON limit.                                                                                                                  | API tests                                                                            |
| SQL injection             | Prisma parameterized queries and tagged `$queryRaw`. The one `$executeRawUnsafe` is the constant `SET TRANSACTION READ ONLY`.                                                                                                    | grep of `server/`                                                                    |
| XSS                       | React escaping; no `dangerouslySetInnerHTML`. The API sends `Content-Security-Policy: default-src 'none'` and `nosniff` on JSON. Map attribution HTML is a build-time setting, not user input.                                   | grep of `client/src`                                                                 |
| Tracking codes            | HMAC-derived; only the digest is stored. Submitted in POST bodies, never URLs; redacted from logs. Lookup limited to 10 per minute per IP, plus a global failure budget for short codes.                                         | `tracking-contract.test.js`, `tracking-short*.test.js`                               |
| Idempotency               | Keys are HMAC-hashed. A replay returns the first response; the same key with another body → 409. Concurrency-safe (unique constraint plus serializable retry). Retention 90 days.                                                | `idempotency*.test.js`, `finance.database.test.js`, e2e (concurrent donations)       |
| Donor privacy             | Donor names: `GET /donations`, platform admins only. Finance dashboards and public statistics carry no donor fields.                                                                                                             | RBAC matrix, `stats.test.js`, e2e                                                    |
| Public statistics         | Aggregates only (totals, by need type, channel, center and day; shortages). No donor, request text, tracking code or contact field. `Cache-Control: no-store`.                                                                   | e2e key scan, `stats.test.js`                                                        |
| PWA caching               | The service worker caches only the app shell and public `GET /centers` and `/guide`. Staff, tracking, donation, statistics and submission responses are never cached; staff chunks aren't precached.                             | e2e cache inspection after visiting staff pages (0 private entries)                  |
| Error handling            | 5xx → generic message plus `requestId`; the stack is logged server-side. 4xx → code and message only.                                                                                                                            | `api.test.js`                                                                        |
| Logging                   | pino JSON. Cookies, CSRF tokens, idempotency keys, passwords, request text and tracking codes are redacted. The AI service logs sanitized error codes only; Gemini messages are stripped of keys and URLs.                       | `app.js` redact list, `ai/assess_core.py`                                            |
| AI service authentication | Bearer token, 32–512 characters, constant-time comparison. 32 KB body limit; JSON only. `/health` reveals Gemini state only to authenticated callers. It should never be exposed publicly.                                       | `ai/tests/test_assess_api.py`                                                        |
| AI fallback               | Remote failures (timeout, error, invalid output) fall back to local rules, with provenance stored. Redirects are refused; response size is capped.                                                                               | `ai.resilient.test.js`, `ai.remote.test.js`, `ai-service.contract.test.js`           |
| Prompt injection          | Model output is never trusted: strict schema validation, enums and bounded numbers. The chatbot can only fill fixed slots, and the citizen confirms before submission. Staff decide the final priority.                          | `conversation.policy` tests, `docs/ai/conversation-contract.md`                      |
| Gemini key                | Only in `ai/.env` (ignored by Git, mode 600) or the process environment. Never sent to the API or the browser. `GEMINI_ENABLED` can't be set from the file.                                                                      | `check:secrets`, `ai/tests/test_local_config.py`                                     |
| Database integrity        | 60 constraints; immutability triggers on history and audit; a least-privilege runtime role (the API can't disable triggers).                                                                                                     | `db:verify-constraints`, `request-history.database.test.js`                          |
| Secrets in Git            | `npm run check:secrets` passes. The only key-like strings in history are fake test keys and detection patterns.                                                                                                                  | scan of 4 Dec 2026                                                                   |
| Production configuration  | Missing or short HMAC keys stop startup in production. AI URLs must be https (http only for loopback) and carry no credentials. HSTS is sent in production.                                                                      | `production-hardening.test.js`                                                       |

## 2. Remaining risks

### 2.1 Data and licensing

**Resolved** for the launch; see §3.

### 2.2 Staff password policy

**Resolved (v1.2.0).** `server/src/security/password-policy.js` applies to
every **new** password: account creation, password change, the
administrator bootstrap and the reset script.

- At least 12 characters (counted as characters, not bytes), at most 256
  (bounds the Argon2 cost). No composition rules, following NIST SP
  800-63B.
- Rejected: common and trivially guessable passwords (a deny-list,
  compared after Unicode normalization, with Arabic-Indic and Persian
  digits read as ASCII digits and separators ignored), fewer than 5
  distinct characters, and passwords that contain the username.
- A new password must differ from the current one. A change revokes every
  session of the account. Staff can change their own password from the
  staff header (**كلمة المرور**).
- Existing passwords keep working at login and are checked again only
  when changed. **Operators should change any password set before
  v1.2.0** that doesn't meet the policy.
- The browser checks the same rules for immediate feedback; the server
  is authoritative.

**MFA: deliberately not implemented in v1.2.0.** A safe TOTP or WebAuthn
second factor needs, at minimum:

- second-factor secrets encrypted at rest with a key outside the database,
  with its own backup and rotation story;
- enrollment that proves possession before activation, and one-time
  recovery codes stored as hashes;
- an audited administrator reset path, so a lost device can't lock out
  the only platform administrator (production has one);
- its own attempt limits (a 6-digit code is brute-forceable without
  them), replay protection inside the time window, and clock-skew
  handling;
- UI, tests and operator documentation for all of the above.

Doing that under launch time pressure would have produced exactly the
improvised authentication the launch brief forbids. Until it's built and
reviewed, the compensating controls are: the 12-character policy, Argon2id,
5 login attempts per 15 minutes per IP, an origin that only Cloudflare can reach,
`SameSite=Strict` HttpOnly sessions
of 8 hours, CSRF on every mutation, session revocation on password change,
and the audit log. **Recommendation:** implement WebAuthn (passkeys) or
TOTP for platform administrators first, as a reviewed change.

### 2.3 Login lockout behind shared networks

The login limit is 5 attempts per 15 minutes **per IP**. Staff behind one
NAT or proxy share that budget, so one mistyping colleague can lock the
office out for 15 minutes. With a wrong `TRUST_PROXY`, everyone shares one
budget.

**Recommendation:** combine a per-account limit with a looser per-IP
limit (see §2.5).

### 2.4 Daily donation totals

`/stats/public` publishes `donationsByDate`. On a day with a single
donation, its exact amount is public (never the donor).

**Recommendation** (business decision): merge days with fewer than N
donations (for example 3) into a neighbouring period, or publish weekly
totals.

### 2.5 Rate limits are per process

`server/src/middleware/rate-limit.js` keeps fixed-window counters in
memory:

| Endpoint                  | Limit per IP                          |
| ------------------------- | ------------------------------------- |
| `POST /auth/login`        | 5 / 15 min                            |
| `POST /requests`          | 5 / min                               |
| `POST /tracking/lookup`   | 10 / min (+ short-code global budget) |
| `POST /donations`         | 10 / min                              |
| `GET /stats/*`            | 60 / min                              |
| `POST /conversation/turn` | 40 / min                              |
| `/ai/*` (staff)           | 30 / min                              |

With N API instances each limit is effectively N times larger, and
counters reset on restart. **One instance is correct today**, and
production runs exactly one (`malaaz-api` under systemd). The client IP is
correct there: nginx accepts `CF-Connecting-IP` only from Cloudflare's
ranges (`real_ip`), forwards it as the single `X-Forwarded-For` hop, and
the API trusts one hop (`TRUST_PROXY=1`). Before
scaling out, provide a shared store and wire it in.

The required interface (one method, atomic) is:

```js
// Increment the counter for `key` in the window that contains `now`.
// Must be atomic across instances. Returns the count after increment and
// when the window ends.
async function hit(key, { windowMs, now }) → { count, resetAt }
```

A Redis implementation is `INCR` plus `PEXPIRE` on the first hit, in one
`MULTI` or a Lua script. PostgreSQL also works (an `INSERT … ON CONFLICT
DO UPDATE` on a small unlogged table). Requirements:

- keys are `<limiter name>:<client IP>`;
- the IP is correct only with the right `TRUST_PROXY`;
- if the store is down, fail open for citizen endpoints and fail closed
  for login.

The tracking short-code guard (`security/tracking-lookup-guard.js`)
needs the same treatment. Short codes are a demo setting, though.

Alternatively, enforce the limits at the edge (reverse proxy, WAF or
CDN), keyed by client IP and path, and keep the in-process limits as a
second layer.

### 2.6 Key rotation

Only one key version is wired for tracking derivation, import tracking
and idempotency. Rotation needs multi-version support in code first
(security-sensitive; needs review). Back up the keys:
[environment-variables.md](environment-variables.md).

### 2.7 Dependencies (`npm audit`, 4 Dec 2026)

8 findings, all in tooling or install-time paths. None is in the
request path:

| Package                                    | Severity | Path                                                         | Exposure                                                                                                                                              |
| ------------------------------------------ | -------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `effect` (via `@prisma/config` → `prisma`) | high     | Prisma **CLI** (devDependency)                               | Migration tooling only; the runtime client doesn't use it. The suggested fix downgrades Prisma to 6, so wait for a Prisma 7 patch.                    |
| `cross-spawn` 7.0.6                        | critical | `eslint`, `argon2` → `cross-env` (install scripts), `prisma` | Command injection **on Windows only**, when spawning `.bat` or `.cmd` files. Not reachable on Linux servers. Update with the next dependency refresh. |
| `glob`, `minimatch` (via `workbox-build`)  | moderate | `vite-plugin-pwa` (build time)                               | Build machine only.                                                                                                                                   |

### 2.8 Smaller items

- **Anonymous `GET /auth/me` returns 401.** This is the session probe
  of the citizen pages and is expected; it appears in the browser
  console.
- **Short tracking codes (`MZ-XXXX`) are guessable.** They are a demo
  setting; production must keep `MALAZ_TRACKING_CODE_FORMAT=long` (the
  default).
- **`ai/classifier.py` calls `load_dotenv()` when it's imported.** The
  service imports it lazily, for the shared prompt, at the first
  assessment. That loads **every** key in `ai/.env` into the process
  environment, bypassing the allow-list in `local_env.py`.
  - **Impact is low:** settings, including `GEMINI_ENABLED` and the
    token, are read once at startup, before that import, so a value in
    the file can't switch Gemini on.
  - **It did make one test silently depend on a developer's real key**
    (fixed in `ai/tests/test_assess_api.py`).
  - **Recommendation** for the AI team: move `SYSTEM_PROMPT` to a
    module without side effects, or drop the `load_dotenv()` calls from
    `classifier.py` and `llm_classification.py`.
- **Backups contain request text and password hashes.** Encrypt them
  (see [database-operations.md](database-operations.md)).

## 3. Real-world data and the public demonstration

The data baseline (`data/README.md`, commit `0f3a454`) is synthetic for
requests, donations and the 12 aid centers. **483 centers are real
OpenStreetMap places**: 226 hospitals, 131 clinics and 126 water points.

1. **Resolved (v1.2.0):** the center list and every OSM-derived detail
   page now show "بيانات المراكز © مساهمو OpenStreetMap" with links to
   https://www.openstreetmap.org/copyright and the ODbL
   (`client/src/components/DataAttribution.jsx`). Still to do: record the
   OSM extract date in `data/README.md` when it's known.

   _Original finding:_ **ODbL attribution is incomplete.** The OSM attribution appears only
   on the map tiles (`client/src/lib/map-tiles.js`). The center list,
   detail pages and nearest-center selection show OSM-derived data
   without crediting it. ODbL requires credit wherever the data is
   publicly used. If the derived database is distributed, it must also
   be offered under ODbL.
   **Needed before any public launch:** a visible line such as
   "بيانات المراكز © مساهمو OpenStreetMap، متاحة بترخيص ODbL", linked
   to https://www.openstreetmap.org/copyright, on the center list and
   detail pages. Also record the OSM extract date in `data/README.md`.
   The exact wording and placement need product and legal sign-off, so
   it was not added silently.

2. **Published phone numbers.** 72 centers have a phone number:
   - 12 aid centers with the synthetic demo number 23202;
   - 60 OSM hospitals and clinics, of which **29 look like Egyptian
     mobile numbers** (10 hospitals, 19 clinics).

   For small private clinics, a mobile number may be a doctor's personal
   phone. They are public on OSM, but republishing them in a humanitarian
   app widens their exposure.

   **Resolved (v1.2.0):** the 29 records whose every number is a mobile
   number are no longer published (`centers.phone_public = false`). The
   numbers are kept in `phone_raw` and are visible to platform
   administrators, who can publish a number once it's verified. Nothing
   was deleted. **Remaining decision:** 12 OSM records mix a landline with
   a mobile number and stay public; review them one by one.

   The 12 synthetic aid centers are now flagged `is_demonstration` and are
   never shown publicly or offered to citizens (see
   `docs/database/business-rules.md`, "Public launch rules").

3. **Do not use in a public demonstration:**
   - real staff passwords (demo accounts are provisioned with private,
     random or typed passwords; never show `demo-accounts.tsv`);
   - the Gemini key and service tokens;
   - any real citizen's text (the demo sends Gemini **synthetic
     messages only**);
   - production tracking codes;
   - backups.

   The synthetic donor names ("first name + initial") are acceptable
   but appear only to platform administrators.

4. **Statuses and phone numbers of real hospitals and clinics may be out
   of date.** The UI should not present them as verified. The emergency
   guide already labels 23202 as "رقم تجريبي".

## 4. Hosting-dependent controls

**Resolved for production (v1.2.0):** nginx serves all of the following on
https://malaaz.0xcode7.xyz (snippet `malaaz-security-headers.conf`; see
[production-deployment.md](production-deployment.md)). The origin accepts
only Cloudflare's addresses, and Cloudflare runs in Full (Strict) mode
against a Let's Encrypt certificate.

The code sends its own headers on API responses. The **web origin**
(static files) needs these from the hosting layer:

- `Strict-Transport-Security: max-age=31536000; includeSubDomains`, HTTPS only, with HTTP redirected.
- `Content-Security-Policy`, starting from:
  `default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`
  (add the tile host if you change providers). **Test it with the
  browser suites first.** Leaflet sets inline styles, which is why
  `style-src` includes `'unsafe-inline'`.
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and
  `Referrer-Policy: strict-origin-when-cross-origin`. That referrer
  policy is required by the OSM tile policy.
- `Cache-Control: no-cache` for `index.html` and `service-worker.js`.
  Hashed assets can use `max-age=31536000, immutable`.
- TLS termination, and the `TRUST_PROXY` hop count matched to the real
  proxy chain.
- The AI service and PostgreSQL must be reachable only on a private
  network or loopback.

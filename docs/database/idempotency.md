# Citizen request idempotency

## Contract and lifecycle

Each logical citizen submission carries a UUID v4 `Idempotency-Key`. The server
normalizes it, computes a versioned HMAC-SHA-256 digest, and fingerprints the
canonical `center_id` and request text. Raw keys and raw tracking codes are never
stored or logged.

The first request creates the assistance request, initial status history, two AI
assessments, tracking lookup digest, and idempotency record in one serializable
transaction. An identical retry within 30 days returns the original public
result without invoking AI again. A changed payload is rejected. A retry after
30 days is rejected, while the record remains available for collision protection
and audit until the 90-day cleanup boundary. The future IndexedDB queue will
expire pending entries after 7 days; that queue is outside Milestone 8A.

## Cryptographic separation

Three secrets have distinct purposes and domains:

- tracking lookup HMAC: hashes the public tracking code for database lookup;
- idempotency HMAC: hashes the client idempotency key for record lookup;
- tracking derivation HMAC: deterministically derives the public tracking code
  from the normalized key.

The derivation input excludes request text. All secrets must decode from Base64
to at least 32 random bytes and are configured outside Git. Key-version columns
make every persisted digest or derivation explicit. Never reuse a secret across
these domains.

## Rotation

Rotation must be coordinated, never silent. A previous idempotency and tracking
derivation key must remain available for the full 90-day record-retention period
before it is removed. The current configuration exposes one active key per
domain; therefore operators must not increment either version until retained-key
resolution is implemented and tested. Tracking lookup already follows its own
retained-key policy. A missing persisted key version fails closed rather than
creating another request.

## Failure and concurrency behavior

- No database row is committed if validation, center eligibility, AI, or any
  insert fails.
- Concurrent identical keys converge on the unique digest and replay one request.
- Different keys create independent requests even when their payloads match.
- A deterministic tracking-digest match without replay metadata fails closed;
  this protects against a duplicate after cleanup or partial operational loss.
- Retryable transport failures use the same key. Payload errors, mismatch, and
  expiry are permanent for that attempt.

## Maintenance

`npm run db:cleanup-idempotency --workspace server -- --confirm-idempotency-cleanup`
deletes only idempotency records older than 90 days. It does not delete requests,
history, or AI assessments. The command is intentionally explicit and must be
scheduled only after database backups and key-retention policy are aligned.

The managed migration is
`server/prisma/migrations/20261127183000_idempotency_foundation/migration.sql`.
It adds one table, one foreign key, required unique constraints and indexes, and
five manually maintained CHECK constraints. Future Prisma migrations must keep
those checks and `db:verify-constraints` must continue to validate all 42 checks.

## Donations

`POST /donations` uses the same contract (migration
`20261203120000_donation_idempotency`, table `donation_idempotency_records`):
a UUID v4 `Idempotency-Key`, an HMAC-SHA-256 digest under a separate domain
(`MALAZ:donation-idempotency-key:v<n>`, so a request key and a donation key
never collide), and a SHA-256 fingerprint of the validated donation (amount in
piasters, channel, donor fields, earmarks). The donation and its record are
written in one transaction. That transaction is **read committed**, not
serializable: the unique key digest alone prevents duplicates (a concurrent
same-key submission fails on it, retries and replays the winner), while
serializable isolation made unrelated concurrent donations abort each other
through index predicate locks. With the PostgreSQL driver adapter a unique
violation names its index in `meta.driverAdapterError`, not `meta.target`;
`server/src/lib/prisma-errors.js` reads both. The cleanup command removes
donation records older than 90 days too, never the donations.

## Privacy limits

The server stores a digest of a random identifier and a one-way payload
fingerprint, not request text in the idempotency table. The assistance request
still contains the operational Arabic text under the existing access and
retention policy. HMACs and hashes reduce accidental disclosure but do not make
browser or server storage immune to a compromised endpoint or device.

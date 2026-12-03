-- Duplicate-submission protection for public donations (POST /donations),
-- following the request idempotency design (idempotency_records).
--
-- Additive only: one new table. No existing row or table is changed. A
-- retried submission with the same Idempotency-Key finds its record and
-- gets the original donation back; the unique key digest makes concurrent
-- identical submissions create exactly one donation. Only an HMAC digest
-- of the key and a SHA-256 fingerprint of the payload are stored.

CREATE TABLE "donation_idempotency_records" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key_digest" BYTEA NOT NULL,
    "key_version" SMALLINT NOT NULL,
    "payload_fingerprint" BYTEA NOT NULL,
    "donation_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "donation_idempotency_records_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "donation_idempotency_records_key_digest_key" ON "donation_idempotency_records"("key_digest");

CREATE UNIQUE INDEX "donation_idempotency_records_donation_id_key" ON "donation_idempotency_records"("donation_id");

CREATE INDEX "donation_idempotency_records_expires_at_idx" ON "donation_idempotency_records"("expires_at");

CREATE INDEX "donation_idempotency_records_created_at_idx" ON "donation_idempotency_records"("created_at");

ALTER TABLE "donation_idempotency_records"
ADD CONSTRAINT "donation_idempotency_records_donation_id_fkey"
FOREIGN KEY ("donation_id") REFERENCES "donations"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

-- Verified by server/scripts/verify-database-constraints.js.
ALTER TABLE "donation_idempotency_records"
ADD CONSTRAINT "donation_idempotency_records_key_digest_length_check"
CHECK (octet_length("key_digest") = 32);

ALTER TABLE "donation_idempotency_records"
ADD CONSTRAINT "donation_idempotency_records_key_version_check"
CHECK ("key_version" > 0);

ALTER TABLE "donation_idempotency_records"
ADD CONSTRAINT "donation_idempotency_records_payload_fingerprint_length_check"
CHECK (octet_length("payload_fingerprint") = 32);

ALTER TABLE "donation_idempotency_records"
ADD CONSTRAINT "donation_idempotency_records_expiration_order_check"
CHECK ("expires_at" > "created_at");

-- CreateTable
CREATE TABLE "idempotency_records" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key_digest" BYTEA NOT NULL,
    "key_version" SMALLINT NOT NULL,
    "payload_fingerprint" BYTEA NOT NULL,
    "tracking_derivation_key_version" SMALLINT NOT NULL,
    "request_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_records_key_digest_key" ON "idempotency_records"("key_digest");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_records_request_id_key" ON "idempotency_records"("request_id");

-- CreateIndex
CREATE INDEX "idempotency_records_expires_at_idx" ON "idempotency_records"("expires_at");

-- CreateIndex
CREATE INDEX "idempotency_records_created_at_idx" ON "idempotency_records"("created_at");

-- AddForeignKey
ALTER TABLE "idempotency_records"
ADD CONSTRAINT "idempotency_records_request_id_fkey"
FOREIGN KEY ("request_id") REFERENCES "assistance_requests"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

-- Custom integrity constraints are maintained in managed migration SQL and
-- verified by server/scripts/verify-database-constraints.js.
ALTER TABLE "idempotency_records"
ADD CONSTRAINT "idempotency_records_key_digest_length_check"
CHECK (octet_length("key_digest") = 32);

ALTER TABLE "idempotency_records"
ADD CONSTRAINT "idempotency_records_key_version_check"
CHECK ("key_version" > 0);

ALTER TABLE "idempotency_records"
ADD CONSTRAINT "idempotency_records_payload_fingerprint_length_check"
CHECK (octet_length("payload_fingerprint") = 32);

ALTER TABLE "idempotency_records"
ADD CONSTRAINT "idempotency_records_tracking_derivation_key_version_check"
CHECK ("tracking_derivation_key_version" > 0);

ALTER TABLE "idempotency_records"
ADD CONSTRAINT "idempotency_records_expiration_order_check"
CHECK ("expires_at" > "created_at");

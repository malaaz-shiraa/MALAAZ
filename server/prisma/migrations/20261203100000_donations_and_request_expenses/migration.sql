-- Donations and request expenses (data schema v1, malaz-data-schema.md).
--
-- Additive only: two enums, one table, two nullable columns and their
-- CHECK constraints. No existing row is changed: every existing request and
-- history row keeps amount_spent = NULL, which every new constraint allows
-- (requests delivered before this migration simply have no recorded
-- expense). The append-only triggers on request_status_history are kept.

CREATE TYPE "donation_channel" AS ENUM (
  'vodafone_cash',
  'etisalat_cash',
  'orange_cash',
  'instapay',
  'bank_transfer',
  'card',
  'in_kind'
);

CREATE TYPE "donor_type" AS ENUM (
  'individual',
  'organization',
  'company',
  'government'
);

-- Expense recorded when a request is delivered (EGP). Only a delivered
-- request may carry one; reopening clears it.
ALTER TABLE "assistance_requests"
  ADD COLUMN "amount_spent" DECIMAL(12, 2),
  ADD CONSTRAINT "assistance_requests_amount_spent_check"
    CHECK ("amount_spent" IS NULL OR ("amount_spent" > 0 AND "status" = 'delivered'));

-- The same amount on the delivery's history row, as audit evidence.
ALTER TABLE "request_status_history"
  ADD COLUMN "amount_spent" DECIMAL(12, 2),
  ADD CONSTRAINT "request_status_history_amount_spent_check"
    CHECK ("amount_spent" IS NULL OR ("amount_spent" > 0 AND "to_status" = 'delivered'));

CREATE TABLE "donations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "source_id" TEXT,
  "amount" DECIMAL(12, 2) NOT NULL,
  "channel" "donation_channel" NOT NULL,
  "donor_type" "donor_type" NOT NULL,
  "donor_name" TEXT,
  "country" TEXT NOT NULL,
  "earmark_need_type" "need_type",
  "earmark_center_id" UUID,
  "in_kind_description" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "donations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "donations_source_id_nonempty_check"
    CHECK ("source_id" IS NULL OR btrim("source_id") <> ''),
  CONSTRAINT "donations_amount_positive_check" CHECK ("amount" > 0),
  CONSTRAINT "donations_donor_name_nonempty_check"
    CHECK ("donor_name" IS NULL OR btrim("donor_name") <> ''),
  CONSTRAINT "donations_country_nonempty_check" CHECK (btrim("country") <> ''),
  -- An in-kind donation is described; any other channel is not.
  CONSTRAINT "donations_in_kind_description_check"
    CHECK (("channel" = 'in_kind') = ("in_kind_description" IS NOT NULL AND btrim("in_kind_description") <> ''))
);

CREATE UNIQUE INDEX "donations_source_id_key" ON "donations"("source_id");
CREATE INDEX "donations_created_at_idx" ON "donations"("created_at" DESC);
CREATE INDEX "donations_channel_idx" ON "donations"("channel");
CREATE INDEX "donations_earmark_need_type_idx" ON "donations"("earmark_need_type");
CREATE INDEX "donations_earmark_center_idx" ON "donations"("earmark_center_id");

ALTER TABLE "donations"
  ADD CONSTRAINT "donations_earmark_center_id_fkey"
  FOREIGN KEY ("earmark_center_id") REFERENCES "centers"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

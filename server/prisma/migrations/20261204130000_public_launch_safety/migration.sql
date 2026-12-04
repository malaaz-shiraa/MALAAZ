-- Public launch safety (v1.2.0). Additive: no row is deleted, no existing
-- value is overwritten except the two new flags, which are backfilled from
-- data already in the table. Every statement is reversible by hand (see
-- docs/release/rollback-plan.md).
--
-- 1. New administrative audit actions for platform-admin center management.
-- 2. centers.is_demonstration: the synthetic aid centers shipped with the
--    dataset (source 'manual', managed by "ملاذ") are flagged, never shown to
--    the public and never offered for routing.
-- 3. centers.phone_public: an OpenStreetMap phone made only of Egyptian
--    mobile numbers is unverified and may be a private person's; it is kept
--    in phone_raw but not published until an administrator verifies it.
-- 4. Pending triage: a citizen request may be received without a center when
--    no verified aid center is available. It must get a center (reassign)
--    before it can be accepted or delivered. Assignment history records the
--    first assignment with an empty previous center.

ALTER TYPE "administrative_audit_action" ADD VALUE IF NOT EXISTS 'center_created';
ALTER TYPE "administrative_audit_action" ADD VALUE IF NOT EXISTS 'center_updated';

ALTER TABLE "centers"
    ADD COLUMN "is_demonstration" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "phone_public" BOOLEAN NOT NULL DEFAULT true;

UPDATE "centers"
SET "is_demonstration" = true
WHERE "source" = 'manual'
  AND "managed_by" = 'ملاذ'
  AND "center_type" = 'aid_center';

-- Same rule as server/src/modules/centers/center-classification.js.
UPDATE "centers" AS c
SET "phone_public" = false
WHERE c."source" = 'osm'
  AND c."phone_raw" IS NOT NULL
  AND btrim(c."phone_raw") <> ''
  AND NOT EXISTS (
      SELECT 1
      FROM regexp_split_to_table(c."phone_raw", '[;,/]') AS part(value)
      WHERE regexp_replace(part.value, '[^0-9+]', '', 'g') !~ '^(\+?20|0020)?0?1[0125][0-9]{8}$'
  );

CREATE INDEX "centers_public_type_status_idx"
    ON "centers" ("is_demonstration", "center_type", "operational_status");

ALTER TABLE "assistance_requests" ALTER COLUMN "center_id" DROP NOT NULL;
ALTER TABLE "assistance_requests"
    ADD CONSTRAINT "assistance_requests_center_required_check" CHECK (
        "center_id" IS NOT NULL OR "status" IN ('new', 'rejected', 'cancelled')
    );

ALTER TABLE "request_assignment_history" ALTER COLUMN "previous_center_id" DROP NOT NULL;

-- Separate center verification, supported assistance categories, and request
-- organization assignment from center organization ownership and operational status.
-- Additive migration: preserves all existing center, organization, request, and
-- audit records and triggers.

CREATE TYPE "center_verification_status" AS ENUM ('verified', 'awaiting_verification');

ALTER TYPE "administrative_audit_action" ADD VALUE IF NOT EXISTS 'center_verification_changed';
ALTER TYPE "administrative_audit_action" ADD VALUE IF NOT EXISTS 'center_categories_changed';
ALTER TYPE "administrative_audit_action" ADD VALUE IF NOT EXISTS 'request_organization_assigned';

ALTER TABLE "centers"
  ADD COLUMN "verification_status" "center_verification_status" NOT NULL DEFAULT 'awaiting_verification',
  ADD COLUMN "verification_note" TEXT,
  ADD COLUMN "verification_updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "supported_need_types" "need_type"[] NOT NULL DEFAULT ARRAY[]::"need_type"[];

-- Existing non-demonstration operational facilities were authorized as the
-- verified operational dataset; demonstration and any future unverified records
-- remain awaiting_verification by default.
UPDATE "centers"
SET "verification_status" = 'verified'
WHERE "is_demonstration" = false;

-- Backfill supported assistance categories strictly from facility center_type
-- (never by facility name).
UPDATE "centers"
SET "supported_need_types" = ARRAY['water']::"need_type"[]
WHERE "center_type" = 'water_point';

UPDATE "centers"
SET "supported_need_types" = ARRAY['medical']::"need_type"[]
WHERE "center_type" IN ('hospital', 'clinic');

CREATE INDEX "centers_discoverable_idx"
  ON "centers"("is_demonstration", "verification_status", "operational_status", "center_type");

ALTER TABLE "assistance_requests"
  ADD COLUMN "assigned_organization_id" UUID;

ALTER TABLE "assistance_requests"
  ADD CONSTRAINT "assistance_requests_assigned_organization_id_fkey"
  FOREIGN KEY ("assigned_organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "assistance_requests_org_status_created_idx"
  ON "assistance_requests"("assigned_organization_id", "status", "created_at" DESC);

-- Preserve configured organization responsibility on existing requests without
-- fabricating any organization assignments for unaffiliated centers.
UPDATE "assistance_requests" AS ar
SET "assigned_organization_id" = c."organization_id"
FROM "centers" AS c
WHERE ar."center_id" = c."id"
  AND c."organization_id" IS NOT NULL;

CREATE TABLE "request_organization_assignment_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "request_id" UUID NOT NULL,
  "previous_organization_id" UUID,
  "new_organization_id" UUID,
  "changed_by_staff_id" UUID,
  "actor_type" "audit_actor_type" NOT NULL,
  "reason" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "request_org_assignment_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "request_org_assignment_history_change_check" CHECK (
    "previous_organization_id" IS DISTINCT FROM "new_organization_id"
  )
);

CREATE INDEX "request_org_assignment_history_request_created_idx"
  ON "request_organization_assignment_history"("request_id", "created_at");
CREATE INDEX "request_org_assignment_history_new_org_created_idx"
  ON "request_organization_assignment_history"("new_organization_id", "created_at");

ALTER TABLE "request_organization_assignment_history"
  ADD CONSTRAINT "request_organization_assignment_history_request_id_fkey"
  FOREIGN KEY ("request_id") REFERENCES "assistance_requests"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "request_organization_assignment_history"
  ADD CONSTRAINT "request_organization_assignment_history_previous_org_fkey"
  FOREIGN KEY ("previous_organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "request_organization_assignment_history"
  ADD CONSTRAINT "request_organization_assignment_history_new_org_fkey"
  FOREIGN KEY ("new_organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "request_organization_assignment_history"
  ADD CONSTRAINT "request_organization_assignment_history_changed_by_staff_fkey"
  FOREIGN KEY ("changed_by_staff_id") REFERENCES "staff_users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER request_organization_assignment_history_immutable
BEFORE UPDATE OR DELETE ON "request_organization_assignment_history"
FOR EACH ROW
EXECUTE FUNCTION prevent_request_history_mutation();

CREATE TRIGGER request_organization_assignment_history_no_truncate
BEFORE TRUNCATE ON "request_organization_assignment_history"
FOR EACH STATEMENT
EXECUTE FUNCTION prevent_request_history_mutation();

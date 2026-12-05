ALTER TYPE "administrative_audit_action" ADD VALUE IF NOT EXISTS 'request_deleted';
ALTER TYPE "administrative_audit_target_type" ADD VALUE IF NOT EXISTS 'assistance_request';
ALTER TABLE "assistance_requests"
  ADD COLUMN "deleted_at" TIMESTAMPTZ(6),
  ADD COLUMN "deleted_by_staff_id" UUID;
ALTER TABLE "assistance_requests"
  ADD CONSTRAINT "assistance_requests_deleted_by_staff_id_fkey"
  FOREIGN KEY ("deleted_by_staff_id") REFERENCES "staff_users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "assistance_requests_deleted_at_idx" ON "assistance_requests"("deleted_at");

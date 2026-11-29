ALTER TYPE "administrative_audit_action" ADD VALUE 'center_ownership_changed';
ALTER TYPE "administrative_audit_target_type" ADD VALUE 'center';

CREATE TABLE "center_ownership_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "center_id" UUID NOT NULL,
    "previous_organization_id" UUID,
    "new_organization_id" UUID,
    "changed_by_staff_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "center_ownership_history_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "center_ownership_history_change_check" CHECK ("previous_organization_id" IS DISTINCT FROM "new_organization_id"),
    CONSTRAINT "center_ownership_history_reason_nonempty_check" CHECK (btrim("reason") <> '')
);

CREATE INDEX "center_ownership_history_center_created_idx" ON "center_ownership_history"("center_id", "created_at" DESC);
CREATE INDEX "center_ownership_history_previous_created_idx" ON "center_ownership_history"("previous_organization_id", "created_at" DESC);
CREATE INDEX "center_ownership_history_new_created_idx" ON "center_ownership_history"("new_organization_id", "created_at" DESC);

ALTER TABLE "center_ownership_history" ADD CONSTRAINT "center_ownership_history_center_id_fkey" FOREIGN KEY ("center_id") REFERENCES "centers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "center_ownership_history" ADD CONSTRAINT "center_ownership_history_previous_organization_id_fkey" FOREIGN KEY ("previous_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "center_ownership_history" ADD CONSTRAINT "center_ownership_history_new_organization_id_fkey" FOREIGN KEY ("new_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "center_ownership_history" ADD CONSTRAINT "center_ownership_history_changed_by_staff_id_fkey" FOREIGN KEY ("changed_by_staff_id") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER center_ownership_history_immutable
BEFORE UPDATE OR DELETE ON "center_ownership_history"
FOR EACH ROW
EXECUTE FUNCTION prevent_administrative_audit_mutation();

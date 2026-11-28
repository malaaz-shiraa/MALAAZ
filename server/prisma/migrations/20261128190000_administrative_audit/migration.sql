-- CreateEnum
CREATE TYPE "administrative_audit_action" AS ENUM ('organization_created', 'organization_updated', 'organization_activation_changed', 'staff_created', 'staff_activation_changed', 'membership_created', 'membership_updated', 'membership_deactivated', 'sessions_revoked');

CREATE TYPE "administrative_audit_target_type" AS ENUM ('organization', 'staff_user', 'staff_membership');

-- CreateTable
CREATE TABLE "administrative_audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_staff_id" UUID NOT NULL,
    "action" "administrative_audit_action" NOT NULL,
    "target_type" "administrative_audit_target_type" NOT NULL,
    "target_id" UUID NOT NULL,
    "organization_id" UUID,
    "membership_id" UUID,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "administrative_audit_logs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "administrative_audit_logs_membership_target_check" CHECK (("target_type" = 'staff_membership' AND "membership_id" = "target_id") OR ("target_type" <> 'staff_membership' AND "membership_id" IS NULL))
);

CREATE INDEX "administrative_audit_logs_actor_created_idx" ON "administrative_audit_logs"("actor_staff_id", "created_at" DESC);
CREATE INDEX "administrative_audit_logs_target_created_idx" ON "administrative_audit_logs"("target_type", "target_id", "created_at" DESC);
CREATE INDEX "administrative_audit_logs_organization_created_idx" ON "administrative_audit_logs"("organization_id", "created_at" DESC);

ALTER TABLE "administrative_audit_logs" ADD CONSTRAINT "administrative_audit_logs_actor_staff_id_fkey" FOREIGN KEY ("actor_staff_id") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "administrative_audit_logs" ADD CONSTRAINT "administrative_audit_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "administrative_audit_logs" ADD CONSTRAINT "administrative_audit_logs_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "staff_memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

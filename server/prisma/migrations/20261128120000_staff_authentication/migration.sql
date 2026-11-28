-- CreateEnum
CREATE TYPE "staff_membership_role" AS ENUM ('ngo_admin', 'ngo_operator', 'ngo_viewer');

-- CreateTable
CREATE TABLE "organizations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "staff_memberships" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "staff_user_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "role" "staff_membership_role" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "staff_memberships_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "staff_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "staff_user_id" UUID NOT NULL,
    "token_digest" BYTEA NOT NULL,
    "csrf_digest" BYTEA NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "staff_sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_sessions_token_digest_length_check" CHECK (octet_length("token_digest") = 32),
    CONSTRAINT "staff_sessions_csrf_digest_length_check" CHECK (octet_length("csrf_digest") = 32),
    CONSTRAINT "staff_sessions_expiry_check" CHECK ("expires_at" > "created_at"),
    CONSTRAINT "staff_sessions_revocation_check" CHECK ("revoked_at" IS NULL OR "revoked_at" >= "created_at")
);

ALTER TABLE "centers" ADD COLUMN "organization_id" UUID;
ALTER TABLE "staff_users" ADD COLUMN "is_platform_admin" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "staff_users" ADD COLUMN "password_changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX "staff_memberships_staff_organization_key" ON "staff_memberships"("staff_user_id", "organization_id");
CREATE INDEX "staff_memberships_organization_role_active_idx" ON "staff_memberships"("organization_id", "role", "is_active");
CREATE UNIQUE INDEX "staff_sessions_token_digest_key" ON "staff_sessions"("token_digest");
CREATE INDEX "staff_sessions_staff_expires_idx" ON "staff_sessions"("staff_user_id", "expires_at");
CREATE INDEX "staff_sessions_expires_idx" ON "staff_sessions"("expires_at");
CREATE INDEX "centers_organization_type_status_idx" ON "centers"("organization_id", "center_type", "operational_status");

ALTER TABLE "staff_memberships" ADD CONSTRAINT "staff_memberships_staff_user_id_fkey" FOREIGN KEY ("staff_user_id") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_memberships" ADD CONSTRAINT "staff_memberships_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_sessions" ADD CONSTRAINT "staff_sessions_staff_user_id_fkey" FOREIGN KEY ("staff_user_id") REFERENCES "staff_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "centers" ADD CONSTRAINT "centers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

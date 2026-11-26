-- PROPOSED INITIAL MIGRATION — REVIEW ONLY; DO NOT APPLY YET.
-- Generated with Prisma 7.10.1 using:
-- prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script
-- Official managed Prisma migration; apply only after the approved rehearsal.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "center_type" AS ENUM ('aid_center', 'hospital', 'clinic', 'water_point');

-- CreateEnum
CREATE TYPE "center_operational_status" AS ENUM ('active', 'temporarily_closed', 'damaged', 'permanently_unavailable');

-- CreateEnum
CREATE TYPE "request_status" AS ENUM ('new', 'in_review', 'delivered', 'rejected', 'cancelled');

-- CreateEnum
CREATE TYPE "need_type" AS ENUM ('food', 'medical', 'water', 'shelter', 'other');

-- CreateEnum
CREATE TYPE "audit_actor_type" AS ENUM ('system', 'staff', 'import');

-- CreateEnum
CREATE TYPE "ai_assessment_kind" AS ENUM ('classification', 'priority');

-- CreateEnum
CREATE TYPE "ai_provider_mode" AS ENUM ('mock', 'production', 'legacy_unknown');

-- CreateEnum
CREATE TYPE "dataset_import_status" AS ENUM ('started', 'completed', 'failed');

-- CreateTable
CREATE TABLE "centers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "source_id" TEXT,
    "name" TEXT NOT NULL,
    "center_type" "center_type" NOT NULL,
    "latitude" DECIMAL(9,6) NOT NULL,
    "longitude" DECIMAL(9,6) NOT NULL,
    "governorate" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "phone_raw" TEXT,
    "source" TEXT NOT NULL,
    "managed_by" TEXT,
    "operational_status" "center_operational_status" NOT NULL DEFAULT 'active',
    "status_note" TEXT,
    "status_updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "centers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistance_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "source_id" TEXT,
    "center_id" UUID NOT NULL,
    "tracking_code_digest" BYTEA NOT NULL,
    "tracking_code_version" SMALLINT NOT NULL,
    "tracking_hmac_key_version" SMALLINT NOT NULL,
    "request_text" TEXT NOT NULL,
    "source_governorate" TEXT,
    "status" "request_status" NOT NULL DEFAULT 'new',
    "ai_need_type" "need_type",
    "ai_people_count" INTEGER,
    "ai_priority_score" INTEGER,
    "ai_priority_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistance_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "username_normalized" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_status_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "request_id" UUID NOT NULL,
    "from_status" "request_status",
    "to_status" "request_status" NOT NULL,
    "changed_by_staff_id" UUID,
    "actor_type" "audit_actor_type" NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "center_status_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "center_id" UUID NOT NULL,
    "from_status" "center_operational_status",
    "to_status" "center_operational_status" NOT NULL,
    "status_note" TEXT,
    "changed_by_staff_id" UUID,
    "actor_type" "audit_actor_type" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "center_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_assignment_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "request_id" UUID NOT NULL,
    "previous_center_id" UUID NOT NULL,
    "new_center_id" UUID NOT NULL,
    "staff_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_assignment_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_priority_overrides" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "request_id" UUID NOT NULL,
    "staff_user_id" UUID NOT NULL,
    "previous_score" INTEGER NOT NULL,
    "new_score" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_priority_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_assessments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "request_id" UUID NOT NULL,
    "assessment_kind" "ai_assessment_kind" NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_version" TEXT,
    "provider_mode" "ai_provider_mode" NOT NULL,
    "need_type" "need_type",
    "people_count" INTEGER,
    "priority_score" INTEGER,
    "priority_reason" TEXT,
    "input_fingerprint" BYTEA,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dataset_import_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "dataset_name" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "status" "dataset_import_status" NOT NULL,
    "record_count" INTEGER,
    "inserted_count" INTEGER,
    "updated_count" INTEGER,
    "error_summary" TEXT,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "dataset_import_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "centers_source_id_key" ON "centers"("source_id");

-- CreateIndex
CREATE INDEX "centers_type_status_idx" ON "centers"("center_type", "operational_status");

-- CreateIndex
CREATE INDEX "centers_governorate_city_idx" ON "centers"("governorate", "city");

-- CreateIndex
CREATE UNIQUE INDEX "assistance_requests_source_id_key" ON "assistance_requests"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "assistance_requests_tracking_code_digest_key" ON "assistance_requests"("tracking_code_digest");

-- CreateIndex
CREATE INDEX "assistance_requests_status_created_idx" ON "assistance_requests"("status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "assistance_requests_center_status_created_idx" ON "assistance_requests"("center_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "assistance_requests_ai_need_type_idx" ON "assistance_requests"("ai_need_type");

-- CreateIndex
CREATE INDEX "assistance_requests_ai_priority_score_idx" ON "assistance_requests"("ai_priority_score" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "staff_users_username_normalized_key" ON "staff_users"("username_normalized");

-- CreateIndex
CREATE INDEX "request_status_history_request_created_idx" ON "request_status_history"("request_id", "created_at");

-- CreateIndex
CREATE INDEX "center_status_history_center_created_idx" ON "center_status_history"("center_id", "created_at");

-- CreateIndex
CREATE INDEX "request_assignment_history_request_created_idx" ON "request_assignment_history"("request_id", "created_at");

-- CreateIndex
CREATE INDEX "request_assignment_history_previous_center_created_idx" ON "request_assignment_history"("previous_center_id", "created_at");

-- CreateIndex
CREATE INDEX "request_assignment_history_new_center_created_idx" ON "request_assignment_history"("new_center_id", "created_at");

-- CreateIndex
CREATE INDEX "request_priority_overrides_request_created_idx" ON "request_priority_overrides"("request_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ai_assessments_request_kind_created_idx" ON "ai_assessments"("request_id", "assessment_kind", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "dataset_import_runs_dataset_name_sha256_key" ON "dataset_import_runs"("dataset_name", "sha256");

-- AddForeignKey
ALTER TABLE "assistance_requests" ADD CONSTRAINT "assistance_requests_center_id_fkey" FOREIGN KEY ("center_id") REFERENCES "centers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_status_history" ADD CONSTRAINT "request_status_history_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "assistance_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_status_history" ADD CONSTRAINT "request_status_history_changed_by_staff_id_fkey" FOREIGN KEY ("changed_by_staff_id") REFERENCES "staff_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "center_status_history" ADD CONSTRAINT "center_status_history_center_id_fkey" FOREIGN KEY ("center_id") REFERENCES "centers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "center_status_history" ADD CONSTRAINT "center_status_history_changed_by_staff_id_fkey" FOREIGN KEY ("changed_by_staff_id") REFERENCES "staff_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_assignment_history" ADD CONSTRAINT "request_assignment_history_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "assistance_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_assignment_history" ADD CONSTRAINT "request_assignment_history_previous_center_id_fkey" FOREIGN KEY ("previous_center_id") REFERENCES "centers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_assignment_history" ADD CONSTRAINT "request_assignment_history_new_center_id_fkey" FOREIGN KEY ("new_center_id") REFERENCES "centers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_assignment_history" ADD CONSTRAINT "request_assignment_history_staff_user_id_fkey" FOREIGN KEY ("staff_user_id") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_priority_overrides" ADD CONSTRAINT "request_priority_overrides_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "assistance_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_priority_overrides" ADD CONSTRAINT "request_priority_overrides_staff_user_id_fkey" FOREIGN KEY ("staff_user_id") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_assessments" ADD CONSTRAINT "ai_assessments_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "assistance_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- The following CHECK constraints implement approved invariants that Prisma's
-- schema DSL cannot currently declare. Keep them with the reviewed migration.
ALTER TABLE "centers"
    ADD CONSTRAINT "centers_source_id_nonempty_check" CHECK ("source_id" IS NULL OR btrim("source_id") <> ''),
    ADD CONSTRAINT "centers_name_nonempty_check" CHECK (btrim("name") <> ''),
    ADD CONSTRAINT "centers_latitude_range_check" CHECK ("latitude" BETWEEN -90 AND 90),
    ADD CONSTRAINT "centers_longitude_range_check" CHECK ("longitude" BETWEEN -180 AND 180),
    ADD CONSTRAINT "centers_governorate_nonempty_check" CHECK (btrim("governorate") <> ''),
    ADD CONSTRAINT "centers_city_nonempty_check" CHECK (btrim("city") <> ''),
    ADD CONSTRAINT "centers_source_nonempty_check" CHECK (btrim("source") <> ''),
    ADD CONSTRAINT "centers_updated_after_created_check" CHECK ("updated_at" >= "created_at");

ALTER TABLE "assistance_requests"
    ADD CONSTRAINT "assistance_requests_source_id_nonempty_check" CHECK ("source_id" IS NULL OR btrim("source_id") <> ''),
    ADD CONSTRAINT "assistance_requests_tracking_digest_length_check" CHECK (octet_length("tracking_code_digest") = 32),
    ADD CONSTRAINT "assistance_requests_tracking_code_version_check" CHECK ("tracking_code_version" > 0),
    ADD CONSTRAINT "assistance_requests_hmac_key_version_check" CHECK ("tracking_hmac_key_version" > 0),
    ADD CONSTRAINT "assistance_requests_text_nonempty_check" CHECK (btrim("request_text") <> ''),
    ADD CONSTRAINT "assistance_requests_people_count_check" CHECK ("ai_people_count" IS NULL OR "ai_people_count" > 0),
    ADD CONSTRAINT "assistance_requests_priority_pair_check" CHECK (
        ("ai_priority_score" IS NULL AND "ai_priority_reason" IS NULL)
        OR
        ("ai_priority_score" IS NOT NULL AND "ai_priority_reason" IS NOT NULL AND btrim("ai_priority_reason") <> '')
    ),
    ADD CONSTRAINT "assistance_requests_updated_after_created_check" CHECK ("updated_at" >= "created_at");

ALTER TABLE "staff_users"
    ADD CONSTRAINT "staff_users_username_normalized_check" CHECK (
        "username_normalized" = lower(btrim("username_normalized"))
        AND "username_normalized" <> ''
    ),
    ADD CONSTRAINT "staff_users_display_name_nonempty_check" CHECK (btrim("display_name") <> ''),
    ADD CONSTRAINT "staff_users_password_hash_nonempty_check" CHECK (btrim("password_hash") <> ''),
    ADD CONSTRAINT "staff_users_updated_after_created_check" CHECK ("updated_at" >= "created_at");

ALTER TABLE "request_status_history"
    ADD CONSTRAINT "request_status_history_status_changed_check" CHECK (
        "from_status" IS NULL OR "from_status" <> "to_status"
    ),
    ADD CONSTRAINT "request_status_history_terminal_reason_check" CHECK (
        "to_status" NOT IN ('rejected', 'cancelled')
        OR ("reason" IS NOT NULL AND btrim("reason") <> '')
    );

ALTER TABLE "center_status_history"
    ADD CONSTRAINT "center_status_history_status_changed_check" CHECK (
        "from_status" IS NULL OR "from_status" <> "to_status"
    ),
    ADD CONSTRAINT "center_status_history_unavailable_note_check" CHECK (
        "to_status" = 'active'
        OR ("status_note" IS NOT NULL AND btrim("status_note") <> '')
    );

ALTER TABLE "request_assignment_history"
    ADD CONSTRAINT "request_assignment_history_center_changed_check" CHECK (
        "previous_center_id" <> "new_center_id"
    ),
    ADD CONSTRAINT "request_assignment_history_reason_nonempty_check" CHECK (btrim("reason") <> '');

ALTER TABLE "request_priority_overrides"
    ADD CONSTRAINT "request_priority_overrides_score_changed_check" CHECK (
        "previous_score" <> "new_score"
    ),
    ADD CONSTRAINT "request_priority_overrides_reason_nonempty_check" CHECK (btrim("reason") <> '');

ALTER TABLE "ai_assessments"
    ADD CONSTRAINT "ai_assessments_provider_nonempty_check" CHECK (btrim("provider") <> ''),
    ADD CONSTRAINT "ai_assessments_people_count_check" CHECK ("people_count" IS NULL OR "people_count" > 0),
    ADD CONSTRAINT "ai_assessments_result_shape_check" CHECK (
        (
            "assessment_kind" = 'classification'
            AND "need_type" IS NOT NULL
            AND "priority_score" IS NULL
            AND "priority_reason" IS NULL
        )
        OR
        (
            "assessment_kind" = 'priority'
            AND "need_type" IS NULL
            AND "people_count" IS NULL
            AND "priority_score" IS NOT NULL
            AND "priority_reason" IS NOT NULL
            AND btrim("priority_reason") <> ''
        )
    );

ALTER TABLE "dataset_import_runs"
    ADD CONSTRAINT "dataset_import_runs_dataset_name_nonempty_check" CHECK (btrim("dataset_name") <> ''),
    ADD CONSTRAINT "dataset_import_runs_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
    ADD CONSTRAINT "dataset_import_runs_record_count_check" CHECK ("record_count" IS NULL OR "record_count" >= 0),
    ADD CONSTRAINT "dataset_import_runs_inserted_count_check" CHECK ("inserted_count" IS NULL OR "inserted_count" >= 0),
    ADD CONSTRAINT "dataset_import_runs_updated_count_check" CHECK ("updated_count" IS NULL OR "updated_count" >= 0),
    ADD CONSTRAINT "dataset_import_runs_completed_after_started_check" CHECK (
        "completed_at" IS NULL OR "completed_at" >= "started_at"
    );


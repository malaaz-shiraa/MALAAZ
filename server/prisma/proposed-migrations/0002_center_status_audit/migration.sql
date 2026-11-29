-- PROPOSED MIGRATION — REVIEW ONLY; DO NOT APPLY YET.
-- Prepares the audit requirements of the proposed center-status policy
-- (docs/api/center-status-policy.md). It stays outside prisma/migrations/
-- until the policy is approved; then it becomes a timestamped migration and
-- the matching `center_status_changed` value is added to schema.prisma.
--
-- Rehearsed on an isolated restored copy: existing rows are untouched,
-- inserts still work, UPDATE and DELETE on center_status_history are
-- rejected, and the new audit action can be recorded.
--
-- Note: center_status_history.changed_by_staff_id is ON DELETE SET NULL.
-- With this trigger, deleting a staff user who changed a center status
-- fails. Staff users are deactivated, never deleted, so this is intended.

ALTER TYPE "administrative_audit_action" ADD VALUE IF NOT EXISTS 'center_status_changed';

CREATE TRIGGER center_status_history_immutable
BEFORE UPDATE OR DELETE ON "center_status_history"
FOR EACH ROW
EXECUTE FUNCTION prevent_administrative_audit_mutation();

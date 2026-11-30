-- Approved center-status policy (docs/api/center-status-policy.md).
-- Additive only: no data is changed.
--
-- 1. A dedicated administrative audit action for center status changes.
-- 2. center_status_history becomes immutable, like the administrative audit
--    log and center ownership history, using the same trigger function.
--
-- Note: center_status_history.changed_by_staff_id is ON DELETE SET NULL. With
-- this trigger, deleting a staff user who changed a center status fails.
-- Staff users are deactivated, never deleted, so this is intended.

ALTER TYPE "administrative_audit_action" ADD VALUE IF NOT EXISTS 'center_status_changed';

CREATE TRIGGER center_status_history_immutable
BEFORE UPDATE OR DELETE ON "center_status_history"
FOR EACH ROW
EXECUTE FUNCTION prevent_administrative_audit_mutation();

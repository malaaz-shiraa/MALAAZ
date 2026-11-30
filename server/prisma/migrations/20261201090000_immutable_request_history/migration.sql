-- Request workflow history is append-only: status changes, center
-- reassignments and priority overrides are evidence of who did what and
-- when. The application only ever inserts these rows; this migration makes
-- the database refuse UPDATE, DELETE and TRUNCATE on them as well.
--
-- Additive only: one new function and six new triggers. No table, column,
-- constraint or existing row is changed.
--
-- Consequences, by design:
-- - Deleting an assistance request that has history now fails, because the
--   ON DELETE CASCADE from assistance_requests would delete history rows.
--   The application never deletes requests.
-- - request_status_history.changed_by_staff_id is ON DELETE SET NULL, so
--   deleting a staff user referenced there now fails too. Staff users are
--   deactivated, never deleted (the other history tables already RESTRICT).

CREATE FUNCTION prevent_request_history_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- Default SQLSTATE (P0001) like the other immutability triggers, so the
  -- message reaches the application instead of a misleading FK error.
  RAISE EXCEPTION 'request history is immutable (%)', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER request_status_history_immutable
BEFORE UPDATE OR DELETE ON "request_status_history"
FOR EACH ROW
EXECUTE FUNCTION prevent_request_history_mutation();

CREATE TRIGGER request_status_history_no_truncate
BEFORE TRUNCATE ON "request_status_history"
FOR EACH STATEMENT
EXECUTE FUNCTION prevent_request_history_mutation();

CREATE TRIGGER request_assignment_history_immutable
BEFORE UPDATE OR DELETE ON "request_assignment_history"
FOR EACH ROW
EXECUTE FUNCTION prevent_request_history_mutation();

CREATE TRIGGER request_assignment_history_no_truncate
BEFORE TRUNCATE ON "request_assignment_history"
FOR EACH STATEMENT
EXECUTE FUNCTION prevent_request_history_mutation();

CREATE TRIGGER request_priority_overrides_immutable
BEFORE UPDATE OR DELETE ON "request_priority_overrides"
FOR EACH ROW
EXECUTE FUNCTION prevent_request_history_mutation();

CREATE TRIGGER request_priority_overrides_no_truncate
BEFORE TRUNCATE ON "request_priority_overrides"
FOR EACH STATEMENT
EXECUTE FUNCTION prevent_request_history_mutation();

CREATE FUNCTION prevent_administrative_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'administrative audit logs are immutable';
END;
$$;

CREATE TRIGGER administrative_audit_logs_immutable
BEFORE UPDATE OR DELETE ON "administrative_audit_logs"
FOR EACH ROW
EXECUTE FUNCTION prevent_administrative_audit_mutation();

-- Least-privilege runtime role for the MALAZ API.
--
-- PostgreSQL lets a table's OWNER disable or drop its triggers. The API must
-- therefore not connect as the owner, or the immutability triggers on the
-- history and audit tables could be switched off by the application. This
-- script creates (if missing) a separate LOGIN role that can only read and
-- write rows. Migrations keep running as the owner
-- (MALAZ_MIGRATION_DATABASE_URL); the API uses this role (DATABASE_URL).
--
-- Run as a superuser, after migrations, on the target database:
--   psql -d <database> -v owner=<owner role> -v runtime=<runtime role> \
--        -f server/scripts/sql/runtime-role.sql
-- then set the password interactively (never on the command line):
--   psql -d <database> -c '\password <runtime role>'
-- Idempotent: safe to re-run after every migration.

\set ON_ERROR_STOP on

SELECT format(
  'CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
  :'runtime'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'runtime')
\gexec

-- Never a superuser or privileged, never a member of the owner role.
SELECT format(
  'ALTER ROLE %I NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
  :'runtime'
)
\gexec
SELECT format('REVOKE %I FROM %I', :'owner', :'runtime')
WHERE pg_has_role(:'runtime', :'owner', 'MEMBER')
\gexec

SELECT format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), :'runtime')
\gexec
GRANT USAGE ON SCHEMA public TO :"runtime";
REVOKE CREATE ON SCHEMA public FROM :"runtime";

-- Row access only. No TRUNCATE, no TRIGGER, no REFERENCES, no DDL.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"runtime";
REVOKE TRUNCATE, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM :"runtime";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"runtime";
-- The migration ledger is read-only for the application.
REVOKE INSERT, UPDATE, DELETE ON TABLE public._prisma_migrations FROM :"runtime";

-- Tables and sequences created by future migrations get the same grants.
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"runtime";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO :"runtime";

-- Report (no secrets).
SELECT r.rolname AS runtime_role,
       r.rolsuper AS superuser,
       pg_has_role(r.rolname, :'owner', 'MEMBER') AS member_of_owner,
       (SELECT count(*) FROM pg_tables
         WHERE schemaname = 'public' AND tableowner = r.rolname) AS tables_owned
FROM pg_roles r
WHERE r.rolname = :'runtime';

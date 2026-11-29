// Turns a PostgreSQL URL into libpq environment variables so credentials are
// never placed on a command line (visible in `ps`) or printed.
export function pgEnvironment(databaseUrl) {
  const url = new URL(databaseUrl);
  return {
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: url.pathname.slice(1),
  };
}

export function databaseName(databaseUrl) {
  return new URL(databaseUrl).pathname.slice(1);
}

export function sameDatabase(first, second) {
  const a = new URL(first);
  const b = new URL(second);
  return (
    a.hostname === b.hostname &&
    (a.port || '5432') === (b.port || '5432') &&
    a.pathname === b.pathname
  );
}

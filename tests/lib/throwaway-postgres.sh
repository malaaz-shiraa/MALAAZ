# shellcheck shell=bash
# A NEW, throwaway PostgreSQL cluster for automated tests (sourced by
# tests/browser/run.sh and tests/database/run.sh).
#
#   throwaway_pg_start <work-dir> <port> <owner-role>
#   throwaway_pg_url <database>        → postgresql:// URL for the owner
#   throwaway_pg_conninfo <database>   → libpq conninfo (password via PGPASSWORD)
#   throwaway_pg_stop
#
# The cluster lives in <work-dir>/pgdata, listens on 127.0.0.1:<port> only,
# uses a random password, and is never one of the developer's, preview or
# demo clusters. It is created by initdb here, so stopping and deleting it
# cannot touch any existing data.

THROWAWAY_PG_STARTED=0

throwaway_pg_bin() {
  if [[ -n "${MALAZ_PG_BIN:-}" ]]; then
    printf '%s' "$MALAZ_PG_BIN"
  elif command -v pg_config >/dev/null && [[ -x "$(pg_config --bindir)/initdb" ]]; then
    pg_config --bindir
  else
    find /usr/lib/postgresql -maxdepth 3 -name initdb -path '*/bin/*' 2>/dev/null |
      sort -V | tail -1 | xargs -r dirname
  fi
}

throwaway_port_in_use() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

throwaway_pg_start() {
  local work=$1 port=$2 owner=$3
  THROWAWAY_PG_BIN="$(throwaway_pg_bin)"
  [[ -x "${THROWAWAY_PG_BIN:-}/initdb" && -x "$THROWAWAY_PG_BIN/pg_ctl" ]] ||
    { echo "PostgreSQL server binaries not found; set MALAZ_PG_BIN" >&2; return 1; }
  # Client tools (psql, pg_dump, pg_restore) from the same version.
  PATH="$THROWAWAY_PG_BIN:$PATH"
  if throwaway_port_in_use "$port"; then
    echo "port $port is already in use" >&2
    return 1
  fi
  THROWAWAY_PG_DATA="$work/pgdata"
  THROWAWAY_PG_PORT=$port
  THROWAWAY_PG_OWNER=$owner
  (umask 077 && openssl rand -base64 24 | tr -d '/+=\n' >"$work/pgpass")
  "$THROWAWAY_PG_BIN/initdb" -D "$THROWAWAY_PG_DATA" -U "$owner" --pwfile="$work/pgpass" \
    -A scram-sha-256 >"$work/initdb.log" 2>&1 || return 1
  "$THROWAWAY_PG_BIN/pg_ctl" -D "$THROWAWAY_PG_DATA" -l "$work/postgres.log" -w \
    -o "-p $port -k $work -c listen_addresses=127.0.0.1" start >/dev/null || return 1
  THROWAWAY_PG_STARTED=1
  PGPASSWORD="$(cat "$work/pgpass")"
  export PGPASSWORD PATH
}

throwaway_pg_createdb() {
  psql "$(throwaway_pg_conninfo postgres)" -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE $1" >/dev/null
}

throwaway_pg_url() {
  printf 'postgresql://%s:%s@127.0.0.1:%s/%s?schema=public' \
    "$THROWAWAY_PG_OWNER" "$PGPASSWORD" "$THROWAWAY_PG_PORT" "$1"
}

throwaway_pg_conninfo() {
  printf 'host=127.0.0.1 port=%s user=%s dbname=%s' \
    "$THROWAWAY_PG_PORT" "$THROWAWAY_PG_OWNER" "$1"
}

throwaway_pg_stop() {
  if ((THROWAWAY_PG_STARTED)); then
    "$THROWAWAY_PG_BIN/pg_ctl" -D "$THROWAWAY_PG_DATA" -m fast -w stop >/dev/null 2>&1 || true
    THROWAWAY_PG_STARTED=0
  fi
}

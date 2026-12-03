#!/usr/bin/env bash
# Restores in a new disposable database, never overwriting the application DB.
set -euo pipefail
dump="${1:?Usage: bash infrastructure/pg-restore-check.sh <backup.dump>}"
test -s "$dump"
scratch="skilltools_restore_$(date '+%s')_${RANDOM}"
exec_db() { docker compose exec -T db "$@"; }
exec_db sh -euc 'createdb -U "$POSTGRES_USER" "$1"' _ "$scratch"
trap 'exec_db sh -euc '\''dropdb -U "$POSTGRES_USER" "$1"'\'' _ "$scratch" >/dev/null 2>&1 || true' EXIT
exec_db sh -euc 'pg_restore --exit-on-error --no-owner --no-acl -U "$POSTGRES_USER" -d "$1"' _ "$scratch" < "$dump"
exec_db sh -euc 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$1" -c "SELECT max(version) AS migration_version FROM skilltools_migrations; SELECT count(*) AS restored_worlds FROM skilltools_worlds;"' _ "$scratch"

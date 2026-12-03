#!/usr/bin/env bash
# Tests an already-verified dump inside a new scratch database; never targets skilltools.
set -euo pipefail
directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
dump="${1:?Usage: restore-check.sh /absolute/path/to/backup.dump}"
[[ "$dump" = /* && -s "$dump" ]]
scratch="skilltools_restore_$(date '+%s')_${RANDOM}"
exec_db() { bash "$directory/live.sh" exec -T db "$@"; }
exec_db createdb -U postgres -O skilltools_app "$scratch"
trap 'exec_db dropdb -U postgres "$scratch" >/dev/null 2>&1 || true' EXIT
exec_db pg_restore --exit-on-error --no-owner --no-acl --role=skilltools_app -U postgres -d "$scratch" < "$dump"
exec_db psql -v ON_ERROR_STOP=1 -U postgres -d "$scratch" -c 'SELECT max(version) AS migration_version FROM skilltools_migrations; SELECT count(*) AS restored_worlds FROM skilltools_worlds;'

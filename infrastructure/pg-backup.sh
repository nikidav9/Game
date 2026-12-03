#!/usr/bin/env bash
# Run from repository root with the approved local Compose database.
set -euo pipefail
umask 077
export TZ=UTC
directory="${1:-./local-backups}"
mkdir -p -- "$directory"
stamp="$(date '+%Y%m%dT%H%M%SZ')"
temporary="$(mktemp "$directory/.skilltools-${stamp}.XXXXXX")"
final="$directory/skilltools-$stamp.dump"
trap 'rm -f -- "$temporary"' EXIT
docker compose exec -T db sh -euc 'pg_dump --format=custom --no-owner --no-acl -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$temporary"
test -s "$temporary"
docker compose exec -T db pg_restore --list < "$temporary" > /dev/null
# A second backup in the same second must not overwrite the first.
ln -- "$temporary" "$final"
sha256sum -- "$final"

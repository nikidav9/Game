#!/usr/bin/env bash
# Backs up only the explicitly selected SkillTools Compose project.
set -euo pipefail
umask 077
export TZ=UTC
directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
target="${1:?Usage: backup.sh /absolute/private/backup-directory}"
[[ "$target" = /* ]]
mkdir -p -- "$target"
[[ "$(stat -c '%a' "$target")" = 700 ]] || {
  printf '%s\n' 'Backup directory must be mode 0700.' >&2
  exit 1
}
stamp="$(date '+%Y%m%dT%H%M%SZ')"
temporary="$(mktemp "$target/.skilltools-$stamp.XXXXXX")"
final="$target/skilltools-$stamp.dump"
trap 'rm -f -- "$temporary"' EXIT
bash "$directory/live.sh" exec -T db pg_dump --format=custom --no-owner --no-acl -U postgres -d skilltools > "$temporary"
test -s "$temporary"
bash "$directory/live.sh" exec -T db pg_restore --list < "$temporary" > /dev/null
# An earlier backup with the same timestamp must not be overwritten.
ln -- "$temporary" "$final"
sha256sum -- "$final"

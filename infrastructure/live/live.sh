#!/usr/bin/env bash
# No deployment unless the operator explicitly supplies an 'up' command.
set -euo pipefail
directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
env_file="${SKILLTOOLS_LIVE_ENV:?Set SKILLTOOLS_LIVE_ENV to an absolute private env file}"
[[ "$env_file" = /* && -f "$env_file" ]]
if [[ "$(stat -c '%a' "$env_file")" != 600 ]]; then
  printf '%s\n' 'Refusing to use a deployment env file that is not mode 0600.' >&2
  exit 1
fi
project="${SKILLTOOLS_LIVE_PROJECT:-skilltools-live}"
[[ "$project" =~ ^skilltools-[a-z0-9][a-z0-9-]*$ ]] || { printf '%s\n' 'Invalid SkillTools Compose project.' >&2; exit 1; }
exec docker compose --env-file "$env_file" --project-name "$project" -f "$directory/compose.yaml" "$@"

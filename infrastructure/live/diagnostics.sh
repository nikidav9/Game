#!/usr/bin/env bash
# The API's operator endpoints are reachable only inside the API container.
set -euo pipefail
directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
mode="${1:-readiness}"
case "$mode" in readiness|metrics) ;; *) printf 'Usage: %s [readiness|metrics]\n' "$0" >&2; exit 2;; esac
bash "$directory/live.sh" exec -T api node --input-type=module - "$mode" <<'JS'
const mode=process.argv[2];
try {
  const result=await fetch('http://127.0.0.1:3000/api/v1/internal/'+mode,{
    redirect:'error',signal:AbortSignal.timeout(2000),
  });
  const reply=await result.text();
  if (mode==='readiness'&&[200,503].includes(result.status)) {
    const {ok,dependencies}=JSON.parse(reply);
    console.log(JSON.stringify({ok,dependencies},null,2));
  } else if (mode==='metrics'&&result.ok&&result.headers.get('content-type')?.startsWith('text/plain')) {
    process.stdout.write(reply);
  } else {
    console.error('Internal operator route failed (HTTP '+result.status+').');
  }
  process.exitCode=result.ok?0:1;
} catch {
  console.error('Local API operator route did not respond within 2 seconds.');
  process.exitCode=1;
}
JS

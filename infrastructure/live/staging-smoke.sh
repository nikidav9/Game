#!/usr/bin/env bash
# Starts only a disposable Compose project on a local Unix daemon.
set -euo pipefail
umask 077
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd -- "$here/../.." && pwd)"
mode="${1:-run}"
if [[ "$mode" != run && "$mode" != --config-only ]]; then
  printf '%s\n' 'Usage: staging-smoke.sh [--config-only]' >&2; exit 2
fi
project="skilltools-ci-$(openssl rand -hex 6)"
dir="$(mktemp -d /tmp/skilltools-compose-smoke.XXXXXX)"
started=0
socket="${STAGING_DOCKER_SOCKET:-/var/run/docker.sock}"
safe_env=(env -i "PATH=$PATH" "HOME=$HOME" LC_ALL=C)
docker_cmd() { "${safe_env[@]}" docker --host "unix://$socket" "$@"; }
compose() {
  local args=(--project-directory "$here" --project-name "$project" --env-file "$dir/env"
    -f "$here/compose.yaml" -f "$here/staging-override.yaml")
  if [[ "$mode" == --config-only && -n "${STAGING_COMPOSE_BIN:-}" ]]; then
    "${safe_env[@]}" "$STAGING_COMPOSE_BIN" "${args[@]}" "$@"
  else
    docker_cmd compose "${args[@]}" "$@"
  fi
}
cleanup() {
  local result=$?
  trap - EXIT INT TERM
  if [[ "$started" == 1 ]]; then
    if [[ "$result" != 0 ]]; then
      compose ps -a >&2 || true
      compose logs --no-color --tail=35 >&2 || true
    fi
    if ! compose down --volumes --remove-orphans --timeout 15; then result=1; fi
  fi
  rm -rf -- "$dir"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir "$dir/tls"
domain=skilltools-staging.test
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$domain" \
  -addext "subjectAltName=DNS:$domain" -keyout "$dir/tls/privkey.pem" -out "$dir/tls/fullchain.pem" >"$dir/tls.log" 2>&1
octet=$((16#$(openssl rand -hex 1)))
cat > "$dir/env" <<ENV
LIVE_DOMAIN=$domain
TLS_DIR=$dir/tls
LIVE_EDGE_SUBNET=172.31.$octet.0/28
LIVE_EDGE_DYNAMIC_RANGE=172.31.$octet.8/29
LIVE_EDGE_WEB_IP=172.31.$octet.2
POSTGRES_ADMIN_PASSWORD=$(openssl rand -hex 32)
POSTGRES_APP_PASSWORD=$(openssl rand -hex 32)
SMTP_URL=
MAIL_FROM=
REQUIRE_VERIFIED_EMAIL=0
GOOGLE_OAUTH_CLIENT_ID=
GOOGLE_OAUTH_CLIENT_SECRET=
GITHUB_OAUTH_CLIENT_ID=
GITHUB_OAUTH_CLIENT_SECRET=
ENV
if [[ "$mode" == run ]]; then
  # The host operand is forced to a Unix socket rather than any default or
  # remote context, and no deployment env or inherited app secrets are used.
  [[ "$socket" = /* && -S "$socket" ]] || {
    printf '%s\n' 'A local Docker daemon Unix socket is required; no staging containers were started.' >&2
    exit 2
  }
  docker_cmd info --format '{{.ServerVersion}}' >/dev/null
fi
compose config --quiet
compose config --format json >"$dir/model.json"
node --input-type=module - "$dir/model.json" "$root" <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const data=JSON.parse(readFileSync(process.argv[2],'utf8'));
const root=resolve(process.argv[3]);
assert.match(data.name,/^skilltools-ci-[a-f0-9]{12}$/);
const {db,runner,api,web}=data.services;
for(const s of [db,runner,api]) assert.equal(s.ports,undefined);
assert.equal(web.ports.length,1);
const [port]=web.ports;
assert.equal(port.target,8443);
assert.equal(port.host_ip,'127.0.0.1');
assert.ok(port.published===undefined||String(port.published)==='0');
assert.equal(web.networks.edge.ipv4_address,api.environment.TRUSTED_EDGE_IP);
const edgeAddress=web.networks.edge.ipv4_address;
const ipam=data.networks.edge.ipam.config[0];
function ip(value){
  const octets=value.split('.').map(Number);
  assert.ok(octets.length===4&&octets.every(x=>Number.isInteger(x)&&x>=0&&x<=255));
  return octets.reduce((n,x)=>n*256+x,0);
}
function range(cidr){
  const [addr,len]=cidr.split('/');
  const size=2**(32-Number(len)), start=ip(addr);
  assert.ok(start%size===0);
  return [start,start+size-1];
}
const [subnetFirst,subnetLast]=range(ipam.subnet);
const [poolFirst,poolLast]=range(ipam.ip_range);
assert.ok(poolFirst>subnetFirst&&poolLast<=subnetLast);
assert.ok(ip(edgeAddress)>subnetFirst&&ip(edgeAddress)<subnetLast);
assert.ok(ip(edgeAddress)<poolFirst||ip(edgeAddress)>poolLast,
  'Nginx static IP must be excluded from the dynamic allocation pool');

assert.ok(data.networks.grading.internal&&data.networks.data.internal);
assert.deepEqual(Object.keys(runner.networks),['grading']);
assert.deepEqual(Object.keys(db.networks),['data']);
assert.equal(api.environment.APP_ORIGIN,'https://skilltools-staging.test');
assert.equal(api.environment.GRADER_URL,'http://runner:3100');
for(const key of ['SMTP_URL','MAIL_FROM','GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET','GITHUB_OAUTH_CLIENT_ID','GITHUB_OAUTH_CLIENT_SECRET']) {
  assert.equal(api.environment[key],'');
}
for(const s of [runner,api,web]) assert.equal(s.build.context,root);
assert.ok(Object.values(data.volumes).every(v=>v.name.startsWith(data.name+'_')&&!v.external));
console.log('PASS: staging Compose configuration only exposes ephemeral HTTPS on 127.0.0.1 and uses project-local data.');
JS
if [[ "$mode" == --config-only ]]; then
  printf '%s\n' 'Configuration-only check: no containers started.'
  exit 0
fi
rm -f -- "$dir/model.json"
started=1
compose up --build --wait --wait-timeout 180
addr="$(compose port web 8443)"
[[ "$addr" =~ ^127\.0\.0\.1:([1-9][0-9]{0,4})$ ]]
port="${BASH_REMATCH[1]}"
stage_check() {
  node "$here/staging-check.mjs" "$1" "$port" "$dir/tls/fullchain.pem" "$dir/test-state.json"
}
stage_check seed
compose restart api
stage_check restore
compose stop runner
stage_check runner-down
printf '%s\n' 'PASS: disposable Compose staging smoke completed; teardown will remove this project and its volume.'

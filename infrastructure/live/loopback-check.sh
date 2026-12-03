#!/usr/bin/env bash
# Real HTTPS, trusted self-signed fixture, real nginx/API/PG. Binds only 127.0.0.1.
set -euo pipefail
export LC_ALL=C
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd -- "$here/../.." && pwd)"
: "${PG_SERVER_BIN:?Set PostgreSQL server bin directory}"
: "${PG_CLIENT_BIN:?Set PostgreSQL client bin directory}"
: "${NGINX_BIN:?Set nginx executable}"
: "${PG_SERVER_LIB:=}"
cd -- "$root"
test -f apps/web/dist/index.html
d="$(mktemp -d /tmp/skilltools-live-check.XXXXXX)"
p="" a="" n="" q=""
cleanup() {
  for pid in "$n" "$a" "$q"; do if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi; done
  if [[ -n "$p" ]]; then
    LD_LIBRARY_PATH="$PG_SERVER_LIB" "$PG_SERVER_BIN/pg_ctl" -D "$d/data" -w -m fast stop >/dev/null 2>&1 || true
  fi
  rm -rf -- "$d"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
read -r dbport apiport httpport httpsport runnerport < <(node --input-type=module - <<'JS'
import {createServer} from 'node:net'; import {once} from 'node:events';
const servers=await Promise.all(Array.from({length:5},async()=>{const s=createServer().listen(0,'127.0.0.1');await once(s,'listening');return s;}));
console.log(servers.map(s=>s.address().port).join(' '));
for(const s of servers)s.close();
JS
)
secret_admin="$(openssl rand -hex 32)"
secret_app="$(openssl rand -hex 32)"
umask 077
printf '%s\n' "$secret_admin" > "$d/admin.pass"
LD_LIBRARY_PATH="$PG_SERVER_LIB" "$PG_SERVER_BIN/initdb" -D "$d/data" -U postgres --locale=C --encoding=UTF8 --auth=scram-sha-256 --pwfile="$d/admin.pass" >/dev/null
rm -f -- "$d/admin.pass"
LD_LIBRARY_PATH="$PG_SERVER_LIB" "$PG_SERVER_BIN/pg_ctl" -D "$d/data" -l "$d/pg.log" -o "-h 127.0.0.1 -p $dbport -k ''" -w start >/dev/null
p=ready
export PGHOST=127.0.0.1 PGPORT="$dbport" PGPASSWORD="$secret_admin"
"$PG_CLIENT_BIN/createdb" -U postgres skilltools
PATH="$PG_CLIENT_BIN:$PATH" POSTGRES_USER=postgres POSTGRES_DB=skilltools POSTGRES_APP_PASSWORD="$secret_app" "$here/init-db.sh" >/dev/null
test "$("$PG_CLIENT_BIN/psql" -U postgres -d skilltools -At -c "select rolsuper::text || ':' || rolcreatedb::text from pg_roles where rolname='skilltools_app'")" = 'false:false'
unset PGHOST PGPORT PGPASSWORD secret_admin
domain=skilltools-loopback.test
origin="https://$domain:$httpsport"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$domain" -addext "subjectAltName=DNS:$domain" -keyout "$d/key.pem" -out "$d/cert.pem" >"$d/openssl.log" 2>&1
env -i PATH="$PATH" HOME="$d" RUNNER_HOST=127.0.0.1 RUNNER_PORT="$runnerport" node apps/code-runner/index.mjs >"$d/runner.log" 2>&1 & q=$!
env -i PATH="$PATH" HOME="$d" NODE_ENV=production AUTO_MIGRATE=1 HOST=127.0.0.1 PORT="$apiport" APP_ORIGIN="$origin" \
  TRUSTED_EDGE_IP=127.0.0.1 GRADER_URL="http://127.0.0.1:$runnerport" \
  DATABASE_URL="postgresql://skilltools_app:$secret_app@127.0.0.1:$dbport/skilltools" node apps/api/src/index.mjs >"$d/api.log" 2>&1 & a=$!
unset secret_app
sed -e "s/\${LIVE_DOMAIN}/$domain/g" \
  -e "s/listen 8080/listen 127.0.0.1:$httpport/g" -e "s/listen 8443/listen 127.0.0.1:$httpsport/g" \
  -e "s|/etc/skilltools/tls/fullchain.pem|$d/cert.pem|g" -e "s|/etc/skilltools/tls/privkey.pem|$d/key.pem|g" \
  -e "s|/usr/share/nginx/html|$root/apps/web/dist|g" -e "s|/var/log/nginx/access.log|$d/access.log|g" \
  -e "s|/var/log/nginx/error.log|$d/error.log|g" -e "s|http://api:3000|http://127.0.0.1:$apiport|g" \
  "$here/nginx.conf.template" > "$d/site.conf"
cat > "$d/nginx.conf" <<SERVER
daemon off;
worker_processes 1;
pid $d/nginx.pid;
error_log $d/master.log error;
events { worker_connections 128; }
http {
  types { text/html html; application/javascript js; text/css css; image/svg+xml svg; }
  client_body_temp_path $d/body;
  proxy_temp_path $d/proxy;
  fastcgi_temp_path $d/fastcgi;
  uwsgi_temp_path $d/uwsgi;
  scgi_temp_path $d/scgi;
  include $d/site.conf;
}
SERVER
"$NGINX_BIN" -p "$d/" -e "$d/start.log" -c "$d/nginx.conf" -t
"$NGINX_BIN" -p "$d/" -e "$d/start.log" -c "$d/nginx.conf" >"$d/nginx-console.log" 2>&1 & n=$!
local_curl() {
  curl -sS --noproxy '*' --cacert "$d/cert.pem" --resolve "$domain:$httpsport:127.0.0.1" \
    --resolve "$domain:$httpport:127.0.0.1" "$@"
}
for _ in $(seq 1 32); do
  if local_curl -f "$origin/api/v1/health" 2>/dev/null | grep -q '"ok":true'; then break; fi
  sleep .2
done
if ! local_curl -f "$origin/api/v1/health" | grep -q '"ok":true'; then
  cat "$d/api.log" "$d/master.log" "$d/error.log" >&2
  exit 1
fi
local_curl -f -D "$d/page.headers" "$origin/" >"$d/page.html"
grep -qi '^Strict-Transport-Security:' "$d/page.headers"
grep -qi '^Content-Security-Policy:' "$d/page.headers"
grep -q '<title>SkillTools' "$d/page.html"
status="$(local_curl -o /dev/null -D "$d/redirect.headers" -w '%{http_code}' "http://$domain:$httpport/")"
test "$status" = 308
grep -qi "^Location: https://$domain/" "$d/redirect.headers"
status="$(local_curl -o /dev/null -w '%{http_code}' "http://$domain:$httpport/api/v1/health")"
test "$status" = 404
body='{"email":"loopback-proof@example.test","password":"loopback production only test password"}'
status="$(local_curl -o /dev/null -w '%{http_code}' -H 'content-type: application/json' -H 'Origin: https://other.test' --data "$body" "$origin/api/v1/auth/register")"
test "$status" = 403
status="$(local_curl -o "$d/register.json" -D "$d/cookies" -w '%{http_code}' -H 'content-type: application/json' -H "Origin: $origin" --data "$body" "$origin/api/v1/auth/register")"
test "$status" = 201
grep -qi '^Set-Cookie:.*HttpOnly.*SameSite=.*Secure' "$d/cookies" || grep -qi '^Set-Cookie:.*Secure.*HttpOnly.*SameSite=' "$d/cookies"
cookie="$(awk -F';' 'tolower($1) ~ /^set-cookie:/ {sub(/^[^:]*: /,"",$1); print $1}' "$d/cookies")"
local_curl -f -H "Cookie: $cookie" "$origin/api/v1/me" | grep -q 'loopback-proof@example.test'
for provider in google github; do
  local_curl -o /dev/null "$origin/api/v1/auth/oauth/$provider/callback?code=private-marker-$provider&state=state-marker"
done
! grep -qE 'private-marker|state-marker|/oauth/(google|github)/callback' "$d/access.log"
! grep -qE 'private-marker|state-marker' "$d/error.log"
echo "PASS: real loopback nginx TLS, fixed HTTPS redirect, stripped plaintext API, HSTS/CSP, strict Origin, Secure/HttpOnly cookie, DB user without superuser and OAuth callback log exclusion."

for path in internal/readiness internal/metrics; do
  status="$(local_curl -o /dev/null -w '%{http_code}' -H 'X-SkillTools-Client-IP: 127.0.0.1' "$origin/api/v1/$path")"
  test "$status" = 404
done
readiness="http://127.0.0.1:$apiport/api/v1/internal/readiness"
metrics="http://127.0.0.1:$apiport/api/v1/internal/metrics"
# The socket peer is non-operator even if a forwarding header claims loopback.
status="$(curl --noproxy '*' -sS --interface 127.0.0.2 -o /dev/null -w '%{http_code}' -H 'X-SkillTools-Client-IP: 127.0.0.1' "$readiness")"
test "$status" = 404
curl --noproxy '*' -fsS "$readiness" > "$d/readiness.json"
node --input-type=module - "$d/readiness.json" <<'JS'
import assert from 'node:assert/strict'; import {readFileSync} from 'node:fs';
const r=JSON.parse(readFileSync(process.argv[2],'utf8'));
assert.equal(r.ok,true);
for(const dependency of ['database','runner']) {
  assert.equal(r.dependencies[dependency].ok,true);
  assert.ok(r.dependencies[dependency].ms>=0&&r.dependencies[dependency].ms<1000);
}
JS
curl --noproxy '*' -fsS "$metrics" > "$d/metrics.txt"
grep -q 'skilltools_http_requests_total{scope="auth",status_class="2xx"} 1' "$d/metrics.txt"
! grep -Eq 'loopback-proof|secret|private-marker|example.test' "$d/metrics.txt"

# Each malformed request reaches the limiter but creates no account.
# Changing the inbound headers cannot alter nginx's actual client socket IP.
for i in $(seq 1 14); do
  status="$(local_curl -o /dev/null -w '%{http_code}' -H "Origin: $origin" \
    -H 'content-type: application/json' -H "X-SkillTools-Client-IP: 192.0.2.$i" -H "X-Forwarded-For: 192.0.2.$i" \
    --data '{}' "$origin/api/v1/auth/register")"
  test "$status" = 400
done
status="$(local_curl -o /dev/null -w '%{http_code}' -H "Origin: $origin" -H 'content-type: application/json' \
  -H 'X-SkillTools-Client-IP: 192.0.2.50' --data '{}' "$origin/api/v1/auth/register")"
test "$status" = 429
status="$(local_curl --interface 127.0.0.2 -o /dev/null -w '%{http_code}' -H "Origin: $origin" \
  -H 'content-type: application/json' -H 'X-SkillTools-Client-IP: 127.0.0.1' --data '{}' "$origin/api/v1/auth/register")"
test "$status" = 400

kill "$q"; wait "$q" || true; q=""
sleep 1.1
status="$(curl --noproxy '*' -sS -o "$d/runner-down.json" -w '%{http_code}' "$readiness")"
test "$status" = 503
grep -q '"runner":{"ok":false' "$d/runner-down.json"
echo "PASS: one client is rate-limited despite spoofed headers; second real client remains independent. Operator endpoints blocked at edge; local metrics and bounded readiness validated with live PostgreSQL and runner loss."

#!/bin/sh
set -eu
: "${LIVE_DOMAIN:?Set LIVE_DOMAIN}"
# Require a lowercase public DNS name (no port, protocol or wildcard).
printf '%s\n' "$LIVE_DOMAIN" | grep -Eq '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$'
test "${#LIVE_DOMAIN}" -le 253
test -s /etc/skilltools/tls/fullchain.pem
test -s /etc/skilltools/tls/privkey.pem
umask 022
envsubst '$LIVE_DOMAIN' < /etc/skilltools/nginx.conf.template > /etc/nginx/conf.d/default.conf
nginx -t
exec nginx -g 'daemon off;'

#!/bin/sh
# Runs only when the production PostgreSQL volume is initialized for the first time.
set -eu
psql --set=ON_ERROR_STOP=1 --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" <<'SQL'
\getenv app_secret POSTGRES_APP_PASSWORD
SELECT format(
  'CREATE ROLE skilltools_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION',
  :'app_secret'
) \gexec
ALTER DATABASE skilltools OWNER TO skilltools_app;
REVOKE CONNECT ON DATABASE skilltools FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SQL

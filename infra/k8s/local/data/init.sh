#!/bin/bash
# Runs once, on an empty volume. The same two roles as infra/postgres/01-roles.sql, with generated passwords.
set -euo pipefail
psql -v ON_ERROR_STOP=1 -v owner="$OWNER_PASSWORD" -v app="$APP_PASSWORD" --username postgres <<'SQL'
CREATE ROLE devtrack_owner LOGIN PASSWORD :'owner';
CREATE ROLE devtrack_app LOGIN PASSWORD :'app';
CREATE DATABASE devtrack OWNER devtrack_owner;
\connect devtrack
ALTER DEFAULT PRIVILEGES FOR ROLE devtrack_owner GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO devtrack_app;
ALTER DEFAULT PRIVILEGES FOR ROLE devtrack_owner GRANT USAGE, SELECT ON SEQUENCES TO devtrack_app;
SQL

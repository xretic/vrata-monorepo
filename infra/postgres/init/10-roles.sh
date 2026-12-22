#!/bin/sh
# Runs once, on first start of an empty data directory (docker-entrypoint-initdb.d).
# Creates least-privilege roles (docs/architecture/data-model.md#database-roles).
# Table-level grants are added by migrations; this script only prepares roles and the schema.
set -eu

secret() {
  # Read a Docker secret file and strip the trailing newline (CRLF too: the services do).
  tr -d '\r\n' < "/run/secrets/$1"
}

psql -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  -v dbname="$POSTGRES_DB" \
  -v owner_pw="$(secret pg_owner)" \
  -v idp_pw="$(secret pg_idp)" \
  -v admin_pw="$(secret pg_admin)" \
  -v worker_pw="$(secret pg_worker)" <<'SQL'
-- Owner: used only by the one-off migrate job.
CREATE ROLE vrata_owner LOGIN PASSWORD :'owner_pw';
-- Service roles: no ownership, rights granted per table by migrations.
CREATE ROLE vrata_idp    LOGIN PASSWORD :'idp_pw'    CONNECTION LIMIT 50;
CREATE ROLE vrata_admin  LOGIN PASSWORD :'admin_pw'  CONNECTION LIMIT 20;
CREATE ROLE vrata_worker LOGIN PASSWORD :'worker_pw' CONNECTION LIMIT 20;

-- Nobody connects unless explicitly allowed.
REVOKE ALL ON DATABASE :"dbname" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"dbname" TO vrata_owner, vrata_idp, vrata_admin, vrata_worker;
-- The migrator runs `CREATE SCHEMA IF NOT EXISTS vrata` before every run, and PostgreSQL checks
-- the database CREATE right even when the schema exists. Only the owner (migrations) gets it.
GRANT CREATE ON DATABASE :"dbname" TO vrata_owner;

-- Application schema owned by vrata_owner; the public schema stays unused.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA vrata AUTHORIZATION vrata_owner;
GRANT USAGE ON SCHEMA vrata TO vrata_idp, vrata_admin, vrata_worker;

-- Extensions need superuser; install them into the application schema so that roles whose
-- search_path is `vrata` can use their types (public is locked down above).
CREATE EXTENSION IF NOT EXISTS citext SCHEMA vrata;

ALTER ROLE vrata_owner  SET search_path = vrata;
ALTER ROLE vrata_idp    SET search_path = vrata;
ALTER ROLE vrata_admin  SET search_path = vrata;
ALTER ROLE vrata_worker SET search_path = vrata;

-- Defensive defaults for application sessions.
ALTER ROLE vrata_idp    SET statement_timeout = '5s';
ALTER ROLE vrata_admin  SET statement_timeout = '15s';
ALTER ROLE vrata_worker SET statement_timeout = '60s';
ALTER ROLE vrata_idp    SET idle_in_transaction_session_timeout = '10s';
ALTER ROLE vrata_admin  SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE vrata_worker SET idle_in_transaction_session_timeout = '60s';
SQL

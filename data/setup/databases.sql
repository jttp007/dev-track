-- Run as the server's administrator with psql, as often as you like: only what is missing is created.
-- Passwords are throwaway development values.
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', name, name || '_dev') FROM unnest(ARRAY['devtrack_extract', 'devtrack_etl', 'devtrack_marts', 'devtrack_airflow', 'devtrack_metabase']) AS name
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = name) \gexec
SELECT format('CREATE DATABASE %I OWNER %I', db, owner)
FROM (VALUES (:'warehouse', 'devtrack_etl'), ('devtrack_airflow', 'devtrack_airflow'), ('devtrack_metabase', 'devtrack_metabase')) AS wanted(db, owner)
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = db) \gexec
-- Extraction reads and never writes, whatever a query says.
ALTER ROLE devtrack_extract SET default_transaction_read_only = on;
ALTER ROLE devtrack_marts SET default_transaction_read_only = on;
ALTER ROLE devtrack_marts SET statement_timeout = '30s';

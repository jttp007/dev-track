-- Runs once, when the local database volume is created. Passwords are throwaway development values.
-- devtrack_owner owns the tables and runs migrations. devtrack_app is what the application uses.
CREATE ROLE devtrack_owner LOGIN PASSWORD 'devtrack_owner_dev' CREATEDB;
CREATE ROLE devtrack_app LOGIN PASSWORD 'devtrack_app_dev';
CREATE DATABASE devtrack OWNER devtrack_owner;
CREATE DATABASE devtrack_test OWNER devtrack_owner;
CREATE DATABASE devtrack_e2e OWNER devtrack_owner;
\connect devtrack
ALTER DEFAULT PRIVILEGES FOR ROLE devtrack_owner GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO devtrack_app;
ALTER DEFAULT PRIVILEGES FOR ROLE devtrack_owner GRANT USAGE, SELECT ON SEQUENCES TO devtrack_app;
\connect devtrack_test
ALTER DEFAULT PRIVILEGES FOR ROLE devtrack_owner GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO devtrack_app;
ALTER DEFAULT PRIVILEGES FOR ROLE devtrack_owner GRANT USAGE, SELECT ON SEQUENCES TO devtrack_app;
\connect devtrack_e2e
ALTER DEFAULT PRIVILEGES FOR ROLE devtrack_owner GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO devtrack_app;
ALTER DEFAULT PRIVILEGES FOR ROLE devtrack_owner GRANT USAGE, SELECT ON SEQUENCES TO devtrack_app;

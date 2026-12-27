-- The application and Metabase read the marts and nothing else.
REVOKE CONNECT ON DATABASE :"warehouse" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"warehouse" TO devtrack_marts;
GRANT USAGE ON SCHEMA marts TO devtrack_marts;
GRANT SELECT ON ALL TABLES IN SCHEMA marts TO devtrack_marts;

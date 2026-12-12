CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'resolveai_app') THEN
    CREATE ROLE resolveai_app LOGIN PASSWORD 'devpass';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sandbox_ro') THEN
    CREATE ROLE sandbox_ro LOGIN PASSWORD 'readonlypass';
  END IF;
END
$$;

GRANT CONNECT ON DATABASE resolveai TO resolveai_app;
GRANT CONNECT ON DATABASE resolveai TO sandbox_ro;

CREATE SCHEMA IF NOT EXISTS sandbox;
GRANT USAGE ON SCHEMA public TO resolveai_app;
GRANT ALL ON SCHEMA public TO resolveai_app;
GRANT USAGE ON SCHEMA sandbox TO resolveai_app;
GRANT ALL ON SCHEMA sandbox TO resolveai_app;
GRANT USAGE ON SCHEMA sandbox TO sandbox_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA sandbox TO sandbox_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA sandbox GRANT SELECT ON TABLES TO sandbox_ro;
-- 0019_rls_lock_privileges.sql
-- Process: 07.3 (authorization)
-- Concern: SELECT ... FOR UPDATE on cohorts requires UPDATE on at least one column.
-- Lock risk: minimal (grant only).
-- Rollback: REVOKE UPDATE (updated_at) ON cohorts FROM app_runtime.
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

GRANT UPDATE (updated_at) ON cohorts TO app_runtime;

INSERT INTO schema_migrations (version) VALUES ('0019') ON CONFLICT DO NOTHING;

COMMIT;

-- 0018_rls_runtime_support.sql
-- Process: 07.3 (authorization)
-- Concern: seat counting must see every enrollment even when the runtime is under RLS.
-- Lock risk: minimal (new function and grant).
-- Rollback: DROP FUNCTION cohort_active_count(cohort_id).
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

CREATE FUNCTION cohort_active_count(target_cohort cohort_id)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(*)::int
    FROM enrollments
   WHERE cohort_id = target_cohort
     AND state IN ('Active', 'AwaitingCertification')
$$;

GRANT EXECUTE ON FUNCTION cohort_active_count(cohort_id) TO app_runtime;

INSERT INTO schema_migrations (version) VALUES ('0018') ON CONFLICT DO NOTHING;

COMMIT;

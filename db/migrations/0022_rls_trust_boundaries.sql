-- 0022_rls_trust_boundaries.sql
-- Process: 07.3 (authorization)
-- Concern: invoker trigger search_path, INSERT state, audit actor binding,
--          outbox aggregate binding, and scoped definer helpers.
-- Lock risk: ACCESS EXCLUSIVE on enrollments/outbox/audit_log; short.
-- Rollback: forward fix.
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

ALTER FUNCTION enforce_enrollment_state() SET search_path = public, pg_temp;

DROP POLICY enrollments_insert ON enrollments;
CREATE POLICY enrollments_insert ON enrollments FOR INSERT
  WITH CHECK (
    student_id = current_app_user()
    AND state = 'Active'
    AND EXISTS (
      SELECT 1 FROM access_projection ap
        JOIN cohorts c ON c.course_id = ap.course_id
       WHERE c.id = enrollments.cohort_id
         AND ap.user_id = current_app_user()
         AND ap.state = 'granted'
    )
  );

CREATE FUNCTION aggregate_visible(target_type text, target_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE target_type
    WHEN 'Enrollment' THEN EXISTS (
      SELECT 1 FROM enrollments e WHERE e.id = target_id
        AND (e.student_id = current_app_user() OR is_cohort_instructor(e.cohort_id) OR is_admin()))
    WHEN 'Evidence' THEN EXISTS (
      SELECT 1 FROM evidence ev JOIN enrollments e ON e.id = ev.enrollment_id
       WHERE ev.id = target_id
         AND (e.student_id = current_app_user() OR is_cohort_instructor(e.cohort_id) OR is_admin()))
    WHEN 'Gate' THEN EXISTS (
      SELECT 1 FROM enrollments e WHERE e.id = split_part(target_id, ':', 1)
        AND (e.student_id = current_app_user() OR is_cohort_instructor(e.cohort_id) OR is_admin()))
    WHEN 'Certificate' THEN EXISTS (
      SELECT 1 FROM certificates c JOIN enrollments e ON e.id = c.enrollment_id
       WHERE c.id = target_id
         AND (e.student_id = current_app_user() OR is_cohort_instructor(e.cohort_id) OR is_admin()))
    ELSE false
  END
$$;

REVOKE ALL ON FUNCTION aggregate_visible(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION aggregate_visible(text, text) TO app_runtime;

DROP POLICY outbox_insert ON outbox;
CREATE POLICY outbox_insert ON outbox FOR INSERT
  WITH CHECK (
    current_app_user() IS NOT NULL
    AND aggregate_visible(aggregate_type, aggregate_id)
  );

DROP POLICY audit_insert ON audit_log;
CREATE POLICY audit_insert ON audit_log FOR INSERT
  WITH CHECK (
    (actor_type = 'user' AND actor_id = current_app_user()::text)
    OR (actor_type = 'system' AND actor_id = 'system')
  );

CREATE OR REPLACE FUNCTION gates_complete(target enrollment_id) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
           SELECT 1 FROM enrollments e WHERE e.id = target
             AND (e.student_id = current_app_user()
                  OR is_cohort_instructor(e.cohort_id) OR is_admin()))
     AND EXISTS (
           SELECT 1 FROM missions_projection m
             JOIN enrollments e ON e.id = target AND e.content_version_id = m.content_version_id
            WHERE m.mandatory)
     AND NOT EXISTS (
           SELECT 1 FROM missions_projection m
             JOIN enrollments e ON e.id = target AND e.content_version_id = m.content_version_id
            WHERE m.mandatory
              AND NOT EXISTS (
                SELECT 1 FROM gate_results g
                 WHERE g.enrollment_id = e.id AND g.mission_id = m.id AND g.state = 'Approved'))
$$;

INSERT INTO schema_migrations (version) VALUES ('0022') ON CONFLICT DO NOTHING;

COMMIT;

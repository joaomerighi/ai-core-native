-- 0020_rls_hardening.sql
-- Process: 07.3 (authorization)
-- Concern: make the runtime role assumable, harden definer helpers, and tighten
--          write policies so RLS is a real authorization line.
-- Lock risk: ACCESS EXCLUSIVE on the policy tables while policies are recreated.
-- Rollback: forward fix (recreate the 0017 policies).
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

-- Normalize the role and let the connecting owner assume it (SET ROLE needs membership).
ALTER ROLE app_runtime NOLOGIN NOCREATEDB NOCREATEROLE;
GRANT app_runtime TO CURRENT_USER;

-- Definer helpers: explicit pg_temp ordering and no PUBLIC execute.
CREATE OR REPLACE FUNCTION is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM user_roles
     WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::user_id
       AND role = 'admin'
       AND revoked_at IS NULL
  )
$$;

CREATE OR REPLACE FUNCTION is_cohort_instructor(target cohort_id) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM cohort_instructors
     WHERE cohort_id = target
       AND user_id = NULLIF(current_setting('app.user_id', true), '')::user_id
  )
$$;

CREATE OR REPLACE FUNCTION cohort_active_count(target_cohort cohort_id)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*)::int
    FROM enrollments
   WHERE cohort_id = target_cohort
     AND state IN ('Active', 'AwaitingCertification')
$$;

CREATE FUNCTION gates_complete(target enrollment_id) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
           SELECT 1 FROM missions_projection m
             JOIN enrollments e
               ON e.id = target AND e.content_version_id = m.content_version_id
            WHERE m.mandatory
         )
     AND NOT EXISTS (
           SELECT 1 FROM missions_projection m
             JOIN enrollments e
               ON e.id = target AND e.content_version_id = m.content_version_id
            WHERE m.mandatory
              AND NOT EXISTS (
                SELECT 1 FROM gate_results g
                 WHERE g.enrollment_id = e.id
                   AND g.mission_id = m.id
                   AND g.state = 'Approved'
              )
         )
$$;

REVOKE ALL ON FUNCTION current_app_user(), is_admin(),
  is_cohort_instructor(cohort_id), cohort_active_count(cohort_id),
  gates_complete(enrollment_id) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION current_app_user(), is_admin(),
  is_cohort_instructor(cohort_id), cohort_active_count(cohort_id),
  gates_complete(enrollment_id) TO app_runtime;

-- ---------------------------------------------------------------------------
-- Write policies
-- ---------------------------------------------------------------------------

DROP POLICY enrollments_insert ON enrollments;
CREATE POLICY enrollments_insert ON enrollments FOR INSERT
  WITH CHECK (
    student_id = current_app_user()
    AND EXISTS (
      SELECT 1
        FROM access_projection ap
        JOIN cohorts c ON c.course_id = ap.course_id
       WHERE c.id = enrollments.cohort_id
         AND ap.user_id = current_app_user()
         AND ap.state = 'granted'
    )
  );

DROP POLICY assessments_insert ON assessments;
CREATE POLICY assessments_staff_insert ON assessments FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM enrollments e
       WHERE e.id = assessments.enrollment_id
         AND (is_cohort_instructor(e.cohort_id) OR is_admin())
    )
  );

DROP POLICY gate_results_insert ON gate_results;
CREATE POLICY gate_results_staff_insert ON gate_results FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM enrollments e
       WHERE e.id = gate_results.enrollment_id
         AND (is_cohort_instructor(e.cohort_id) OR is_admin())
    )
  );

DROP POLICY certificates_insert ON certificates;
CREATE POLICY certificates_insert ON certificates FOR INSERT
  WITH CHECK (
    gates_complete(certificates.enrollment_id)
    AND EXISTS (
      SELECT 1 FROM enrollments e
       WHERE e.id = certificates.enrollment_id
         AND (e.student_id = current_app_user()
              OR is_cohort_instructor(e.cohort_id)
              OR is_admin())
    )
  );

DROP POLICY cohort_instructors_read ON cohort_instructors;
CREATE POLICY cohort_instructors_self ON cohort_instructors
  FOR SELECT USING (user_id = current_app_user());

DROP POLICY outbox_insert ON outbox;
CREATE POLICY outbox_insert ON outbox FOR INSERT
  WITH CHECK (current_app_user() IS NOT NULL);

DROP POLICY audit_insert ON audit_log;
CREATE POLICY audit_insert ON audit_log FOR INSERT
  WITH CHECK (
    current_app_user() IS NOT NULL
    AND (actor_type <> 'user' OR actor_id = current_app_user()::text)
  );

-- Enrollment identity is immutable after creation.
CREATE FUNCTION freeze_enrollment_identity() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.student_id <> OLD.student_id
     OR NEW.cohort_id <> OLD.cohort_id
     OR NEW.content_version_id <> OLD.content_version_id
     OR NEW.started_at <> OLD.started_at THEN
    RAISE EXCEPTION 'enrollment identity is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_freeze_enrollment_identity
  BEFORE UPDATE ON enrollments
  FOR EACH ROW EXECUTE FUNCTION freeze_enrollment_identity();

INSERT INTO schema_migrations (version) VALUES ('0020') ON CONFLICT DO NOTHING;

COMMIT;

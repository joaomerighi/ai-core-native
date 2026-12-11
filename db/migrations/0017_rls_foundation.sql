-- 0017_rls_foundation.sql
-- Process: 07.3 (authorization)
-- Concern: database-level tenant isolation policies for the runtime role.
-- Lock risk: ACCESS EXCLUSIVE on the policy tables while RLS and policies are created.
-- Rollback: DROP POLICY / ALTER TABLE ... DISABLE ROW LEVEL SECURITY (or drop role grants).
-- Expand/Contract: expand. The owner role bypasses RLS until the runtime is switched.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

-- Runtime role (no login; the API can switch into it per transaction).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    CREATE ROLE app_runtime NOLOGIN;
  END IF;
END;
$$;

GRANT USAGE ON SCHEMA public TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON enrollments TO app_runtime;
GRANT SELECT, INSERT ON evidence, assessments, gate_results, certificates TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON idempotency_keys TO app_runtime;
GRANT SELECT ON users, students, cohorts, missions_projection, access_projection TO app_runtime;
GRANT SELECT ON user_roles, cohort_instructors TO app_runtime;
GRANT INSERT ON outbox, audit_log TO app_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime;

-- Request context: set per transaction with set_config('app.user_id', ..., true).
CREATE FUNCTION current_app_user() RETURNS user_id
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::user_id
$$;

CREATE FUNCTION is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM user_roles
     WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::user_id
       AND role = 'admin'
       AND revoked_at IS NULL
  )
$$;

CREATE FUNCTION is_cohort_instructor(target cohort_id) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM cohort_instructors
     WHERE cohort_id = target
       AND user_id = NULLIF(current_setting('app.user_id', true), '')::user_id
  )
$$;

GRANT EXECUTE ON FUNCTION current_app_user(), is_admin(), is_cohort_instructor(cohort_id)
  TO app_runtime;

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
CREATE POLICY users_self ON users FOR SELECT USING (id = current_app_user());

ALTER TABLE students ENABLE ROW LEVEL SECURITY;
CREATE POLICY students_self ON students FOR SELECT USING (id = current_app_user());

ALTER TABLE access_projection ENABLE ROW LEVEL SECURITY;
CREATE POLICY access_self ON access_projection
  USING (user_id = current_app_user()) WITH CHECK (user_id = current_app_user());

ALTER TABLE enrollments ENABLE ROW LEVEL SECURITY;
CREATE POLICY enrollments_read ON enrollments FOR SELECT
  USING (
    student_id = current_app_user()
    OR is_cohort_instructor(cohort_id)
    OR is_admin()
  );
CREATE POLICY enrollments_insert ON enrollments FOR INSERT
  WITH CHECK (student_id = current_app_user());
CREATE POLICY enrollments_update ON enrollments FOR UPDATE
  USING (student_id = current_app_user())
  WITH CHECK (student_id = current_app_user());
CREATE POLICY enrollments_staff_update ON enrollments FOR UPDATE
  USING (is_cohort_instructor(cohort_id) OR is_admin())
  WITH CHECK (is_cohort_instructor(cohort_id) OR is_admin());

ALTER TABLE evidence ENABLE ROW LEVEL SECURITY;
CREATE POLICY evidence_read ON evidence FOR SELECT
  USING (EXISTS (SELECT 1 FROM enrollments e WHERE e.id = evidence.enrollment_id));
CREATE POLICY evidence_insert ON evidence FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM enrollments e WHERE e.id = evidence.enrollment_id));

ALTER TABLE assessments ENABLE ROW LEVEL SECURITY;
CREATE POLICY assessments_read ON assessments FOR SELECT
  USING (EXISTS (SELECT 1 FROM enrollments e WHERE e.id = assessments.enrollment_id));
CREATE POLICY assessments_insert ON assessments FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM enrollments e WHERE e.id = assessments.enrollment_id));

ALTER TABLE gate_results ENABLE ROW LEVEL SECURITY;
CREATE POLICY gate_results_read ON gate_results FOR SELECT
  USING (EXISTS (SELECT 1 FROM enrollments e WHERE e.id = gate_results.enrollment_id));
CREATE POLICY gate_results_insert ON gate_results FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM enrollments e WHERE e.id = gate_results.enrollment_id));

ALTER TABLE certificates ENABLE ROW LEVEL SECURITY;
CREATE POLICY certificates_read ON certificates FOR SELECT
  USING (EXISTS (SELECT 1 FROM enrollments e WHERE e.id = certificates.enrollment_id));
CREATE POLICY certificates_insert ON certificates FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM enrollments e WHERE e.id = certificates.enrollment_id));

ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY idempotency_self ON idempotency_keys
  USING (student_id = current_app_user())
  WITH CHECK (student_id = current_app_user());

ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY roles_self ON user_roles FOR SELECT USING (user_id = current_app_user());

ALTER TABLE cohort_instructors ENABLE ROW LEVEL SECURITY;
CREATE POLICY cohort_instructors_read ON cohort_instructors FOR SELECT USING (true);

ALTER TABLE outbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY outbox_insert ON outbox FOR INSERT WITH CHECK (true);

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_insert ON audit_log FOR INSERT WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- Trigger functions read other tables; they must not be filtered by RLS.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION enforce_cohort_capacity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cap integer;
  st text;
  ends timestamptz;
  used integer;
BEGIN
  IF NEW.state NOT IN ('Active', 'AwaitingCertification') THEN RETURN NEW; END IF;
  SELECT capacity, status, ends_at INTO cap, st, ends
    FROM cohorts WHERE id = NEW.cohort_id FOR UPDATE;
  IF cap IS NULL THEN
    RAISE EXCEPTION 'cohort % not found', NEW.cohort_id USING ERRCODE = '23503';
  END IF;
  IF st <> 'active' OR ends <= now() THEN
    RAISE EXCEPTION 'cohort % is not open', NEW.cohort_id USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO used FROM enrollments
   WHERE cohort_id = NEW.cohort_id AND state IN ('Active', 'AwaitingCertification');
  IF used > cap THEN
    RAISE EXCEPTION 'cohort % is full (%/%)', NEW.cohort_id, used, cap USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_gate_assessment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  verdict text;
  assessor text;
BEGIN
  IF NEW.state = 'Approved' THEN
    SELECT a.verdict, a.assessor_type INTO verdict, assessor
      FROM assessments a WHERE a.id = NEW.assessment_id;
    IF verdict IS DISTINCT FROM 'Approved' OR assessor NOT IN ('human', 'automated') THEN
      RAISE EXCEPTION 'gate approval requires a final approved assessment (%)',
        NEW.assessment_id USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_certificate_enrollment_state() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  st text;
BEGIN
  SELECT state INTO st FROM enrollments WHERE id = NEW.enrollment_id;
  IF st NOT IN ('Active', 'AwaitingCertification', 'Completed') THEN
    RAISE EXCEPTION 'certificate requires a live enrollment (%)', st USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

INSERT INTO schema_migrations (version) VALUES ('0017') ON CONFLICT DO NOTHING;

COMMIT;

-- 0021_rls_final_hardening.sql
-- Process: 07.3 (authorization)
-- Concern: pg_temp-safe definer triggers, no self-approval, controlled enrollment state.
-- Lock risk: ACCESS EXCLUSIVE on enrollments/assessments/gate_results; short.
-- Rollback: forward fix.
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

ALTER FUNCTION enforce_cohort_capacity() SET search_path = public, pg_temp;
ALTER FUNCTION enforce_gate_assessment() SET search_path = public, pg_temp;
ALTER FUNCTION enforce_certificate_enrollment_state() SET search_path = public, pg_temp;

DROP POLICY assessments_staff_insert ON assessments;
CREATE POLICY assessments_staff_insert ON assessments FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM enrollments e
       WHERE e.id = assessments.enrollment_id
         AND e.student_id <> current_app_user()
         AND (is_cohort_instructor(e.cohort_id) OR is_admin())
    )
  );

DROP POLICY gate_results_staff_insert ON gate_results;
CREATE POLICY gate_results_staff_insert ON gate_results FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM enrollments e
       WHERE e.id = gate_results.enrollment_id
         AND e.student_id <> current_app_user()
         AND (is_cohort_instructor(e.cohort_id) OR is_admin())
    )
  );

CREATE FUNCTION enforce_enrollment_state() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.state = OLD.state THEN RETURN NEW; END IF;
  IF OLD.state = 'Completed' THEN
    RAISE EXCEPTION 'a completed enrollment is terminal' USING ERRCODE = '23514';
  END IF;
  IF NEW.state = 'Completed' AND NOT EXISTS (
    SELECT 1 FROM certificates c WHERE c.enrollment_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'completion requires a certificate' USING ERRCODE = '23514';
  END IF;
  IF NEW.state = 'Active' THEN
    RAISE EXCEPTION 'an enrollment cannot be reactivated' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_enforce_enrollment_state
  BEFORE UPDATE ON enrollments
  FOR EACH ROW EXECUTE FUNCTION enforce_enrollment_state();

INSERT INTO schema_migrations (version) VALUES ('0021') ON CONFLICT DO NOTHING;

COMMIT;

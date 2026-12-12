-- Invariant tests for the enrollment slice.
-- Run after all migrations and db/seeds/dev.sql.
-- Every check raises on failure; a clean run ends with ALL INVARIANT TESTS PASSED.

BEGIN;

CREATE OR REPLACE FUNCTION assert_raises(stmt text, expected text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN others THEN
    IF position(expected in SQLERRM) = 0 THEN
      RAISE EXCEPTION 'expected error containing %, got: %', expected, SQLERRM;
    END IF;
    RAISE NOTICE 'PASS (raised as expected): %', expected;
    RETURN;
  END;
  RAISE EXCEPTION 'expected failure but statement succeeded: %', stmt;
END;
$$;

CREATE OR REPLACE FUNCTION assert_true(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT cond THEN
    RAISE EXCEPTION 'FAIL: %', label;
  END IF;
  RAISE NOTICE 'PASS: %', label;
END;
$$;

-- Test fixtures: two scratch cohorts and one fresh enrollment.
INSERT INTO cohorts (id, course_id, content_version_id, modality, capacity, starts_at, ends_at)
VALUES ('coh_10000000000000000000000001', 'crs_00000000000000000000000001',
        'cv_00000000000000000000000001', 'self_paced', 1,
        now() - interval '1 day', now() + interval '1 day'),
       ('coh_10000000000000000000000002', 'crs_00000000000000000000000001',
        'cv_00000000000000000000000001', 'self_paced', 10,
        now() - interval '1 day', now() + interval '1 day');

INSERT INTO enrollments (id, student_id, cohort_id, content_version_id, state)
VALUES ('enr_10000000000000000000000001', 'usr_00000000000000000000000003',
        'coh_10000000000000000000000002', 'cv_00000000000000000000000001', 'Active');

INSERT INTO evidence (id, enrollment_id, content_version_id, mission_id, version,
                      commit_ref, artifact, summary, confidence, state, submitted_at, verified_by)
VALUES ('evd_10000000000000000000000001', 'enr_10000000000000000000000001',
        'cv_00000000000000000000000001', 'p01', 1, 'abc1234', 'docs/SPEC.md',
        'Invariant test evidence with enough characters.', 2, 'Approved', now(), 'automated');

INSERT INTO assessments
  (id, evidence_id, enrollment_id, content_version_id, mission_id,
   verdict, assessor_type, assessor_id, rubric_version, rationale)
VALUES ('asm_10000000000000000000000001', 'evd_10000000000000000000000001',
        'enr_10000000000000000000000001', 'cv_00000000000000000000000001', 'p01',
        'Approved', 'automated', 'system:test', 'v1',
        'Invariant test assessment with enough characters.');

-- INV-1: one active enrollment per (student, cohort).
SELECT assert_raises($$
  INSERT INTO enrollments (id, student_id, cohort_id, content_version_id, state)
  VALUES ('enr_10000000000000000000000002', 'usr_00000000000000000000000001',
          'coh_00000000000000000000000001', 'cv_00000000000000000000000001', 'Active')
$$, 'ux_enrollments_active');

-- INV-9: capacity is enforced from active enrollments.
INSERT INTO enrollments (id, student_id, cohort_id, content_version_id, state)
VALUES ('enr_10000000000000000000000003', 'usr_00000000000000000000000001',
        'coh_10000000000000000000000001', 'cv_00000000000000000000000001', 'Active');
SELECT assert_raises($$
  INSERT INTO enrollments (id, student_id, cohort_id, content_version_id, state)
  VALUES ('enr_10000000000000000000000004', 'usr_00000000000000000000000002',
          'coh_10000000000000000000000001', 'cv_00000000000000000000000001', 'Active')
$$, 'is full');

-- INV-6: the enrollment's content version must match its cohort's.
SELECT assert_raises($$
  INSERT INTO enrollments (id, student_id, cohort_id, content_version_id, state)
  VALUES ('enr_10000000000000000000000005', 'usr_00000000000000000000000004',
          'coh_00000000000000000000000001', 'cv_10000000000000000000000000', 'Active')
$$, 'fk_enrollments_cohort_version');

-- INV-3: a gate cannot cite evidence from another enrollment.
SELECT assert_raises($$
  INSERT INTO gate_results (enrollment_id, content_version_id, mission_id, evidence_id, assessment_id, state, verified_by)
  VALUES ('enr_10000000000000000000000001', 'cv_00000000000000000000000001', 'p01',
          'evd_00000000000000000000000001', 'asm_10000000000000000000000001', 'Approved', 'automated')
$$, 'fk_gate_evidence_scope');

-- AI-3: AI can never approve a gate.
SELECT assert_raises($$
  INSERT INTO gate_results (enrollment_id, content_version_id, mission_id, evidence_id, assessment_id, state, verified_by)
  VALUES ('enr_10000000000000000000000001', 'cv_00000000000000000000000001', 'p01',
          'evd_10000000000000000000000001', 'asm_10000000000000000000000001', 'Approved', 'ai_advisory')
$$, 'gate_ai_never_approves');

-- Human approval requires an actor.
SELECT assert_raises($$
  INSERT INTO gate_results (enrollment_id, content_version_id, mission_id, evidence_id, assessment_id, state, verified_by)
  VALUES ('enr_10000000000000000000000001', 'cv_00000000000000000000000001', 'p01',
          'evd_10000000000000000000000001', 'asm_10000000000000000000000001', 'Approved', 'human')
$$, 'gate_human_requires_actor');

-- A valid approval succeeds.
INSERT INTO gate_results (enrollment_id, content_version_id, mission_id, evidence_id, assessment_id, state, verified_by)
VALUES ('enr_10000000000000000000000001', 'cv_00000000000000000000000001', 'p01',
        'evd_10000000000000000000000001', 'asm_10000000000000000000000001', 'Approved', 'automated');

-- Approved gates are immutable.
SELECT assert_raises($$
  UPDATE gate_results SET state = 'Failed'
  WHERE enrollment_id = 'enr_10000000000000000000000001' AND mission_id = 'p01'
$$, 'approved gate is immutable');
SELECT assert_raises($$
  DELETE FROM gate_results
  WHERE enrollment_id = 'enr_10000000000000000000000001' AND mission_id = 'p01'
$$, 'approved gate is immutable');

-- INV-4: evidence is append-only, including TRUNCATE.
SELECT assert_raises($$
  UPDATE evidence SET summary = 'tampered summary with enough characters'
  WHERE id = 'evd_10000000000000000000000001'
$$, 'evidence is append-only');
SELECT assert_raises($$TRUNCATE audit_log$$, 'audit_log is append-only');

-- Idempotency keys are unique per (key, student).
SELECT assert_raises($$
  INSERT INTO idempotency_keys (key, student_id, request_hash, state, response_status, response_body, expires_at)
  VALUES ('seed-key-1', 'usr_00000000000000000000000001', 'x', 'succeeded', 201, '{}'::jsonb, now())
$$, 'idempotency_keys_pkey');

-- INV-8: one student row per user (PK).
SELECT assert_raises($$
  INSERT INTO students (id) VALUES ('usr_00000000000000000000000001')
$$, 'students_pkey');

-- An AI advisory assessment can never approve a gate (0014).
INSERT INTO assessments
  (id, evidence_id, enrollment_id, content_version_id, mission_id,
   verdict, assessor_type, assessor_id, rubric_version, rationale)
VALUES ('asm_10000000000000000000000002', 'evd_10000000000000000000000001',
        'enr_10000000000000000000000001', 'cv_00000000000000000000000001', 'p01',
        'Approved', 'ai_advisory', 'ai:test', 'v1',
        'AI advisory assessment with enough characters.');
SELECT assert_raises($$
  INSERT INTO gate_results
    (enrollment_id, content_version_id, mission_id, evidence_id, assessment_id, state, verified_by)
  VALUES ('enr_10000000000000000000000001', 'cv_00000000000000000000000001', 'p01',
          'evd_10000000000000000000000001', 'asm_10000000000000000000000002', 'Approved', 'automated')
$$, 'final approved assessment');

-- Certificates are unique per enrollment and cannot be truncated (0015).
INSERT INTO certificates (id, enrollment_id, content_version_id, issued_at, verification_hash)
VALUES ('crt_10000000000000000000000001', 'enr_00000000000000000000000001',
        'cv_00000000000000000000000001', now(), repeat('a', 64));
SELECT assert_raises($$
  INSERT INTO certificates (id, enrollment_id, content_version_id, issued_at, verification_hash)
  VALUES ('crt_10000000000000000000000002', 'enr_00000000000000000000000001',
          'cv_00000000000000000000000001', now(), repeat('b', 64))
$$, 'certificates_enrollment_id_key');
SELECT assert_raises($$TRUNCATE certificates$$, 'certificates is append-only');

-- Capacity cannot be lowered below active enrollments (0010).
INSERT INTO enrollments (id, student_id, cohort_id, content_version_id, state)
VALUES ('enr_10000000000000000000000010', 'usr_00000000000000000000000004',
        'coh_10000000000000000000000002', 'cv_00000000000000000000000001', 'Active');
SELECT assert_raises($$
  UPDATE cohorts SET capacity = 1 WHERE id = 'coh_10000000000000000000000002'
$$, 'would be overbooked');

-- Gate results cannot be truncated (0011).
SELECT assert_raises($$TRUNCATE gate_results$$, 'gate_results is append-only');

-- Outbox event ids match the contract (0012).
SELECT assert_raises($$
  INSERT INTO outbox (event_id, aggregate_type, aggregate_id, event_type, payload, aggregate_version)
  VALUES ('bad', 'Enrollment', 'enr_x', 'EnrollmentActivated', '{}'::jsonb, 1)
$$, 'outbox_event_id_format');

-- Access origin is consistent (0013).
SELECT assert_raises($$
  INSERT INTO access_projection (user_id, course_id, state, source_order_id, origin, granted_at)
  VALUES ('usr_00000000000000000000000001', 'crs_x', 'granted', NULL, 'payment', now())
$$, 'access_origin_reference');

-- One active role per user (0009).
INSERT INTO users (id, email) VALUES ('usr_10000000000000000000000009', 'roles@example.com');
INSERT INTO user_roles (user_id, role, granted_by)
VALUES ('usr_10000000000000000000000009', 'instructor', 'system');
SELECT assert_raises($$
  INSERT INTO user_roles (user_id, role, granted_by)
  VALUES ('usr_10000000000000000000000009', 'admin', 'system')
$$, 'ux_user_roles_active');

-- Agent audit entries name the agent (0007).
SELECT assert_raises($$
  INSERT INTO audit_log (actor_type, action, resource_type, resource_id)
  VALUES ('agent', 'test', 'Enrollment', 'enr_x')
$$, 'audit_agent_requires_actor');

-- Identities are unique per provider + subject (0008).
INSERT INTO user_identities (provider, subject, user_id)
VALUES ('clerk', 'sub_1', 'usr_00000000000000000000000001');
SELECT assert_raises($$
  INSERT INTO user_identities (provider, subject, user_id)
  VALUES ('clerk', 'sub_1', 'usr_00000000000000000000000002')
$$, 'user_identities_pkey');

-- Positive check: progress is computable and within bounds.
SELECT assert_true(
  (SELECT count(*) >= 1 FROM gate_results WHERE enrollment_id = 'enr_10000000000000000000000001'),
  'derived gate count exists for the test enrollment'
);

-- Completed is impossible without a certificate.
SELECT assert_true(
  NOT EXISTS (
    SELECT 1 FROM enrollments e
     WHERE e.state = 'Completed'
       AND NOT EXISTS (SELECT 1 FROM certificates c WHERE c.enrollment_id = e.id)
  ),
  'completed enrollments have a certificate'
);

-- An approved gate always references an approved assessment.
SELECT assert_true(
  NOT EXISTS (
    SELECT 1 FROM gate_results g
     LEFT JOIN assessments a ON a.id = g.assessment_id
     WHERE a.id IS NULL OR (g.state = 'Approved' AND a.verdict <> 'Approved')
  ),
  'approved gates reference approved assessments'
);

-- Active seats never exceed the cohort capacity.
SELECT assert_true(
  NOT EXISTS (
    SELECT 1 FROM cohorts c
     WHERE c.capacity < (
       SELECT count(*) FROM enrollments e
        WHERE e.cohort_id = c.id
          AND e.state IN ('Active', 'AwaitingCertification')
     )
  ),
  'cohort capacity is never exceeded'
);

SELECT 'ALL INVARIANT TESTS PASSED' AS result;

ROLLBACK;

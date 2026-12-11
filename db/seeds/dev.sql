-- dev seed for the enrollment slice (volume for EXPLAIN)
-- Usage: psql -f db/seeds/dev.sql

BEGIN;

CREATE TEMP TABLE seed_config AS
SELECT 'cv_' || lpad('1', 26, '0') AS content_version,
       'crs_' || lpad('1', 26, '0') AS course_id;

-- 500 users / 500 students (student.id = user.id in v1)
INSERT INTO users (id, email, display_name)
SELECT 'usr_' || upper(lpad(to_hex(n), 26, '0')),
       'user' || n || '@example.com',
       'User ' || n
FROM generate_series(1, 500) AS n;

INSERT INTO students (id) SELECT id FROM users;

-- 8 cohorts
INSERT INTO cohorts (id, course_id, content_version_id, modality, capacity, starts_at, ends_at)
SELECT 'coh_' || upper(lpad(to_hex(n), 26, '0')),
       (SELECT course_id FROM seed_config),
       (SELECT content_version FROM seed_config),
       'self_paced', 100, now() - interval '30 days', now() + interval '60 days'
FROM generate_series(1, 8) AS n;

-- Access granted for everyone
INSERT INTO access_projection (user_id, course_id, state, source_order_id, granted_at)
SELECT id, (SELECT course_id FROM seed_config), 'granted', 'ord_seed', now() - interval '10 days'
FROM users;

-- 500 active enrollments, spread across cohorts
INSERT INTO enrollments (id, student_id, cohort_id, content_version_id, state)
SELECT 'enr_' || upper(lpad(to_hex(n), 26, '0')),
       'usr_' || upper(lpad(to_hex(n), 26, '0')),
       'coh_' || upper(lpad(to_hex(1 + ((n - 1) % 8)), 26, '0')),
       (SELECT content_version FROM seed_config),
       'Active'
FROM generate_series(1, 500) AS n;

-- capacity is enforced by trg_enforce_cohort_capacity (migration 0004)

-- 45 missions: 15 P1, 16 P2, 14 P3
INSERT INTO missions_projection (id, content_version_id, code, title, tier, phase, mandatory, sort_order)
SELECT 'p' || lpad(n::text, 2, '0'),
       (SELECT content_version FROM seed_config),
       'M' || lpad(n::text, 2, '0'),
       'Mission ' || n,
       CASE WHEN n <= 15 THEN 1 WHEN n <= 31 THEN 2 ELSE 3 END,
       1 + ((n - 1) % 10),
       true,
       n
FROM generate_series(1, 45) AS n;

-- Evidence for ~2/3 of the enrollment x mission pairs
INSERT INTO evidence (id, enrollment_id, content_version_id, mission_id, version,
                      commit_ref, artifact, summary, confidence, state, submitted_at, verified_by)
SELECT 'evd_' || upper(lpad(to_hex((e.rn - 1) * 45 + m.n), 26, '0')),
       e.id,
       e.content_version_id,
       m.id,
       1,
       'a1b2c3d',
       'docs/SPEC.md',
       'Seed evidence summary for volume testing.',
       2,
       'Approved',
       now(),
       'automated'
FROM (SELECT row_number() OVER (ORDER BY id) AS rn, * FROM enrollments) e
CROSS JOIN (SELECT row_number() OVER (ORDER BY sort_order) AS n, * FROM missions_projection) m
WHERE (e.rn + m.n) % 3 <> 0;

INSERT INTO assessments
  (id, evidence_id, enrollment_id, content_version_id, mission_id,
   verdict, assessor_type, assessor_id, rubric_version, rationale)
SELECT 'asm_' || upper(lpad(to_hex((row_number() OVER (ORDER BY id)) + 1000000), 26, '0')),
       id, enrollment_id, content_version_id, mission_id,
       'Approved', 'automated', 'system:seed', 'v1',
       'Seeded automated assessment for volume testing.'
FROM evidence;

INSERT INTO gate_results
  (enrollment_id, content_version_id, mission_id, evidence_id, assessment_id, state, verified_by)
SELECT e.enrollment_id, e.content_version_id, e.mission_id, e.id, a.id, 'Approved', 'automated'
FROM evidence e
JOIN assessments a ON a.evidence_id = e.id;

-- Idempotency records
INSERT INTO idempotency_keys (key, student_id, request_hash, state, response_status, response_body, expires_at)
SELECT 'seed-key-' || n,
       'usr_' || upper(lpad(to_hex(n), 26, '0')),
       'seed-hash',
       'succeeded', 201, '{}'::jsonb, now() + interval '7 days'
FROM generate_series(1, 500) AS n;

-- Outbox: half pending, half published
INSERT INTO outbox (event_id, event_version, aggregate_type, aggregate_id, event_type, aggregate_version, payload, published_at)
SELECT 'evt_' || upper(lpad(to_hex(n), 26, '0')),
       1,
       'Enrollment',
       'enr_' || upper(lpad(to_hex(n), 26, '0')),
       'EnrollmentActivated',
       1,
       jsonb_build_object(
         'enrollmentId', 'enr_' || upper(lpad(to_hex(n), 26, '0')),
         'studentId', 'usr_' || upper(lpad(to_hex(n), 26, '0')),
         'cohortId', 'coh_' || upper(lpad(to_hex(1 + ((n - 1) % 8)), 26, '0')),
         'contentVersionId', (SELECT content_version FROM seed_config)
       ),
       CASE WHEN n % 2 = 0 THEN now() END
FROM generate_series(1, 1000) AS n;

-- Audit trail
INSERT INTO audit_log (actor_type, actor_id, action, resource_type, resource_id)
SELECT 'user', 'usr_' || upper(lpad(to_hex(n), 26, '0')),
       'enrollment.created', 'Enrollment', 'enr_' || upper(lpad(to_hex(n), 26, '0'))
FROM generate_series(1, 500) AS n;

COMMIT;

ANALYZE;

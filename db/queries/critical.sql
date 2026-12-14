-- Critical queries with EXPLAIN (ANALYZE, BUFFERS).
-- Run after db/migrations/0001_init.sql and db/seeds/dev.sql.

-- Q1: mission progress (GET /v1/enrollments/:id/progress)
EXPLAIN (ANALYZE, BUFFERS)
SELECT m.id, m.tier, m.mandatory,
       CASE
         WHEN g.state = 'Approved' THEN 'Approved'
         WHEN g.state = 'Failed' THEN 'Failed'
         WHEN g.id IS NULL THEN 'Available'
         ELSE 'UnderVerification'
       END AS gate_state
FROM missions_projection m
LEFT JOIN gate_results g
  ON g.mission_id = m.id
 AND g.content_version_id = m.content_version_id
 AND g.enrollment_id = 'enr_00000000000000000000000001'
WHERE m.content_version_id = 'cv_00000000000000000000000001'
ORDER BY m.sort_order;

-- Q2: active enrollment lookup (duplicate guard / inspector)
EXPLAIN (ANALYZE, BUFFERS)
SELECT id
FROM enrollments
WHERE student_id = 'usr_00000000000000000000000001'
  AND cohort_id = 'coh_00000000000000000000000001'
  AND state IN ('Active', 'AwaitingCertification');

-- Q3: capacity check under a cohort row lock (POST /v1/enrollments)
BEGIN;
EXPLAIN (ANALYZE, BUFFERS)
SELECT capacity
FROM cohorts
WHERE id = 'coh_00000000000000000000000001'
  AND status = 'active'
  AND ends_at > now()
FOR UPDATE;
EXPLAIN (ANALYZE, BUFFERS)
SELECT count(*)
FROM enrollments
WHERE cohort_id = 'coh_00000000000000000000000001'
  AND state IN ('Active', 'AwaitingCertification');
ROLLBACK;

-- Q4: outbox relay (worker)
EXPLAIN (ANALYZE, BUFFERS)
SELECT id
FROM outbox
WHERE published_at IS NULL
  AND dead_lettered_at IS NULL
  AND next_attempt_at <= now()
ORDER BY next_attempt_at
LIMIT 50
FOR UPDATE SKIP LOCKED;

-- Q5: idempotency lookup (POST /v1/enrollments)
EXPLAIN (ANALYZE, BUFFERS)
SELECT key, request_hash, state, response_status, response_body
FROM idempotency_keys
WHERE key = 'seed-key-1'
  AND student_id = 'usr_00000000000000000000000001';

-- Q6: access projection check (authorization prerequisite)
EXPLAIN (ANALYZE, BUFFERS)
SELECT state
FROM access_projection
WHERE user_id = 'usr_00000000000000000000000001'
  AND course_id = 'crs_00000000000000000000000001';

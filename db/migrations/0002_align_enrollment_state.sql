-- 0002_align_enrollment_state.sql
-- Process: 03.2 / 01.4 (free course alignment)
-- Concern: remove PendingPayment from v1. Paid products add it back later.
-- Lock risk: ACCESS EXCLUSIVE on enrollments; fast on a small, pre-production table.
-- Rollback: forward fix; re-add PendingPayment when a paid product exists.
-- Expand/Contract: contract (the value was never used in v1).
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

ALTER TABLE enrollments DROP CONSTRAINT enrollments_state_check;
ALTER TABLE enrollments ADD CONSTRAINT enrollments_state_check
  CHECK (state IN ('Active', 'AwaitingCertification', 'Completed', 'Cancelled', 'Expired'));

COMMIT;

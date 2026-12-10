-- 0004_cohort_capacity.sql
-- Process: 03.2 (INV-9)
-- Concern: capacity is derived from active enrollments, not a stored counter.
-- Lock risk: ACCESS EXCLUSIVE on cohorts while the column is dropped; short on a small table.
-- Rollback: forward fix; a counter can be re-added as a read projection if needed.
-- Expand/Contract: contract of the stored counter + expand of the enforcement trigger.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

ALTER TABLE cohorts DROP CONSTRAINT cohorts_capacity;
ALTER TABLE cohorts DROP COLUMN enrolled_count;

CREATE FUNCTION enforce_cohort_capacity() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  cap integer;
  used integer;
BEGIN
  IF NEW.state NOT IN ('Active', 'AwaitingCertification') THEN
    RETURN NEW;
  END IF;

  -- Serialize reservations on the cohort row.
  SELECT capacity INTO cap FROM cohorts WHERE id = NEW.cohort_id FOR UPDATE;
  IF cap IS NULL THEN
    RAISE EXCEPTION 'cohort % not found', NEW.cohort_id USING ERRCODE = '23503';
  END IF;

  SELECT count(*) INTO used
    FROM enrollments
   WHERE cohort_id = NEW.cohort_id
     AND state IN ('Active', 'AwaitingCertification');

  IF used > cap THEN
    RAISE EXCEPTION 'cohort % is full (%/%)', NEW.cohort_id, used, cap
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_enforce_cohort_capacity
  AFTER INSERT OR UPDATE OF state, cohort_id ON enrollments
  FOR EACH ROW EXECUTE FUNCTION enforce_cohort_capacity();

COMMIT;

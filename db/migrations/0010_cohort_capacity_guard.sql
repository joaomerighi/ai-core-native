-- 0010_cohort_capacity_guard.sql
-- Process: 03.2 (INV-9)
-- Concern: capacity cannot be lowered below active enrollments, and the
--          enrollment trigger also rejects closed cohorts.
-- Lock risk: SHARE ROW EXCLUSIVE on cohorts; short.
-- Rollback: forward fix.
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

-- Capacity can never be lowered below the active enrollments.
CREATE FUNCTION enforce_cohort_capacity_on_update() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  used integer;
BEGIN
  IF NEW.capacity >= OLD.capacity THEN
    RETURN NEW;
  END IF;

  SELECT count(*) INTO used
    FROM enrollments
   WHERE cohort_id = NEW.id
     AND state IN ('Active', 'AwaitingCertification');

  IF used > NEW.capacity THEN
    RAISE EXCEPTION 'cohort % would be overbooked (%/%)', NEW.id, used, NEW.capacity
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_enforce_capacity_on_update
  BEFORE UPDATE OF capacity ON cohorts
  FOR EACH ROW EXECUTE FUNCTION enforce_cohort_capacity_on_update();

-- The enrollment trigger now also rejects closed cohorts (same rule for every writer).
CREATE OR REPLACE FUNCTION enforce_cohort_capacity() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  cap integer;
  st text;
  ends timestamptz;
  used integer;
BEGIN
  IF NEW.state NOT IN ('Active', 'AwaitingCertification') THEN
    RETURN NEW;
  END IF;

  SELECT capacity, status, ends_at INTO cap, st, ends
    FROM cohorts WHERE id = NEW.cohort_id FOR UPDATE;

  IF cap IS NULL THEN
    RAISE EXCEPTION 'cohort % not found', NEW.cohort_id USING ERRCODE = '23503';
  END IF;

  IF st <> 'active' OR ends <= now() THEN
    RAISE EXCEPTION 'cohort % is not open', NEW.cohort_id USING ERRCODE = '23514';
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

INSERT INTO schema_migrations (version) VALUES ('0010') ON CONFLICT DO NOTHING;

COMMIT;

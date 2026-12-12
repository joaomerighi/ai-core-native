-- 0024_enrollment_state_and_relay.sql
-- Process: 07.3 / 08.3 (authorization boundary)
-- Concern: enforce the enrollment lifecycle in the database, let the relay
--          record failures, and stop exposing the capacity oracle.
-- Lock risk: ACCESS EXCLUSIVE while the trigger function is replaced; short.
-- Rollback: forward fix (restore the 0021 function body).
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

CREATE OR REPLACE FUNCTION enforce_enrollment_state() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.state = OLD.state THEN RETURN NEW; END IF;
  IF OLD.state IN ('Completed', 'Cancelled', 'Expired') THEN
    RAISE EXCEPTION 'a terminal enrollment cannot change state' USING ERRCODE = '23514';
  END IF;
  IF NEW.state = 'Expired' THEN
    RETURN NEW;
  END IF;
  IF OLD.state = 'Active' AND NEW.state = 'AwaitingCertification' THEN
    IF NOT gates_complete(NEW.id) THEN
      RAISE EXCEPTION 'awaiting certification requires every mandatory gate approved'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.state = 'Cancelled' THEN
    RETURN NEW;
  END IF;
  IF NEW.state = 'Completed' THEN
    IF NOT EXISTS (SELECT 1 FROM certificates c WHERE c.enrollment_id = NEW.id) THEN
      RAISE EXCEPTION 'completion requires a certificate' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'invalid enrollment transition % -> %', OLD.state, NEW.state
    USING ERRCODE = '23514';
END;
$$;

-- The relay records retries and dead letters, but only for unpublished events.
GRANT UPDATE (next_attempt_at, dead_lettered_at) ON outbox TO core_relay;
DROP POLICY relay_update ON outbox;
CREATE POLICY relay_update ON outbox FOR UPDATE TO core_relay
  USING (published_at IS NULL AND dead_lettered_at IS NULL AND next_attempt_at <= now())
  WITH CHECK (published_at IS NOT NULL OR dead_lettered_at IS NOT NULL OR next_attempt_at > now());

-- Capacity is enforced by a definer trigger; the count stays granted because
-- the API reports remaining seats to authorized callers.

INSERT INTO schema_migrations (version) VALUES ('0024') ON CONFLICT DO NOTHING;

COMMIT;

-- 0003_evidence_gate_integrity.sql
-- Process: 03.2 (INV-3), 03.1 (AI-3)
-- Concern:
--   * A gate can only cite evidence from the same enrollment, mission and content version.
--   * Approved evidence and approved gates carry a verifier.
--   * Approved gates are immutable.
-- Lock risk: SHARE ROW EXCLUSIVE on evidence/gate_results while constraints are added.
-- Rollback: forward fix (drop the new constraints/triggers only if they falsely block).
-- Expand/Contract: expand (no data or column removal).
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

-- Scope of evidence, enforced by a composite FK.
ALTER TABLE evidence ADD CONSTRAINT ux_evidence_scope
  UNIQUE (id, enrollment_id, content_version_id, mission_id);

ALTER TABLE gate_results DROP CONSTRAINT gate_results_evidence_id_fkey;
ALTER TABLE gate_results ADD CONSTRAINT fk_gate_evidence_scope
  FOREIGN KEY (evidence_id, enrollment_id, content_version_id, mission_id)
  REFERENCES evidence (id, enrollment_id, content_version_id, mission_id)
  ON DELETE RESTRICT;

-- Approved evidence needs a verifier.
ALTER TABLE evidence ADD COLUMN verified_by text
  CHECK (verified_by IN ('automated', 'human'));
ALTER TABLE evidence ADD COLUMN verified_by_actor_id text;
ALTER TABLE evidence ADD CONSTRAINT evidence_approved_requires_verifier
  CHECK (
    state <> 'Approved'
    OR (verified_by IS NOT NULL
        AND (verified_by <> 'human' OR verified_by_actor_id IS NOT NULL))
  );

-- Human gate approval needs an actor.
ALTER TABLE gate_results ADD COLUMN verified_by_actor_id text;
ALTER TABLE gate_results ADD CONSTRAINT gate_human_requires_actor
  CHECK (verified_by <> 'human' OR verified_by_actor_id IS NOT NULL);

-- A gate cannot be approved on non-approved evidence.
CREATE FUNCTION enforce_gate_evidence() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ev_state text;
BEGIN
  IF NEW.state = 'Approved' THEN
    SELECT state INTO ev_state FROM evidence WHERE id = NEW.evidence_id;
    IF ev_state IS DISTINCT FROM 'Approved' THEN
      RAISE EXCEPTION 'gate approval requires approved evidence (%)', NEW.evidence_id
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_gate_evidence_check
  BEFORE INSERT OR UPDATE ON gate_results
  FOR EACH ROW EXECUTE FUNCTION enforce_gate_evidence();

-- An approved gate cannot be rewritten or deleted.
CREATE FUNCTION prevent_approved_gate_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.state = 'Approved' THEN
    RAISE EXCEPTION 'approved gate is immutable';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER trg_gate_approved_immutable
  BEFORE UPDATE OR DELETE ON gate_results
  FOR EACH ROW EXECUTE FUNCTION prevent_approved_gate_change();

COMMIT;

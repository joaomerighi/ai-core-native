-- 0014_assessments.sql
-- Process: 03.2 / 03.4 / 07.3 (A6.2, A6.3)
-- Concern: assessments become the verdict authority; a gate cites an approved one.
-- Lock risk: ACCESS EXCLUSIVE on gate_results (column, trigger swap, backfill rewrite).
-- Rollback: forward fix.
-- Expand/Contract: expand (evidence state columns stay as submission metadata).
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

CREATE TABLE assessments (
  id                 text PRIMARY KEY CHECK (id ~ '^asm_[0-9A-HJKMNP-TV-Z]{26}$'),
  evidence_id        evidence_id NOT NULL,
  enrollment_id      enrollment_id NOT NULL,
  content_version_id content_version_id NOT NULL,
  mission_id         mission_id NOT NULL,
  verdict            text NOT NULL CHECK (verdict IN ('Approved', 'Rejected')),
  assessor_type      text NOT NULL CHECK (assessor_type IN ('human', 'automated', 'ai_advisory')),
  assessor_id        text,
  rubric_version     text NOT NULL,
  rationale          text NOT NULL CHECK (char_length(rationale) >= 20),
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ux_assessments_scope
    UNIQUE (id, enrollment_id, content_version_id, mission_id, evidence_id),
  CONSTRAINT fk_assessments_evidence_scope
    FOREIGN KEY (evidence_id, enrollment_id, content_version_id, mission_id)
    REFERENCES evidence (id, enrollment_id, content_version_id, mission_id)
    ON DELETE RESTRICT,
  CONSTRAINT assessment_human_requires_actor
    CHECK (assessor_type <> 'human' OR assessor_id IS NOT NULL)
);

-- At most one final approved assessment per evidence; AI can never be final.
CREATE UNIQUE INDEX ux_assessments_final
  ON assessments (evidence_id)
  WHERE verdict = 'Approved' AND assessor_type IN ('human', 'automated');

CREATE INDEX ix_assessments_enrollment
  ON assessments (enrollment_id, mission_id, created_at DESC);

-- Backfill one assessment per existing gate result, without tripping the
-- approved-gate immutability trigger.
ALTER TABLE gate_results DISABLE TRIGGER trg_gate_approved_immutable;

INSERT INTO assessments
  (id, evidence_id, enrollment_id, content_version_id, mission_id,
   verdict, assessor_type, assessor_id, rubric_version, rationale)
SELECT 'asm_' || upper(lpad(to_hex(g.id), 26, '0')),
       g.evidence_id,
       g.enrollment_id,
       g.content_version_id,
       g.mission_id,
       CASE WHEN g.state = 'Approved' THEN 'Approved' ELSE 'Rejected' END,
       'automated',
       'system:backfill',
       'v0',
       'Backfill from a pre-assessment gate result during migration 0014.'
FROM gate_results g;

ALTER TABLE gate_results ADD COLUMN assessment_id text;
UPDATE gate_results g
SET assessment_id = 'asm_' || upper(lpad(to_hex(g.id), 26, '0'));
ALTER TABLE gate_results ALTER COLUMN assessment_id SET NOT NULL;

ALTER TABLE gate_results ENABLE TRIGGER trg_gate_approved_immutable;

ALTER TABLE gate_results ADD CONSTRAINT fk_gate_assessment_scope
  FOREIGN KEY (assessment_id, enrollment_id, content_version_id, mission_id, evidence_id)
  REFERENCES assessments (id, enrollment_id, content_version_id, mission_id, evidence_id)
  ON DELETE RESTRICT;

-- The evidence-state trigger is replaced by an assessment-verdict trigger.
DROP TRIGGER IF EXISTS trg_gate_evidence_check ON gate_results;

CREATE FUNCTION enforce_gate_assessment() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  verdict text;
  assessor text;
BEGIN
  IF NEW.state = 'Approved' THEN
    SELECT a.verdict, a.assessor_type INTO verdict, assessor
      FROM assessments a WHERE a.id = NEW.assessment_id;

    IF verdict IS DISTINCT FROM 'Approved'
       OR assessor NOT IN ('human', 'automated') THEN
      RAISE EXCEPTION 'gate approval requires a final approved assessment (%)',
        NEW.assessment_id USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_gate_assessment_check
  BEFORE INSERT OR UPDATE ON gate_results
  FOR EACH ROW EXECUTE FUNCTION enforce_gate_assessment();

-- Assessments are append-only.
CREATE TRIGGER trg_assessments_append_only
  BEFORE UPDATE OR DELETE ON assessments
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

CREATE TRIGGER trg_assessments_no_truncate
  BEFORE TRUNCATE ON assessments
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

INSERT INTO schema_migrations (version) VALUES ('0014') ON CONFLICT DO NOTHING;

COMMIT;

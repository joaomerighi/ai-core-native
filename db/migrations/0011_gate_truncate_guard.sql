-- 0011_gate_truncate_guard.sql
-- Process: 03.2 (INV-4), 03.1 (AI-3)
-- Concern: approved gate results cannot be wiped with TRUNCATE.
-- Lock risk: SHARE ROW EXCLUSIVE on gate_results; short.
-- Rollback: forward fix.
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

CREATE TRIGGER trg_gate_results_no_truncate
  BEFORE TRUNCATE ON gate_results
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

INSERT INTO schema_migrations (version) VALUES ('0011') ON CONFLICT DO NOTHING;

COMMIT;

-- 0006_append_only_hardening.sql
-- Process: 03.2 (INV-4)
-- Concern: append-only tables also reject TRUNCATE (row triggers do not fire on TRUNCATE).
-- Lock risk: SHARE ROW EXCLUSIVE on evidence/audit_log while statement triggers are created.
-- Rollback: forward fix.
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

CREATE TRIGGER trg_evidence_no_truncate
  BEFORE TRUNCATE ON evidence
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

CREATE TRIGGER trg_audit_no_truncate
  BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

COMMIT;

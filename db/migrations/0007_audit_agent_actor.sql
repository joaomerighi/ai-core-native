-- 0007_audit_agent_actor.sql
-- Process: 04.5 / 07.4 (agent audit identity)
-- Concern: an agent audit entry always names the agent (A2A-4).
-- Lock risk: SHARE ROW EXCLUSIVE on audit_log while the constraint is validated.
-- Rollback: forward fix.
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

ALTER TABLE audit_log
  ADD CONSTRAINT audit_agent_requires_actor
  CHECK (actor_type <> 'agent' OR actor_id IS NOT NULL) NOT VALID;

ALTER TABLE audit_log VALIDATE CONSTRAINT audit_agent_requires_actor;

COMMIT;

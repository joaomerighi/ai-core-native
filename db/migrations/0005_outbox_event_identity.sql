-- 0005_outbox_event_identity.sql
-- Process: 03.2 / 03.4 (event envelope)
-- Concern: outbox rows carry a stable event id and version for consumer idempotency.
-- Lock risk: ACCESS EXCLUSIVE on outbox while columns are added; short.
-- Rollback: forward fix.
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

ALTER TABLE outbox ADD COLUMN event_id text;
UPDATE outbox SET event_id = 'evt_' || upper(lpad(to_hex(id), 26, '0'));
ALTER TABLE outbox ALTER COLUMN event_id SET NOT NULL;
ALTER TABLE outbox ADD CONSTRAINT ux_outbox_event_id UNIQUE (event_id);
ALTER TABLE outbox ADD COLUMN event_version integer NOT NULL DEFAULT 1;

COMMIT;

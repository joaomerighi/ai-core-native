-- 0012_outbox_envelope.sql
-- Process: 03.2 / 03.4 (event envelope and ordering)
-- Concern: outbox rows carry the aggregate version and trace id the envelope
--          requires, and event ids match the documented format.
-- Lock risk: ACCESS EXCLUSIVE on outbox while columns are added; short.
-- Rollback: forward fix.
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

ALTER TABLE outbox ADD COLUMN aggregate_version integer;
UPDATE outbox SET aggregate_version = 1 WHERE aggregate_version IS NULL;
ALTER TABLE outbox ALTER COLUMN aggregate_version SET NOT NULL;
ALTER TABLE outbox ADD CONSTRAINT outbox_aggregate_version_positive
  CHECK (aggregate_version > 0);

ALTER TABLE outbox ADD COLUMN trace_id text;

ALTER TABLE outbox ADD CONSTRAINT outbox_event_id_format
  CHECK (event_id ~ '^evt_[0-9A-HJKMNP-TV-Z]{26}$');

INSERT INTO schema_migrations (version) VALUES ('0012') ON CONFLICT DO NOTHING;

COMMIT;

-- 0013_access_origin.sql
-- Process: 01.4 (AC-1), 04.5 (free grant), 07.3 (authorization)
-- Concern: Access records its origin (payment or free grant) and the actor,
--          so a free course does not need a fake order.
-- Lock risk: ACCESS EXCLUSIVE on access_projection while columns change; small.
-- Rollback: forward fix.
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

ALTER TABLE access_projection ALTER COLUMN source_order_id DROP NOT NULL;

ALTER TABLE access_projection ADD COLUMN origin text NOT NULL DEFAULT 'payment'
  CHECK (origin IN ('payment', 'grant'));

ALTER TABLE access_projection ADD COLUMN granted_by text;

ALTER TABLE access_projection ADD CONSTRAINT access_origin_reference
  CHECK (
    (origin = 'payment' AND source_order_id IS NOT NULL)
    OR (origin = 'grant' AND source_order_id IS NULL)
  );

INSERT INTO schema_migrations (version) VALUES ('0013') ON CONFLICT DO NOTHING;

COMMIT;

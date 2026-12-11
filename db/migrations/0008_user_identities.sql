-- 0008_user_identities.sql
-- Process: 07.3 / 04.5 (identity bridge), 03.2 (migration bookkeeping)
-- Concern:
--   * Map external IdP subjects (Clerk) to internal users.
--   * Backfill schema_migrations for 0002-0007 (they predate the bookkeeping rule).
--   * Allow a federated user without an email copy (Clerk remains the source).
-- Lock risk: SHARE ROW EXCLUSIVE on users while the NOT NULL is dropped; small table.
-- Rollback: forward fix.
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

INSERT INTO schema_migrations (version)
VALUES ('0002'), ('0003'), ('0004'), ('0005'), ('0006'), ('0007')
ON CONFLICT DO NOTHING;

CREATE TABLE user_identities (
  provider   text NOT NULL,
  subject    text NOT NULL,
  user_id    user_id NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  email      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, subject)
);

CREATE INDEX ix_user_identities_user ON user_identities (user_id);

ALTER TABLE users ALTER COLUMN email DROP NOT NULL;

INSERT INTO schema_migrations (version) VALUES ('0008') ON CONFLICT DO NOTHING;

COMMIT;

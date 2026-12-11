-- 0009_user_roles.sql
-- Process: 07.3 (authorization), 04.5 (identity)
-- Concern: roles live in our domain with history, not in the IdP metadata.
-- Lock risk: SHARE ROW EXCLUSIVE on users for the FK; new table.
-- Rollback: forward fix.
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

CREATE TABLE user_roles (
  id         bigserial PRIMARY KEY,
  user_id    user_id NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('student', 'instructor', 'admin')),
  granted_by text NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CHECK (revoked_at IS NULL OR revoked_at >= granted_at)
);

-- One active role per user; history is kept by revoking rows.
CREATE UNIQUE INDEX ux_user_roles_active ON user_roles (user_id) WHERE revoked_at IS NULL;
CREATE INDEX ix_user_roles_user ON user_roles (user_id, granted_at DESC);

INSERT INTO schema_migrations (version) VALUES ('0009') ON CONFLICT DO NOTHING;

COMMIT;

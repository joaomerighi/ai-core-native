-- 0016_cohort_instructors.sql
-- Process: 07.3 (authorization)
-- Concern: instructors are explicitly assigned to cohorts.
-- Lock risk: SHARE ROW EXCLUSIVE on cohorts/users for the FKs; new table.
-- Rollback: forward fix.
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

CREATE TABLE cohort_instructors (
  cohort_id  cohort_id NOT NULL REFERENCES cohorts (id) ON DELETE CASCADE,
  user_id    user_id   NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  granted_by text      NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cohort_id, user_id)
);

CREATE INDEX ix_cohort_instructors_user ON cohort_instructors (user_id);

INSERT INTO schema_migrations (version) VALUES ('0016') ON CONFLICT DO NOTHING;

COMMIT;

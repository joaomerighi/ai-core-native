-- 0001_init.sql
-- Enrollment slice: identity, catalog projection, learning, commerce projection, outbox.
-- Target: Postgres 16+
--
-- Conventions:
--   * IDs are opaque prefixed ULIDs, enforced by domains.
--   * Enums are text + CHECK (migration-friendly; see ADR-0005).
--   * Derived values (progress, totals) are never stored.
--   * Timestamps are timestamptz (UTC).

BEGIN;

CREATE TABLE schema_migrations (
  version    text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Domains (opaque identifiers)
-- ---------------------------------------------------------------------------

CREATE DOMAIN user_id AS text
  CHECK (VALUE ~ '^usr_[0-9A-HJKMNP-TV-Z]{26}$');

CREATE DOMAIN cohort_id AS text
  CHECK (VALUE ~ '^coh_[0-9A-HJKMNP-TV-Z]{26}$');

CREATE DOMAIN enrollment_id AS text
  CHECK (VALUE ~ '^enr_[0-9A-HJKMNP-TV-Z]{26}$');

CREATE DOMAIN content_version_id AS text
  CHECK (VALUE ~ '^cv_[0-9A-HJKMNP-TV-Z]{26}$');

CREATE DOMAIN evidence_id AS text
  CHECK (VALUE ~ '^evd_[0-9A-HJKMNP-TV-Z]{26}$');

CREATE DOMAIN mission_id AS text
  CHECK (VALUE ~ '^[a-z0-9][a-z0-9_]*$');

-- ---------------------------------------------------------------------------
-- Identity
-- ---------------------------------------------------------------------------

CREATE TABLE users (
  id           user_id PRIMARY KEY,
  email        text NOT NULL,
  display_name text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX ux_users_email_lower ON users (lower(email));

-- In v1 one user maps to one student (INV-8). The student id is the user id.
CREATE TABLE students (
  id         user_id PRIMARY KEY REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Commerce projection (owned by Commerce; read model here)
-- ---------------------------------------------------------------------------

CREATE TABLE access_projection (
  user_id        user_id NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  course_id      text NOT NULL,
  state          text NOT NULL CHECK (state IN ('granted', 'revoked')),
  source_order_id text NOT NULL,
  granted_at     timestamptz NOT NULL,
  revoked_at     timestamptz,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, course_id),
  CONSTRAINT access_revoked_consistency
    CHECK ((state = 'revoked') = (revoked_at IS NOT NULL))
);

-- ---------------------------------------------------------------------------
-- Learning: cohorts and enrollments
-- ---------------------------------------------------------------------------

CREATE TABLE cohorts (
  id                 cohort_id PRIMARY KEY,
  course_id          text NOT NULL,
  content_version_id content_version_id NOT NULL,
  modality           text NOT NULL CHECK (modality IN ('live', 'self_paced')),
  capacity           integer NOT NULL CHECK (capacity > 0),
  enrolled_count     integer NOT NULL DEFAULT 0 CHECK (enrolled_count >= 0),
  starts_at          timestamptz NOT NULL,
  ends_at            timestamptz NOT NULL,
  status             text NOT NULL DEFAULT 'active'
                       CHECK (status IN ('draft', 'active', 'ended', 'archived')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cohorts_dates CHECK (ends_at > starts_at),
  CONSTRAINT cohorts_capacity CHECK (enrolled_count <= capacity),
  -- Enables the composite FK that pins an enrollment to its cohort version.
  CONSTRAINT ux_cohorts_id_version UNIQUE (id, content_version_id)
);

CREATE INDEX ix_cohorts_active ON cohorts (ends_at)
  WHERE status = 'active';

CREATE TABLE enrollments (
  id                 enrollment_id PRIMARY KEY,
  student_id         user_id NOT NULL REFERENCES students (id) ON DELETE RESTRICT,
  cohort_id          cohort_id NOT NULL,
  content_version_id content_version_id NOT NULL,
  state              text NOT NULL
                       CHECK (state IN ('PendingPayment', 'Active', 'AwaitingCertification',
                                        'Completed', 'Cancelled', 'Expired')),
  started_at         timestamptz NOT NULL DEFAULT now(),
  completed_at       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT enrollments_completed_consistency
    CHECK ((state = 'Completed') = (completed_at IS NOT NULL)),
  -- INV-6: the enrollment's content version always matches its cohort's.
  CONSTRAINT fk_enrollments_cohort_version
    FOREIGN KEY (cohort_id, content_version_id)
    REFERENCES cohorts (id, content_version_id) ON DELETE RESTRICT,
  -- Enables composite FKs from evidence and gate_results.
  CONSTRAINT ux_enrollments_id_version UNIQUE (id, content_version_id)
);

-- INV-1: at most one active enrollment per (student, cohort).
CREATE UNIQUE INDEX ux_enrollments_active
  ON enrollments (student_id, cohort_id)
  WHERE state IN ('Active', 'AwaitingCertification');

CREATE INDEX ix_enrollments_student ON enrollments (student_id, created_at DESC);
CREATE INDEX ix_enrollments_cohort_state ON enrollments (cohort_id, state);

-- ---------------------------------------------------------------------------
-- Content catalog projection (owned by Content Catalog)
-- ---------------------------------------------------------------------------

CREATE TABLE missions_projection (
  id                 mission_id NOT NULL,
  content_version_id content_version_id NOT NULL,
  code               text NOT NULL,
  title              text NOT NULL,
  tier               smallint NOT NULL CHECK (tier IN (1, 2, 3)),
  phase              smallint NOT NULL CHECK (phase BETWEEN 1 AND 10),
  mandatory          boolean NOT NULL DEFAULT true,
  sort_order         integer NOT NULL,
  PRIMARY KEY (content_version_id, id),
  UNIQUE (content_version_id, code)
);

-- ---------------------------------------------------------------------------
-- Learning: evidence and gate results (append-only)
-- ---------------------------------------------------------------------------

CREATE TABLE evidence (
  id                 evidence_id PRIMARY KEY,
  enrollment_id      enrollment_id NOT NULL,
  content_version_id content_version_id NOT NULL,
  mission_id         mission_id NOT NULL,
  version            integer NOT NULL CHECK (version > 0),
  commit_ref         text NOT NULL CHECK (char_length(commit_ref) >= 4),
  artifact           text NOT NULL DEFAULT '',
  summary            text NOT NULL CHECK (char_length(summary) >= 25),
  confidence         smallint NOT NULL CHECK (confidence BETWEEN 1 AND 3),
  state              text NOT NULL
                       CHECK (state IN ('Draft', 'Submitted', 'UnderReview', 'Approved', 'Rejected')),
  submitted_at       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (enrollment_id, mission_id, version),
  CONSTRAINT evidence_submitted_consistency
    CHECK ((state = 'Draft') = (submitted_at IS NULL)),
  CONSTRAINT fk_evidence_enrollment_version
    FOREIGN KEY (enrollment_id, content_version_id)
    REFERENCES enrollments (id, content_version_id) ON DELETE RESTRICT,
  CONSTRAINT fk_evidence_mission
    FOREIGN KEY (content_version_id, mission_id)
    REFERENCES missions_projection (content_version_id, id) ON DELETE RESTRICT
);

-- INV-4: append-only. The application role has no UPDATE/DELETE grant.
CREATE INDEX ix_evidence_enrollment ON evidence (enrollment_id, mission_id, version DESC);

CREATE TABLE gate_results (
  id                 bigserial PRIMARY KEY,
  enrollment_id      enrollment_id NOT NULL,
  content_version_id content_version_id NOT NULL,
  mission_id         mission_id NOT NULL,
  evidence_id        evidence_id NOT NULL REFERENCES evidence (id) ON DELETE RESTRICT,
  state              text NOT NULL CHECK (state IN ('Approved', 'Failed')),
  verified_by        text NOT NULL CHECK (verified_by IN ('automated', 'human', 'ai_advisory')),
  verified_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (enrollment_id, mission_id),
  CONSTRAINT fk_gate_enrollment_version
    FOREIGN KEY (enrollment_id, content_version_id)
    REFERENCES enrollments (id, content_version_id) ON DELETE RESTRICT,
  CONSTRAINT fk_gate_mission
    FOREIGN KEY (content_version_id, mission_id)
    REFERENCES missions_projection (content_version_id, id) ON DELETE RESTRICT,
  -- INV-3 / AI boundary: AI can never be the final approver of a gate.
  CONSTRAINT gate_ai_never_approves
    CHECK (NOT (state = 'Approved' AND verified_by = 'ai_advisory'))
);

-- ---------------------------------------------------------------------------
-- Idempotency
-- ---------------------------------------------------------------------------

CREATE TABLE idempotency_keys (
  key             text NOT NULL CHECK (char_length(key) BETWEEN 8 AND 64),
  student_id      user_id NOT NULL REFERENCES students (id) ON DELETE RESTRICT,
  request_hash    text NOT NULL,
  state           text NOT NULL CHECK (state IN ('in_progress', 'succeeded')),
  response_status integer,
  response_body   jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  PRIMARY KEY (key, student_id),
  CONSTRAINT idempotency_response_consistency
    CHECK ((state = 'succeeded') = (response_status IS NOT NULL AND response_body IS NOT NULL))
);

CREATE INDEX ix_idempotency_expiry ON idempotency_keys (expires_at);

-- ---------------------------------------------------------------------------
-- Outbox and audit
-- ---------------------------------------------------------------------------

CREATE TABLE outbox (
  id               bigserial PRIMARY KEY,
  aggregate_type   text NOT NULL,
  aggregate_id     text NOT NULL,
  event_type       text NOT NULL,
  payload          jsonb NOT NULL,
  occurred_at      timestamptz NOT NULL DEFAULT now(),
  published_at     timestamptz,
  attempts         integer NOT NULL DEFAULT 0,
  next_attempt_at  timestamptz NOT NULL DEFAULT now(),
  dead_lettered_at timestamptz
);

CREATE INDEX ix_outbox_pending ON outbox (next_attempt_at)
  WHERE published_at IS NULL AND dead_lettered_at IS NULL;

CREATE TABLE audit_log (
  id            bigserial PRIMARY KEY,
  actor_type    text NOT NULL CHECK (actor_type IN ('user', 'system', 'agent')),
  actor_id      text,
  action        text NOT NULL,
  resource_type text NOT NULL,
  resource_id   text NOT NULL,
  metadata      jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ix_audit_resource ON audit_log (resource_type, resource_id, occurred_at DESC);

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------

CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_users_updated
  BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_access_updated
  BEFORE UPDATE ON access_projection FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_cohorts_updated
  BEFORE UPDATE ON cohorts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_enrollments_updated
  BEFORE UPDATE ON enrollments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Append-only enforcement at the database level (INV-4).
CREATE FUNCTION reject_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER trg_evidence_append_only
  BEFORE UPDATE OR DELETE ON evidence
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

CREATE TRIGGER trg_audit_append_only
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

INSERT INTO schema_migrations (version) VALUES ('0001');

COMMIT;

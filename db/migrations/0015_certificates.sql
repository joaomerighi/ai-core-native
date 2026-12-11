-- 0015_certificates.sql
-- Process: 03.2 / 03.4 (A6.4)
-- Concern: one immutable, verifiable certificate per completed enrollment.
-- Lock risk: SHARE ROW EXCLUSIVE on enrollments for the composite FK; new table.
-- Rollback: forward fix.
-- Expand/Contract: expand.
SET lock_timeout = '3s';
SET statement_timeout = '60s';

BEGIN;

CREATE TABLE certificates (
  id                 text PRIMARY KEY CHECK (id ~ '^crt_[0-9A-HJKMNP-TV-Z]{26}$'),
  enrollment_id      enrollment_id NOT NULL UNIQUE,
  content_version_id content_version_id NOT NULL,
  issued_at          timestamptz NOT NULL,
  verification_hash  text NOT NULL UNIQUE CHECK (verification_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT fk_certificate_enrollment_version
    FOREIGN KEY (enrollment_id, content_version_id)
    REFERENCES enrollments (id, content_version_id)
    ON DELETE RESTRICT
);

-- A certificate only exists for a live or completed enrollment.
CREATE FUNCTION enforce_certificate_enrollment_state() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  st text;
BEGIN
  SELECT state INTO st FROM enrollments WHERE id = NEW.enrollment_id;
  IF st NOT IN ('Active', 'AwaitingCertification', 'Completed') THEN
    RAISE EXCEPTION 'certificate requires a live enrollment (%)', st
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_certificate_enrollment_state
  BEFORE INSERT ON certificates
  FOR EACH ROW EXECUTE FUNCTION enforce_certificate_enrollment_state();

CREATE TRIGGER trg_certificates_append_only
  BEFORE UPDATE OR DELETE ON certificates
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

CREATE TRIGGER trg_certificates_no_truncate
  BEFORE TRUNCATE ON certificates
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

INSERT INTO schema_migrations (version) VALUES ('0015') ON CONFLICT DO NOTHING;

COMMIT;

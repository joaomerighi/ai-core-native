-- Phase 08: dedicated API principal, scoped identity provisioning and shared quotas.
-- Expand only. Deploy the API after provisioning login credentials out of band.
-- Roll back the binary before revoking grants. Never reuse an existing cluster role.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE ROLE core_api NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT app_runtime TO core_api WITH INHERIT FALSE, SET TRUE;
GRANT USAGE ON SCHEMA public TO core_api;
CREATE ROLE core_relay NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO core_relay;
GRANT SELECT (id, event_id, attempts, published_at, next_attempt_at, dead_lettered_at),
  UPDATE (published_at, attempts) ON outbox TO core_relay;
CREATE POLICY relay_read ON outbox FOR SELECT TO core_relay USING (true);
CREATE POLICY relay_update ON outbox FOR UPDATE TO core_relay
  USING (published_at IS NULL AND dead_lettered_at IS NULL AND next_attempt_at <= now())
  WITH CHECK (published_at IS NOT NULL);

CREATE FUNCTION api_clerk_identity(subject_key text, supplied_email text, candidate user_id)
RETURNS TABLE(mapped_id user_id, created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF subject_key IS NULL OR btrim(subject_key) = '' THEN
    RAISE EXCEPTION 'Missing Clerk subject';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('clerk'), hashtext(subject_key));
  SELECT user_id INTO mapped_id FROM public.user_identities
    WHERE provider = 'clerk' AND subject = subject_key;
  created := NOT FOUND;
  IF created THEN
    mapped_id := candidate;
    BEGIN
      INSERT INTO public.users (id, email) VALUES (mapped_id, supplied_email);
    EXCEPTION WHEN unique_violation THEN
      INSERT INTO public.users (id, email) VALUES (mapped_id, NULL);
    END;
    INSERT INTO public.students (id) VALUES (mapped_id);
    INSERT INTO public.user_identities (provider, subject, user_id, email)
      VALUES ('clerk', subject_key, mapped_id, supplied_email);
  END IF;
  RETURN NEXT;
END;
$$;

CREATE TABLE api_rate_windows (
  bucket text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  hits bigint NOT NULL
);
CREATE INDEX api_rate_expiry ON api_rate_windows (expires_at);
REVOKE ALL ON api_rate_windows FROM PUBLIC, app_runtime, core_api;

CREATE FUNCTION api_take_quota(bucket_key text, max_hits integer, duration_ms integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  ts timestamptz := clock_timestamp();
  result public.api_rate_windows%ROWTYPE;
BEGIN
  IF length(bucket_key) NOT BETWEEN 1 AND 128 OR max_hits < 1 OR duration_ms NOT BETWEEN 1 AND 86400000 THEN
    RAISE EXCEPTION 'Invalid quota parameters';
  END IF;
  INSERT INTO public.api_rate_windows AS w VALUES
    (bucket_key, ts + duration_ms * interval '1 millisecond', 1)
  ON CONFLICT (bucket) DO UPDATE SET
    hits = CASE WHEN w.expires_at <= ts THEN 1 ELSE w.hits + 1 END,
    expires_at = CASE WHEN w.expires_at <= ts THEN excluded.expires_at ELSE w.expires_at END
  RETURNING * INTO result;
  IF result.hits = 1 THEN
    DELETE FROM public.api_rate_windows WHERE bucket IN (
      SELECT bucket FROM public.api_rate_windows WHERE expires_at <= ts
      ORDER BY expires_at LIMIT 32 FOR UPDATE SKIP LOCKED
    );
  END IF;
  RETURN CASE WHEN result.hits <= max_hits THEN 0 ELSE
    greatest(1, ceil(extract(epoch FROM result.expires_at - ts))::integer) END;
END;
$$;

REVOKE ALL ON FUNCTION api_clerk_identity(text,text,user_id),
  api_take_quota(text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api_clerk_identity(text,text,user_id),
  api_take_quota(text,integer,integer) TO core_api;

CREATE OR REPLACE FUNCTION is_cohort_instructor(target cohort_id) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.cohort_instructors i JOIN public.user_roles r USING (user_id)
    WHERE i.cohort_id = target AND i.user_id = public.current_app_user()
      AND r.role = 'instructor' AND r.revoked_at IS NULL
  )
$$;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM app_runtime;
GRANT USAGE ON SEQUENCE gate_results_id_seq, audit_log_id_seq, outbox_id_seq TO app_runtime;
REVOKE UPDATE ON enrollments FROM app_runtime;
GRANT UPDATE (state, completed_at) ON enrollments TO app_runtime;

ALTER POLICY evidence_insert ON evidence WITH CHECK (EXISTS (
  SELECT 1 FROM enrollments e WHERE e.id = evidence.enrollment_id
    AND e.student_id = current_app_user() AND e.state IN ('Active','AwaitingCertification')
));
CREATE POLICY assessment_actor ON assessments AS RESTRICTIVE FOR INSERT TO app_runtime
  WITH CHECK (assessor_id = current_app_user()::text);
CREATE POLICY gate_actor ON gate_results AS RESTRICTIVE FOR INSERT TO app_runtime
  WITH CHECK (verified_by <> 'human' OR verified_by_actor_id = current_app_user());
ALTER POLICY audit_insert ON audit_log WITH CHECK (
  current_app_user() IS NOT NULL AND aggregate_visible(resource_type, resource_id)
  AND ((actor_type = 'user' AND actor_id = current_app_user()::text)
    OR (actor_type = 'system' AND actor_id = 'system' AND action = 'CertificateIssued'
      AND resource_type = 'Certificate'))
);

INSERT INTO schema_migrations(version) VALUES ('0023');
COMMIT;

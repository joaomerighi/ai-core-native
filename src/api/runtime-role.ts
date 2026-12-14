import type { Pool } from 'pg';

/** Check the actual database principal, including effective grants through memberships. */
export async function assertRuntimeRole(pool: Pool) {
  const result = await pool.query<{ safe: boolean }>(`
    SELECT current_user = 'core_api' AND session_user = current_user
      AND NOT pg_has_role(current_user, 'app_runtime', 'USAGE')
      AND pg_has_role(current_user, 'app_runtime', 'SET')
      AND NOT EXISTS (
        SELECT 1 FROM pg_roles r WHERE pg_has_role(current_user, r.oid, 'MEMBER')
        AND (r.rolname NOT IN ('core_api', 'app_runtime') OR r.rolsuper OR r.rolbypassrls
          OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication
          OR has_schema_privilege(r.oid, 'public', 'CREATE')
          OR EXISTS (
            SELECT 1 FROM pg_class s WHERE s.relkind='S' AND s.relnamespace='public'::regnamespace
            AND (has_sequence_privilege(r.oid,s.oid,'UPDATE,SELECT')
              OR (has_sequence_privilege(r.oid,s.oid,'USAGE') AND
                (r.rolname <> 'app_runtime' OR s.relname NOT IN ('gate_results_id_seq','audit_log_id_seq','outbox_id_seq'))))
          )
          OR EXISTS (
            SELECT 1 FROM pg_class t
            WHERE t.relnamespace = 'public'::regnamespace AND t.relkind IN ('r','p','v','m','f')
            AND (
              has_table_privilege(r.oid, t.oid, 'DELETE,TRUNCATE,TRIGGER')
              OR has_any_column_privilege(r.oid, t.oid, 'REFERENCES')
              OR (r.rolname = 'core_api' AND has_any_column_privilege(r.oid, t.oid, 'SELECT,INSERT,UPDATE'))
              OR (has_any_column_privilege(r.oid, t.oid, 'SELECT') AND t.relname NOT IN
                ('users','students','enrollments','evidence','assessments','gate_results','certificates',
                 'idempotency_keys','cohorts','missions_projection','access_projection','user_roles','cohort_instructors'))
              OR (has_any_column_privilege(r.oid, t.oid, 'INSERT') AND t.relname NOT IN
                ('enrollments','evidence','assessments','gate_results','certificates','idempotency_keys','outbox','audit_log'))
              OR (has_any_column_privilege(r.oid, t.oid, 'UPDATE') AND t.relname <> 'idempotency_keys'
                AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped
                  AND has_column_privilege(r.oid,t.oid,a.attnum,'UPDATE')
                  AND (t.relname,a.attname) NOT IN (('cohorts','updated_at'),('enrollments','state'),('enrollments','completed_at'))))
            )
          )
          OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relowner = r.oid AND c.relnamespace = 'public'::regnamespace))
      )
      AND has_function_privilege('public.api_take_quota(text,integer,integer)', 'EXECUTE')
      AND has_function_privilege('public.api_clerk_identity(text,text,public.user_id)', 'EXECUTE')
      AS safe
  `);
  if (result.rows[0]?.safe !== true)
    throw new Error('Unsafe database runtime principal');
}

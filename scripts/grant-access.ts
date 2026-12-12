import { Pool } from 'pg';

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

const userId = flag('--user');
const courseId = flag('--course');
const grantedBy = flag('--by') ?? 'system';

if (!userId || !courseId) {
  console.error(
    'Usage: npm run access:grant -- --user <usr_...> --course <course id> [--by <actor>]',
  );
  process.exit(1);
}

const connectionString = process.env['ADMIN_DATABASE_URL'];
if (!connectionString) throw new Error('ADMIN_DATABASE_URL is required');

const pool = new Pool({ connectionString });
const client = await pool.connect();
let broken = false;
const onError = () => {
  broken = true;
};
client.on('error', onError);
try {
  await client.query('BEGIN');
  await client.query(
    `INSERT INTO access_projection
       (user_id, course_id, state, source_order_id, origin, granted_by, granted_at)
     VALUES ($1, $2, 'granted', NULL, 'grant', $3, now())
     ON CONFLICT (user_id, course_id) DO UPDATE
       SET state = 'granted', origin = 'grant', granted_by = EXCLUDED.granted_by,
           source_order_id = NULL, revoked_at = NULL, updated_at = now()`,
    [userId, courseId, grantedBy],
  );
  await client.query(
    `INSERT INTO audit_log (actor_type, actor_id, action, resource_type, resource_id, metadata)
     VALUES ($4, $3, 'access.granted', 'Access', $1, jsonb_build_object('courseId', $2::text))`,
    [
      userId,
      courseId,
      grantedBy,
      grantedBy.startsWith('usr_') ? 'user' : 'system',
    ],
  );
  await client.query('COMMIT');
  console.log(`Granted access to ${userId} for ${courseId}`);
} catch (error) {
  try {
    await client.query('ROLLBACK');
  } catch {
    broken = true;
  }
  throw error;
} finally {
  client.removeListener('error', onError);
  client.release(broken);
  await pool.end();
}

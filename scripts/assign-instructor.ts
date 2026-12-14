import { Pool } from 'pg';

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

const cohortId = flag('--cohort');
const userId = flag('--user');
const grantedBy = flag('--by') ?? 'system';

if (!cohortId || !userId) {
  console.error(
    'Usage: npm run cohort:instructor -- --cohort <coh_...> --user <usr_...> [--by <actor>]',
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
  const role = await client.query(
    "SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'instructor' AND revoked_at IS NULL",
    [userId],
  );
  if (role.rowCount === 0) {
    throw new Error(
      `${userId} has no active instructor role; run: npm run roles:grant -- --user ${userId} --role instructor --by ${grantedBy}`,
    );
  }
  await client.query(
    `INSERT INTO cohort_instructors (cohort_id, user_id, granted_by)
     VALUES ($1, $2, $3)
     ON CONFLICT (cohort_id, user_id) DO NOTHING`,
    [cohortId, userId, grantedBy],
  );
  await client.query(
    `INSERT INTO audit_log (actor_type, actor_id, action, resource_type, resource_id, metadata)
     VALUES ($3, $2, 'cohort.instructor_assigned', 'Cohort', $1,
             jsonb_build_object('userId', $4::text))`,
    [
      cohortId,
      grantedBy,
      grantedBy.startsWith('usr_') ? 'user' : 'system',
      userId,
    ],
  );
  await client.query('COMMIT');
  console.log(`Assigned ${userId} to cohort ${cohortId}`);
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

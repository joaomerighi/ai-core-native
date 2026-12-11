import { Pool } from 'pg';
import { grantRole } from '../src/api/user-roles';
import { ROLES, type Role } from '../src/contracts/roles';

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

const role = flag('--role') as Role | undefined;
const userId = flag('--user');
const email = flag('--email');
const grantedBy = flag('--by') ?? 'system';

if (!role || !ROLES.includes(role) || (!userId && !email)) {
  console.error(
    'Usage: npm run roles:grant -- --role <student|instructor|admin> (--user <usr_...> | --email <email>) [--by <actor>]',
  );
  process.exit(1);
}

const connectionString = process.env['ADMIN_DATABASE_URL'];
if (!connectionString) throw new Error('ADMIN_DATABASE_URL is required');

const pool = new Pool({ connectionString });
try {
  let target = userId;
  if (!target && email) {
    const result = await pool.query<{ id: string }>(
      'SELECT id FROM users WHERE lower(email) = lower($1)',
      [email],
    );
    target = result.rows[0]?.id;
  }
  if (!target) throw new Error('User not found');

  await grantRole(pool, { userId: target, role, grantedBy });
  console.log(`Granted ${role} to ${target}`);
} finally {
  await pool.end();
}

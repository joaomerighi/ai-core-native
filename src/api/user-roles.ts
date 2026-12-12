import type { Pool } from 'pg';
import type { Role } from '../contracts/roles';

export interface GrantRoleInput {
  userId: string;
  role: Role;
  grantedBy: string;
}

/**
 * Grants a role, revoking the previous active one in the same transaction,
 * and records the change in audit_log.
 */
export async function grantRole(
  pool: Pool,
  input: GrantRoleInput,
): Promise<void> {
  const client = await pool.connect();
  let broken = false;
  const onError = () => {
    broken = true;
  };
  client.on('error', onError);
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      input.userId,
    ]);
    await client.query(
      'UPDATE user_roles SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [input.userId],
    );
    await client.query(
      'INSERT INTO user_roles (user_id, role, granted_by) VALUES ($1, $2, $3)',
      [input.userId, input.role, input.grantedBy],
    );
    await client.query(
      `INSERT INTO audit_log (actor_type, actor_id, action, resource_type, resource_id, metadata)
       VALUES ($4, $1, 'role.granted', 'User', $2, jsonb_build_object('role', $3::text))`,
      [
        input.grantedBy,
        input.userId,
        input.role,
        input.grantedBy.startsWith('usr_') ? 'user' : 'system',
      ],
    );
    await client.query('COMMIT');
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
  }
}

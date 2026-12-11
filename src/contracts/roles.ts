export const ROLES = ['student', 'instructor', 'admin'] as const;
export type Role = (typeof ROLES)[number];

const RANK: Record<Role, number> = { student: 0, instructor: 1, admin: 2 };

/** Returns the most privileged active role; defaults to student. */
export function highestRole(roles: readonly Role[]): Role {
  return roles.reduce<Role>(
    (best, role) => (RANK[role] > RANK[best] ? role : best),
    'student',
  );
}

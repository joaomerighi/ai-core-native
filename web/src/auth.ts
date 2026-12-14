export type Role = 'student' | 'instructor' | 'admin';

export interface Identity {
  userId: string;
  role: Role;
}

const STORAGE_KEY = 'core.identity';
const DEFAULT_IDENTITY: Identity = {
  userId: 'usr_00000000000000000000000001',
  role: 'student',
};

export const isStaff = (role: Role): boolean => role !== 'student';

/** Dev identity only: Clerk sign-in replaces this when its keys exist. */
export function loadIdentity(): Identity {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_IDENTITY;
    const parsed = JSON.parse(raw) as Partial<Identity>;
    if (
      typeof parsed.userId === 'string' &&
      /^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(parsed.userId) &&
      (parsed.role === 'student' ||
        parsed.role === 'instructor' ||
        parsed.role === 'admin')
    ) {
      return { userId: parsed.userId, role: parsed.role };
    }
  } catch {
    // Ignore a corrupted value and fall back to the default.
  }
  return DEFAULT_IDENTITY;
}

export function saveIdentity(identity: Identity): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
}

export function authHeader(identity: Identity): string {
  return `Bearer dev:${identity.userId}:${identity.role}`;
}

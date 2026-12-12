import type { components } from '../../src/contracts/generated/api';

export type ProgressResponse = components['schemas']['ProgressResponse'];
export type TierProgress = components['schemas']['TierProgress'];
export type MissionProgress = components['schemas']['MissionProgress'];
export type GateState = components['schemas']['GateState'];

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const apiUrl = () => import.meta.env['VITE_API_URL'] ?? 'http://127.0.0.1:8080';
const enrollmentId = () =>
  import.meta.env['VITE_ENROLLMENT_ID'] ?? 'enr_00000000000000000000000001';

/** Dev bearer only. Clerk sign-in is wired when its keys exist. */
function authHeaders(): Record<string, string> {
  const mode = import.meta.env['VITE_AUTH_MODE'] ?? 'dev';
  if (mode !== 'dev') {
    throw new Error('Clerk sign-in is not wired in this build.');
  }
  const user =
    import.meta.env['VITE_DEV_USER'] ?? 'usr_00000000000000000000000001';
  return { authorization: `Bearer dev:${user}:student` };
}

export async function fetchProgress(
  signal?: AbortSignal,
): Promise<ProgressResponse> {
  const init: RequestInit = { headers: authHeaders() };
  if (signal) init.signal = signal;
  const response = await fetch(
    `${apiUrl()}/v1/enrollments/${enrollmentId()}/progress`,
    init,
  );
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      response.status,
      body?.error?.message ?? `Request failed (${response.status}).`,
      response.headers.get('x-request-id') ?? undefined,
    );
  }
  return body as ProgressResponse;
}

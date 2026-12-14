import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { Identity } from './auth';
import { AdminEnrollmentPage } from './pages/AdminEnrollmentPage';
import { AdminPage } from './pages/AdminPage';
import { HomePage } from './pages/HomePage';
import { MissionPage } from './pages/MissionPage';

const STUDENT = 'usr_01JABCDEFGHJKMNPQRSTVWXYZ1';
const ENROLLMENT = 'enr_01JABCDEFGHJKMNPQRSTVWXYZ4';
const COHORT = 'coh_01JABCDEFGHJKMNPQRSTVWXYZ0';
const student: Identity = { userId: STUDENT, role: 'student' };
const instructor: Identity = {
  userId: 'usr_01JABCDEFGHJKMNPQRSTVWXYZ3',
  role: 'instructor',
};

const progress = {
  enrollmentId: ENROLLMENT,
  state: 'Active',
  contentVersionId: 'cv_01JABCDEFGHJKMNPQRSTVWXYZ3',
  updatedAt: '2026-12-10T17:35:00Z',
  progress: {
    mandatoryGates: 2,
    approvedGates: 1,
    percent: 50,
    byTier: [
      { tier: 1, approved: 1, total: 2 },
      { tier: 2, approved: 0, total: 0 },
      { tier: 3, approved: 0, total: 0 },
    ],
    missions: [
      {
        missionId: 'p01_1',
        code: '01.1',
        title: 'Problem, Pain & JTBD',
        tier: 1,
        gateState: 'Available',
      },
      {
        missionId: 'p01_2',
        code: '01.2',
        title: 'Feasibility & Risk',
        tier: 1,
        gateState: 'Approved',
      },
    ],
  },
};

interface Route {
  method: string;
  path: string;
  body: unknown;
  status?: number;
}

function mockFetch(routes: Route[]) {
  const calls: {
    method: string;
    path: string;
    headers: Record<string, string>;
    body: unknown;
  }[] = [];
  const impl = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname + new URL(url).search;
    const method = init?.method ?? 'GET';
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const body =
      typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, headers, body });
    const route = routes.find(
      (item) => item.method === method && path.startsWith(item.path),
    );
    if (!route) throw new Error(`Unexpected ${method} ${path}`);
    return {
      ok: (route.status ?? 200) < 400,
      status: route.status ?? 200,
      headers: new Headers({
        'x-request-id': 'req_01JABCDEFGHJKMNPQRSTVWXYZ9',
      }),
      json: async () => route.body,
    };
  });
  vi.stubGlobal('fetch', impl);
  return calls;
}

beforeEach(() => {
  sessionStorage.clear();
  window.location.hash = '';
});
afterEach(() => vi.unstubAllGlobals());

describe('student UI', () => {
  it('opens an enrollment and shows the accessible progress', async () => {
    mockFetch([
      {
        method: 'GET',
        path: `/v1/enrollments/${ENROLLMENT}/progress`,
        body: progress,
      },
    ]);
    render(<HomePage identity={student} />);
    await userEvent.type(screen.getByLabelText('Enrollment id'), ENROLLMENT);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    const meter = await screen.findByRole('progressbar', {
      name: /mandatory gates approved/i,
    });
    expect(meter).toHaveAttribute('aria-valuenow', '50');
    expect(
      screen.getByText('1 of 2 mandatory gates approved'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Problem, Pain & JTBD' }),
    ).toHaveAttribute('href', '#/missions/p01_1');
  });

  it('starts an enrollment and keeps it in the session', async () => {
    const calls = mockFetch([
      {
        method: 'POST',
        path: '/v1/enrollments',
        status: 201,
        body: {
          id: ENROLLMENT,
          studentId: STUDENT,
          cohortId: COHORT,
          contentVersionId: 'cv_01JABCDEFGHJKMNPQRSTVWXYZ3',
          state: 'Active',
          startedAt: '2026-12-10T17:35:00Z',
        },
      },
      {
        method: 'GET',
        path: `/v1/enrollments/${ENROLLMENT}/progress`,
        body: progress,
      },
    ]);
    render(<HomePage identity={student} />);
    await userEvent.type(screen.getByLabelText('Cohort id'), COHORT);
    await userEvent.click(screen.getByRole('button', { name: 'Enroll' }));
    expect(await screen.findByRole('progressbar')).toBeInTheDocument();
    expect(sessionStorage.getItem('core.enrollmentId')).toBe(ENROLLMENT);
    expect(
      calls.find((call) => call.method === 'POST')?.headers['idempotency-key'],
    ).toMatch(/^ui-/);
  });

  it('validates the evidence form and submits with an idempotency key', async () => {
    sessionStorage.setItem('core.enrollmentId', ENROLLMENT);
    const calls = mockFetch([
      {
        method: 'GET',
        path: `/v1/enrollments/${ENROLLMENT}/progress`,
        body: progress,
      },
      {
        method: 'POST',
        path: '/v1/evidence',
        status: 201,
        body: {
          id: 'evd_01JABCDEFGHJKMNPQRSTVWXYZ1',
          enrollmentId: ENROLLMENT,
          missionId: 'p01_1',
          version: 1,
          submittedAt: '2026-12-10T17:35:00Z',
        },
      },
    ]);
    render(<MissionPage identity={student} missionId="p01_1" />);
    expect(
      await screen.findByRole('heading', { name: 'Problem, Pain & JTBD' }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Submit evidence' }),
    );
    expect(screen.getByText(/at least 25 characters/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Commit'), 'abc1234');
    await userEvent.type(
      screen.getByLabelText('Summary'),
      'Implemented the endpoint and verified it with integration tests.',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Submit evidence' }),
    );
    expect(await screen.findByText(/Evidence submitted/)).toBeInTheDocument();
    expect(
      calls.find((call) => call.method === 'POST')?.headers['idempotency-key'],
    ).toMatch(/^ui-/);
  });
});

describe('staff UI', () => {
  it('loads a cohort roster for staff', async () => {
    mockFetch([
      {
        method: 'GET',
        path: `/v1/cohorts/${COHORT}/enrollments`,
        body: {
          items: [
            {
              ...progress,
              id: ENROLLMENT,
              studentId: STUDENT,
              cohortId: COHORT,
              startedAt: '2026-12-10T17:35:00Z',
            },
          ],
          hasMore: false,
        },
      },
    ]);
    render(<AdminPage identity={instructor} />);
    await userEvent.type(screen.getByLabelText('Cohort id'), COHORT);
    await userEvent.click(screen.getByRole('button', { name: 'Load roster' }));
    const table = await screen.findByRole('table');
    expect(within(table).getByText(STUDENT)).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      `#/admin/enrollments/${ENROLLMENT}`,
    );
  });

  it('hides the console from students', () => {
    render(<AdminPage identity={student} />);
    expect(
      screen.getByRole('heading', { name: 'Staff console' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Load roster' }),
    ).not.toBeInTheDocument();
  });

  it('rejects an invalid assessment id in the gate form', async () => {
    mockFetch([
      {
        method: 'GET',
        path: `/v1/enrollments/${ENROLLMENT}/progress`,
        body: progress,
      },
    ]);
    render(
      <AdminEnrollmentPage identity={instructor} enrollmentId={ENROLLMENT} />,
    );
    await screen.findByRole('heading', { name: 'Approve a gate' });
    await userEvent.selectOptions(screen.getByLabelText('Mission'), 'p01_1');
    await userEvent.type(screen.getByLabelText('Assessment id'), 'not-an-id');
    await userEvent.click(screen.getByRole('button', { name: 'Approve gate' }));
    expect(screen.getByText(/Use an assessment id/)).toBeInTheDocument();
  });
});

describe('app shell', () => {
  it('offers a skip link and hides the staff console from students', () => {
    render(<App />);
    expect(
      screen.getByRole('link', { name: 'Skip to content' }),
    ).toHaveAttribute('href', '#main');
    expect(
      screen.queryByRole('link', { name: 'Staff console' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Core AI-Native' }),
    ).toHaveAttribute('href', '#/');
  });
});

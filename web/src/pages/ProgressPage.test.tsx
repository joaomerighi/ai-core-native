import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProgressPage } from './ProgressPage';

const data = {
  enrollmentId: 'enr_00000000000000000000000001',
  state: 'Active',
  contentVersionId: 'cv_00000000000000000000000001',
  updatedAt: '2026-12-10T17:35:00Z',
  progress: {
    mandatoryGates: 45,
    approvedGates: 12,
    percent: 26,
    byTier: [
      { tier: 1, approved: 8, total: 15 },
      { tier: 2, approved: 4, total: 16 },
      { tier: 3, approved: 0, total: 14 },
    ],
    missions: [
      {
        missionId: 'p01_1',
        code: '01.1',
        title: 'Problem, Pain & JTBD',
        tier: 1,
        gateState: 'Approved',
      },
    ],
  },
};

const respond = (body: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );

afterEach(() => vi.unstubAllGlobals());

describe('ProgressPage', () => {
  it('renders the progress with an accessible meter', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => respond(data)),
    );
    render(<ProgressPage />);
    const meter = await screen.findByRole('progressbar', {
      name: /mandatory gates approved/i,
    });
    expect(meter).toHaveAttribute('aria-valuenow', '26');
    expect(
      screen.getByText('12 of 45 mandatory gates approved'),
    ).toBeInTheDocument();
    expect(screen.getByText('Approved')).toBeInTheDocument();
    expect(screen.getByText('Foundations')).toBeInTheDocument();
  });

  it('shows the empty state when there is no enrollment', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        respond(
          {
            error: {
              code: 'ENROLLMENT_NOT_FOUND',
              message: 'Enrollment not found.',
            },
          },
          404,
        ),
      ),
    );
    render(<ProgressPage />);
    expect(
      await screen.findByRole('heading', { name: /no active enrollment/i }),
    ).toBeInTheDocument();
  });

  it('includes the request reference in an error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ error: { message: 'Server broke' } }), {
            status: 500,
            headers: { 'x-request-id': 'req_01JABCDEFGHJKMNPQRSTVWXYZ9' },
          }),
        ),
      ),
    );
    render(<ProgressPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'req_01JABCDEFGHJKMNPQRSTVWXYZ9',
    );
  });

  it('shows the error and recovers on retry', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => Promise.reject(new Error('network down')))
      .mockImplementationOnce(() => respond(data));
    vi.stubGlobal('fetch', fetchMock);
    render(<ProgressPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('network down');
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('progressbar')).toBeInTheDocument();
  });
});

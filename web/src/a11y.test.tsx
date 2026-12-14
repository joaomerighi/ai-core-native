import { render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { AdminPage } from './pages/AdminPage';
import { HomePage } from './pages/HomePage';

const student = {
  userId: 'usr_01JABCDEFGHJKMNPQRSTVWXYZ1',
  role: 'student' as const,
};

async function expectNoViolations(container: HTMLElement) {
  const results = await axe.run(container, {
    // jsdom cannot compute rendered colors or layout.
    rules: {
      'color-contrast': { enabled: false },
      'landmark-one-main': { enabled: false },
      region: { enabled: false },
    },
  });
  const summary = results.violations.map((violation) => ({
    id: violation.id,
    nodes: violation.nodes.map((node) => node.target.join(' ')),
  }));
  expect(summary).toEqual([]);
}

describe('accessibility (axe)', () => {
  it('has no violations on the student home form', async () => {
    const { container } = render(<HomePage identity={student} />);
    expect(
      screen.getByRole('heading', { name: 'My learning' }),
    ).toBeInTheDocument();
    await expectNoViolations(container);
  });

  it('has no violations on the staff console restriction', async () => {
    const { container } = render(<AdminPage identity={student} />);
    await expectNoViolations(container);
  });
});

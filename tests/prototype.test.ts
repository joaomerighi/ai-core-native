import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getByRole, queryByRole, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

const html = readFileSync(
  fileURLToPath(
    new URL('../prototypes/enrollment/index.html', import.meta.url),
  ),
  'utf8',
);

function setup() {
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'http://localhost/',
    pretendToBeVisual: true,
  });
  const { document } = dom.window;

  for (const id of ['enroll-dialog', 'delete-dialog']) {
    const dialog = document.getElementById(id) as HTMLDialogElement;
    // jsdom does not implement the dialog modal API.
    dialog.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    dialog.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new dom.window.Event('close'));
    };
  }

  const user = userEvent.setup({ document });
  return { document, user };
}

describe('enrollment prototype', () => {
  it('has a skip link as the first focusable element and a main landmark', async () => {
    const { document, user } = setup();
    const skip = getByRole(document.body, 'link', {
      name: /skip to main content/i,
    });
    expect(skip.getAttribute('href')).toBe('#main');
    expect(getByRole(document.body, 'main')).toBeTruthy();

    await user.tab();
    expect(document.activeElement).toBe(skip);
  });

  it('opens a named modal dialog with Cancel focused, traps Tab and cancels with Esc', async () => {
    const { document, user } = setup();
    const trigger = getByRole(document.body, 'button', {
      name: /enroll in this cohort/i,
    });
    const dialog = document.getElementById(
      'enroll-dialog',
    ) as HTMLDialogElement;

    await user.click(trigger);
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
    const confirm = within(dialog).getByRole('button', { name: 'Enroll' });

    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-describedby')).toContain('enroll-impact');
    expect(document.activeElement).toBe(cancel);

    confirm.focus();
    await user.tab();
    expect(document.activeElement).toBe(cancel);

    await user.tab({ shift: true });
    expect(document.activeElement).toBe(confirm);

    await user.keyboard('{Escape}');
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(document.getElementById('toast')?.hidden).toBe(true);
  });

  it('confirms enrollment and offers the leave path', async () => {
    const { document, user } = setup();
    const trigger = getByRole(document.body, 'button', {
      name: /enroll in this cohort/i,
    });
    const dialog = document.getElementById(
      'enroll-dialog',
    ) as HTMLDialogElement;

    await user.click(trigger);
    await user.click(within(dialog).getByRole('button', { name: 'Enroll' }));

    expect(trigger.textContent).toMatch(/leave cohort/i);
    expect(document.activeElement?.id).toBe('toast-undo');
    expect(document.getElementById('toast')?.hidden).toBe(false);

    await user.click(trigger);
    expect(
      within(dialog).getByRole('heading', { name: /leave the cohort/i }),
    ).toBeTruthy();
    await user.click(
      within(dialog).getByRole('button', { name: 'Leave cohort' }),
    );
    expect(trigger.textContent).toMatch(/enroll in this cohort/i);
    expect(document.getElementById('toast')?.hidden).toBe(true);
  });

  it('rejects an expired confirmation and changes nothing', async () => {
    const { document, user } = setup();
    const trigger = getByRole(document.body, 'button', {
      name: /enroll in this cohort/i,
    });
    const dialog = document.getElementById(
      'enroll-dialog',
    ) as HTMLDialogElement;

    await user.click(trigger);
    dialog.dataset['expiresAt'] = '0';
    await user.click(within(dialog).getByRole('button', { name: 'Enroll' }));

    expect(document.getElementById('enroll-status')?.textContent).toMatch(
      /expired/i,
    );
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(document.getElementById('toast')?.hidden).toBe(true);
    expect(trigger.textContent).toMatch(/enroll in this cohort/i);
  });

  it('requires typed confirmation before a destructive action', async () => {
    const { document, user } = setup();
    const draft = document.getElementById('draft-panel') as HTMLElement;

    await user.click(
      within(draft).getByRole('button', { name: /delete draft/i }),
    );

    const dialog = document.getElementById(
      'delete-dialog',
    ) as HTMLDialogElement;
    const confirm = within(dialog).getByRole('button', {
      name: /^delete draft$/i,
    });
    const input = document.getElementById('delete-confirm') as HTMLInputElement;

    expect(confirm).toHaveProperty('disabled', true);

    const cancelDelete = within(dialog).getByRole('button', { name: 'Cancel' });
    cancelDelete.focus();
    await user.tab();
    expect(document.activeElement).toBe(input);

    await user.type(input, 'delete');
    expect(confirm).toHaveProperty('disabled', true);

    await user.type(input, ' draft');
    expect(confirm).toHaveProperty('disabled', false);

    await user.click(confirm);
    expect(document.getElementById('draft-panel')?.hidden).toBe(true);
    expect(document.getElementById('form-status')?.textContent).toMatch(
      /draft deleted/i,
    );
    expect(document.activeElement?.id).toBe('evidence-title');
  });

  it('validates the evidence form, clears errors and moves focus', async () => {
    const { document, user } = setup();
    const submit = getByRole(document.body, 'button', {
      name: /save evidence draft/i,
    });
    const commit = document.getElementById('commit') as HTMLInputElement;
    const summary = document.getElementById('summary') as HTMLTextAreaElement;

    await user.click(submit);
    expect(commit.getAttribute('aria-invalid')).toBe('true');
    expect(commit.getAttribute('aria-describedby')).toContain('commit-error');
    expect(document.getElementById('commit-error')?.hidden).toBe(false);
    expect(document.activeElement).toBe(commit);

    await user.type(commit, 'a1b2c3d');
    expect(commit.hasAttribute('aria-invalid')).toBe(false);
    expect(document.getElementById('commit-error')?.hidden).toBe(true);

    await user.click(submit);
    expect(document.activeElement).toBe(summary);
    expect(summary.getAttribute('aria-invalid')).toBe('true');

    await user.type(
      summary,
      'This summary is definitely longer than twenty five characters.',
    );
    await user.click(submit);

    expect(document.getElementById('form-status')?.textContent).toMatch(
      /draft saved/i,
    );
    expect(commit.hasAttribute('aria-invalid')).toBe(false);
    expect(summary.hasAttribute('aria-invalid')).toBe(false);
    expect(document.getElementById('summary-count')?.textContent).toBe('0');
  });

  it('moves through tabs with arrow keys, wrapping, Home and End', async () => {
    const { document, user } = setup();
    const missions = getByRole(document.body, 'tab', { name: 'Missions' });
    const notes = getByRole(document.body, 'tab', { name: 'Notes' });
    missions.focus();

    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(notes);
    expect(notes.getAttribute('aria-selected')).toBe('true');

    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(missions);

    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(notes);

    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(missions);

    await user.keyboard('{End}');
    expect(document.activeElement).toBe(notes);
  });

  it('derives the progress visuals and text from the ARIA values', () => {
    const { document } = setup();
    const bar = getByRole(document.body, 'progressbar');
    const fill = document.getElementById('cohort-progress-fill') as HTMLElement;

    expect(bar.getAttribute('aria-valuenow')).toBe('12');
    expect(bar.getAttribute('aria-valuemax')).toBe('45');
    expect(bar.getAttribute('aria-valuetext')).toBe(
      '12 of 45 gates approved, 26 percent',
    );
    expect(fill.style.width).toBe('26%');
    expect(document.getElementById('cohort-progress-text')?.textContent).toBe(
      '12 of 45 gates approved (26%)',
    );
  });

  it('gives calibrated advisory mentor feedback without any approval control', async () => {
    const { document, user } = setup();
    await user.click(
      getByRole(document.body, 'button', { name: /ask for a hint/i }),
    );

    expect(document.getElementById('mentor-text')?.textContent).toMatch(
      /hint/i,
    );
    expect(document.getElementById('mentor-meta')?.textContent).toMatch(
      /confidence/i,
    );
    expect(document.getElementById('mentor-meta')?.textContent).toMatch(
      /source/i,
    );
    expect(
      queryByRole(document.body, 'button', { name: /approve/i }),
    ).toBeNull();
  });

  it('keeps the theme toggle name stable and flips pressed state', async () => {
    const { document, user } = setup();
    const toggle = getByRole(document.body, 'button', { name: /dark theme/i });

    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    await user.click(toggle);

    expect(document.documentElement.dataset['theme']).toBe('light');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(toggle.textContent).toMatch(/dark theme/i);
  });

  it('leaves enrollment unchanged when the dialog is cancelled', async () => {
    const { document, user } = setup();
    const trigger = getByRole(document.body, 'button', {
      name: /enroll in this cohort/i,
    });
    const dialog = document.getElementById(
      'enroll-dialog',
    ) as HTMLDialogElement;

    await user.click(trigger);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(trigger.textContent).toMatch(/enroll in this cohort/i);
    expect(document.getElementById('toast')?.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it('undoes enrollment from the toast', async () => {
    const { document, user } = setup();
    const trigger = getByRole(document.body, 'button', {
      name: /enroll in this cohort/i,
    });
    const dialog = document.getElementById(
      'enroll-dialog',
    ) as HTMLDialogElement;

    await user.click(trigger);
    await user.click(within(dialog).getByRole('button', { name: 'Enroll' }));
    expect(trigger.textContent).toMatch(/leave cohort/i);

    await user.click(getByRole(document.body, 'button', { name: 'Undo' }));
    expect(trigger.textContent).toMatch(/enroll in this cohort/i);
    expect(document.getElementById('toast')?.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it('fails closed when the enrollment expiry is missing', async () => {
    const { document, user } = setup();
    const trigger = getByRole(document.body, 'button', {
      name: /enroll in this cohort/i,
    });
    const dialog = document.getElementById(
      'enroll-dialog',
    ) as HTMLDialogElement;

    await user.click(trigger);
    delete dialog.dataset['expiresAt'];
    await user.click(within(dialog).getByRole('button', { name: 'Enroll' }));

    expect(document.getElementById('enroll-status')?.textContent).toMatch(
      /expired/i,
    );
    expect(trigger.textContent).toMatch(/enroll in this cohort/i);
  });

  it('rejects an expired destructive confirmation', async () => {
    const { document, user } = setup();
    const draft = document.getElementById('draft-panel') as HTMLElement;
    await user.click(
      within(draft).getByRole('button', { name: /delete draft/i }),
    );

    const dialog = document.getElementById(
      'delete-dialog',
    ) as HTMLDialogElement;
    const input = document.getElementById('delete-confirm') as HTMLInputElement;
    await user.type(input, 'delete draft');
    dialog.dataset['expiresAt'] = '0';
    await user.click(
      within(dialog).getByRole('button', { name: /^delete draft$/i }),
    );

    expect(document.getElementById('delete-status')?.textContent).toMatch(
      /expired/i,
    );
    expect(document.getElementById('draft-panel')?.hidden).toBe(false);
  });
});

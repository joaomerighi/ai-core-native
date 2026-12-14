import { type FormEvent, useCallback, useState } from 'react';
import {
  ApiError,
  api,
  type Enrollment,
  newIdempotencyKey,
  type ProgressResponse,
} from '../api';
import type { Identity } from '../auth';
import { CertificateAction } from '../components/CertificateAction';
import { EmptyCard, ErrorCard, Loading, Notice } from '../components/Feedback';
import { Field } from '../components/Field';
import { ProgressSummary } from '../components/ProgressSummary';
import { useAsync } from '../hooks';

const ENROLLMENT_KEY = 'core.enrollmentId';
const ID_PATTERN = /^(enr|coh)_[0-9A-HJKMNP-TV-Z]{26}$/;

export function HomePage({ identity }: { identity: Identity }) {
  const [enrollmentId, setEnrollmentId] = useState<string | null>(() =>
    sessionStorage.getItem(ENROLLMENT_KEY),
  );
  const [cohortId, setCohortId] = useState('');
  const [openId, setOpenId] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [startKey, setStartKey] = useState(newIdempotencyKey);
  const [starting, setStarting] = useState(false);

  const connect = (event: FormEvent, id: string) => {
    event.preventDefault();
    if (!ID_PATTERN.test(id)) {
      setFormError('Use an id like enr_01JABCDEFGHJKMNPQRSTVWXYZ4.');
      return;
    }
    setFormError(null);
    sessionStorage.setItem(ENROLLMENT_KEY, id);
    setEnrollmentId(id);
  };

  const start = async (event: FormEvent) => {
    event.preventDefault();
    if (!/^coh_[0-9A-HJKMNP-TV-Z]{26}$/.test(cohortId)) {
      setFormError('Use a cohort id like coh_01JABCDEFGHJKMNPQRSTVWXYZ0.');
      return;
    }
    setStarting(true);
    setFormError(null);
    try {
      const enrollment: Enrollment = await api.createEnrollment(
        identity,
        cohortId,
        startKey,
      );
      sessionStorage.setItem(ENROLLMENT_KEY, enrollment.id);
      setEnrollmentId(enrollment.id);
      setStartKey(newIdempotencyKey());
    } catch (cause) {
      // Keep the key so a retry replays the same intent.
      setFormError(
        cause instanceof Error ? cause.message : 'Unexpected error.',
      );
    } finally {
      setStarting(false);
    }
  };

  const disconnect = () => {
    sessionStorage.removeItem(ENROLLMENT_KEY);
    setEnrollmentId(null);
  };

  if (!enrollmentId) {
    return (
      <div className="stack">
        <h1>My learning</h1>
        <p className="muted">
          Connect an enrollment to see your missions and progress.
        </p>
        {formError ? <Notice tone="error">{formError}</Notice> : null}
        <div className="grid">
          <section className="card" aria-labelledby="open-heading">
            <h2 id="open-heading">Open an enrollment</h2>
            <form className="form" onSubmit={(event) => connect(event, openId)}>
              <Field
                label="Enrollment id"
                hint="Provided in your welcome email."
              >
                {(props) => (
                  <input
                    {...props}
                    value={openId}
                    onChange={(event) => setOpenId(event.target.value)}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="enr_…"
                  />
                )}
              </Field>
              <button type="submit" className="button">
                Open
              </button>
            </form>
          </section>
          <section className="card" aria-labelledby="start-heading">
            <h2 id="start-heading">Start an enrollment</h2>
            <form className="form" onSubmit={start}>
              <Field label="Cohort id" hint="The cohort you were invited to.">
                {(props) => (
                  <input
                    {...props}
                    value={cohortId}
                    onChange={(event) => setCohortId(event.target.value)}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="coh_…"
                  />
                )}
              </Field>
              <button
                type="submit"
                className="button"
                disabled={starting}
                aria-busy={starting}
              >
                {starting ? 'Starting…' : 'Enroll'}
              </button>
            </form>
          </section>
        </div>
      </div>
    );
  }
  return (
    <EnrollmentView
      identity={identity}
      enrollmentId={enrollmentId}
      onChange={disconnect}
    />
  );
}

function EnrollmentView({
  identity,
  enrollmentId,
  onChange,
}: {
  identity: Identity;
  enrollmentId: string;
  onChange: () => void;
}) {
  const key = `${identity.userId}:${identity.role}:${enrollmentId}`;
  const load = useCallback(
    (signal: AbortSignal) => api.getProgress(identity, enrollmentId, signal),
    [identity, enrollmentId],
  );
  const { state, reload } = useAsync(key, load);

  if (state.status === 'loading')
    return <Loading label="Loading your progress" />;
  if (state.status === 'error') {
    const notFound =
      state.error instanceof ApiError && state.error.status === 404;
    if (notFound) {
      return (
        <EmptyCard title="Enrollment not found">
          Check the id, or open another enrollment.
          <button type="button" className="button" onClick={onChange}>
            Change enrollment
          </button>
        </EmptyCard>
      );
    }
    return (
      <ErrorCard
        title="We could not load your progress"
        error={state.error}
        onRetry={reload}
      />
    );
  }
  const data: ProgressResponse = state.data;
  return (
    <div className="stack">
      <ProgressSummary
        data={data}
        missionHref={(missionId) => `#/missions/${missionId}`}
      />
      <CertificateAction identity={identity} data={data} onIssued={reload} />
      <p>
        <button
          type="button"
          className="button button--ghost"
          onClick={onChange}
        >
          Change enrollment
        </button>
      </p>
    </div>
  );
}

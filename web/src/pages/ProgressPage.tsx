import { useCallback, useEffect, useState } from 'react';
import { ApiError, fetchProgress, type ProgressResponse } from '../api';
import { MissionList } from '../components/MissionList';
import { ProgressMeter } from '../components/ProgressMeter';
import { TierBreakdown } from '../components/TierBreakdown';

type View =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: ProgressResponse };

export function ProgressPage() {
  const [view, setView] = useState<View>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: retry re-runs the fetch
  useEffect(() => {
    const controller = new AbortController();
    setView({ status: 'loading' });
    fetchProgress(controller.signal).then(
      (data) => setView({ status: 'ready', data }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 404) {
          setView({ status: 'empty' });
          return;
        }
        const message =
          error instanceof Error ? error.message : 'Unexpected error.';
        const reference =
          error instanceof ApiError ? error.requestId : undefined;
        setView({
          status: 'error',
          message: reference ? `${message} (reference: ${reference})` : message,
        });
      },
    );
    return () => controller.abort();
  }, [attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  if (view.status === 'loading') {
    return (
      <div className="card" role="status" aria-busy="true" aria-live="polite">
        <span className="sr-only">Loading your progress</span>
        <div className="skeleton skeleton--title" />
        <div className="skeleton skeleton--bar" />
        <div className="skeleton skeleton--row" />
        <div className="skeleton skeleton--row" />
      </div>
    );
  }

  if (view.status === 'empty') {
    return (
      <div className="card card--message">
        <h1>No active enrollment yet</h1>
        <p className="muted">
          Enroll from the course page to see your missions and progress here.
        </p>
      </div>
    );
  }

  if (view.status === 'error') {
    return (
      <div className="card card--message">
        <h1>We could not load your progress</h1>
        <p className="alert" role="alert">
          {view.message}
        </p>
        <button type="button" className="button" onClick={retry}>
          Try again
        </button>
      </div>
    );
  }

  const { progress, updatedAt, state } = view.data;
  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>My progress</h1>
          <p className="muted">
            Enrollment state: <strong>{state}</strong>
          </p>
        </div>
        <p className="muted small">
          Updated{' '}
          <time dateTime={updatedAt}>
            {new Date(updatedAt).toLocaleString('en-US')}
          </time>
        </p>
      </header>

      <section className="card" aria-labelledby="summary-heading">
        <h2 id="summary-heading">Summary</h2>
        <ProgressMeter
          percent={progress.percent}
          approved={progress.approvedGates}
          mandatory={progress.mandatoryGates}
        />
        <TierBreakdown tiers={progress.byTier} />
      </section>

      <section className="card">
        <MissionList missions={progress.missions} />
      </section>
    </div>
  );
}

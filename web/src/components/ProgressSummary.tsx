import type { ProgressResponse } from '../api';
import { MissionList } from './MissionList';
import { ProgressMeter } from './ProgressMeter';
import { TierBreakdown } from './TierBreakdown';

/** Pure summary shared by the student and staff views. */
export function ProgressSummary({
  data,
  missionHref,
}: {
  data: ProgressResponse;
  missionHref?: (missionId: string) => string;
}) {
  const { progress, updatedAt, state } = data;
  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Progress</h1>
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
        <MissionList missions={progress.missions} hrefFor={missionHref} />
      </section>
    </div>
  );
}

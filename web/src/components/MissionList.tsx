import type { GateState, MissionProgress } from '../api';

const GATE_LABEL: Record<GateState, string> = {
  Locked: 'Locked',
  Available: 'Available',
  UnderVerification: 'Under review',
  Approved: 'Approved',
  Failed: 'Needs revision',
};

export function MissionList({ missions }: { missions: MissionProgress[] }) {
  if (missions.length === 0) {
    return (
      <section aria-labelledby="missions-heading">
        <h2 id="missions-heading">Missions</h2>
        <p className="muted">No missions are published for this version yet.</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="missions-heading">
      <h2 id="missions-heading">Missions</h2>
      <ol className="missions">
        {missions.map((mission) => (
          <li key={mission.missionId} className="mission">
            <span className="mission__code">
              T{mission.tier} · {mission.code}
            </span>
            <span className="mission__title">{mission.title}</span>
            <span className="badge" data-state={mission.gateState}>
              <span className="badge__dot" aria-hidden="true" />
              {GATE_LABEL[mission.gateState]}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

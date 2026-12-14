import type { GateState, MissionProgress } from '../api';
import { GateBadge } from './Feedback';

export function MissionList({
  missions,
  hrefFor,
}: {
  missions: MissionProgress[];
  hrefFor?: ((missionId: string) => string) | undefined;
}) {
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
            <span className="mission__title">
              {hrefFor ? (
                <a href={hrefFor(mission.missionId)}>{mission.title}</a>
              ) : (
                mission.title
              )}
            </span>
            <GateBadge state={mission.gateState as GateState} />
          </li>
        ))}
      </ol>
    </section>
  );
}

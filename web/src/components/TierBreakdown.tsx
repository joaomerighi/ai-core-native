import type { TierProgress } from '../api';

const TIER_LABEL: Record<number, string> = {
  1: 'Foundations',
  2: 'Practice',
  3: 'Mastery',
};

export function TierBreakdown({ tiers }: { tiers: TierProgress[] }) {
  return (
    <ul className="tiers" aria-label="Progress by tier">
      {tiers.map((tier) => {
        const percent = tier.total
          ? Math.floor((tier.approved * 100) / tier.total)
          : 0;
        return (
          <li key={tier.tier} className="tier">
            <span className="tier__name">
              {TIER_LABEL[tier.tier] ?? `Tier ${tier.tier}`}
            </span>
            <span className="tier__count">
              {tier.approved}/{tier.total}
            </span>
            <span className="tier__bar" aria-hidden="true">
              <span className="tier__fill" style={{ width: `${percent}%` }} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

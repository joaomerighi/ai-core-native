# ADR-0009: Derived Values Are Never Stored

- **Status:** Accepted
- **Date:** 2026-12-10
- **Deciders:** João
- **Related:** `01.4-domain-model.md` (I-2), `03.2-data-model-and-state.md`, audit 2026-12-10

## Context

During the audit, `cohorts.enrolled_count` was a stored counter bounded by a CHECK but not
derived from enrollments. It could be overbooked by a direct insert, it did not decrease on
cancellation, and the seed had to recompute it by hand. The same risk applies to progress
percentages and any status that can be computed.

## Decision

- Derived values (progress, totals, counts used for invariants) are computed from the
  source of truth at read time or enforced by a trigger over the source rows.
- They are never stored as editable columns.
- A cache or projection is allowed only if it is clearly labeled, rebuildable, and never
  the authority for an invariant.

## Consequences

**Positive**
- No drift between the derived value and the facts.
- One source of truth, fewer inconsistencies to debug.

**Negative**
- Some reads are more expensive; they must be indexed.
- More work in the database (triggers) or in the query layer.

**Neutral**
- Materialized views remain available for analytics, outside the transactional path.

## Alternatives Considered

- **Maintain counters with triggers:** keeps reads cheap but adds a second source of truth
  that can still drift on bulk operations. Rejected for capacity; capacity is now counted
  under a cohort row lock.
- **Materialized views:** good for dashboards, not for enforcing invariants in the write path.

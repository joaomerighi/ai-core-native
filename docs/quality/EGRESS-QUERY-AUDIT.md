# Egress & Query Audit

- **Date:** 2026-12-12
- **Scope:** SQL issued by `src/api/postgres-store.ts` and `db/queries/critical.sql`.
- **Method:** the five overfetching patterns (unused columns, missing
  pagination, repeated static reads, app-side aggregation, join duplication),
  then a database-backed load test before and after the change.

## Findings

| # | Finding | Severity | Action |
|---|---|---|---|
| 1 | The progress path scanned `missions_projection` joined to `gate_results` twice per request (tier totals and mission list) | Medium | Fixed: one query now returns `mandatory` and the tier snapshot is derived in code |
| 2 | No `SELECT *` on business tables; projections list columns (the only `SELECT *` is the two-column JIT function) | OK | None |
| 3 | No unbounded list endpoint; roles and missions are bounded by user and content version | OK | None |
| 4 | Static content (`missions_projection`) is still read once per request; a cache is possible but needs a TTL and invalidation | Low | Measure again with production traffic before adding a cache |
| 5 | Response payloads carry only the fields the client uses | OK | None |

## Measurement (`db/perf-pg.sh`, same machine, one run each)

| Phase | Before p50/p95/p99 (ms) | After p50/p95/p99 (ms) | p95 change |
|---|---|---|---|
| baseline | 24.62 / 39.43 / 48.98 | 21.05 / 32.43 / 38.19 | -18% |
| soak-short | 12.12 / 20.28 / 26.05 | 10.40 / 17.57 / 21.01 | -13% |

Requests: 7608 baseline before; failures 0 in both runs. Recovery p99 moved
within noise (31.7 vs 27.9 ms). These are single-run fixture measurements, not
production numbers; the in-memory harness is tracked separately in
`docs/quality/PERFORMANCE.md`.

## Rules

- Re-measure with real production workloads and data volume before optimizing
  further.
- No cache without a bounded TTL and a documented invalidation.
- Every optimization keeps behavior tests green and records before/after numbers.

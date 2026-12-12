# Performance Program

- **Status:** Active (2026-12-12)
- **Harness:** `perf/load.ts` (`npm run perf`), in-memory API on a local port.

## Method

1. 100 warm-up requests, then 1000 measured requests at concurrency 20.
2. Nearest-rank percentiles; every response must be 200 with a valid body.
3. A chaos phase (failing store) checks structured 500s, a live health probe
   and recovery afterwards.
4. Absolute limits: p95 < 200 ms, p99 < 400 ms.
5. Regression gate: the committed `perf/baseline.json` (p50 8, p95 12, p99 25 ms,
   tolerance x3). Exceeding any ceiling fails CI.

The baseline values come from three runs on 2026-12-12 (p50 7.6-7.8, p95
11.7-11.9, p99 23-25 ms). A hosted GitHub runner measured p95 41 ms for the same
commit (about 3.5x this machine), so the tolerance is 5x: it catches
order-of-magnitude regressions while shared runners stay green. The absolute
200/400 ms caps still apply. Tighten it only with runner evidence.

## Rules

- Update the baseline only in a deliberate PR with before/after evidence.
- A regression is fixed or justified in writing, never silenced.
- The in-memory harness does not represent database latency. Database
  performance uses `db/perf-pg.sh`; revisit both with real production workloads.
- New hot paths need a measurement before optimization. No claim without a run.

## Concurrency run (2026-12-12)

`PERF_CONCURRENCY=200 npm run perf`: all 1000 responses were 200, but p95 was
504 ms and the 200 ms absolute gate failed. The in-memory double clones the whole
store for every transaction, so this number measures the double under
contention, not the API. The Postgres-backed harness is the load reference
(baseline p95 39 ms before the progress query merge, 32 ms after). Do not read
the 200-concurrency result as production capacity.

## Query plans (2026-12-12)

`db/queries/critical.sql` on the seeded database: progress joins use the
`gate_results` enrollment/mission index, the active-enrollment guard uses
`ux_enrollments_active`, capacity uses the cohort lock, the outbox relay uses
`ix_outbox_pending`, and idempotency/access use their primary keys. Every plan
executed in under 0.2 ms on the seed, with no sequential scan on a growing table
except the 45-row `missions_projection`.

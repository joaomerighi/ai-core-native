# Migrations

## Conventions

- File name: `NNNN_snake_case.sql`.
- Every migration starts with a header: purpose, process code, lock risk, rollback plan and
  Expand/Contract label.
- Every migration sets `lock_timeout = '3s'` and `statement_timeout = '60s'`.
- One concern per migration.
- Migrations are immutable once merged: fixes are new migrations.
- Forward-only in production; a `down` path is written only when it is data-safe.
- `CREATE INDEX CONCURRENTLY` runs outside a transaction.

## Baseline Exception

`0001_init.sql` is the initial baseline. It was written before this convention existed and
there was no previous application version to remain compatible with, so it has no `down`
path and no lock-timeout header. This is an explicit, reviewed exception. Every migration
from `0002` onward follows the convention above.

## Applied Migrations

| Migration | Process     | Concern                                                    | Lock risk                               | Rollback       |
| --------- | ----------- | ---------------------------------------------------------- | --------------------------------------- | -------------- |
| 0001      | 03.2        | Baseline schema                                            | none (empty DB)                         | N/A (baseline) |
| 0002      | 03.2 / 01.4 | Remove `PendingPayment` from v1                            | ACCESS EXCLUSIVE on enrollments (small) | Forward fix    |
| 0003      | 03.2 / 03.1 | Evidence↔gate scope, verifiers, approved-gate immutability | SHARE ROW EXCLUSIVE                     | Forward fix    |
| 0004      | 03.2        | Capacity derived from active enrollments                   | ACCESS EXCLUSIVE on cohorts (small)     | Forward fix    |
| 0005      | 03.2 / 03.4 | Outbox `event_id` + `event_version`                        | ACCESS EXCLUSIVE on outbox (small)      | Forward fix    |
| 0006      | 03.2        | Block `TRUNCATE` on append-only tables                     | SHARE ROW EXCLUSIVE                     | Forward fix    |
| 0007      | 04.5 / 07.4 | Agent audit entries always name the agent                  | SHARE ROW EXCLUSIVE (validated)         | Forward fix    |
| 0008      | 07.3 / 04.5 | User identities + migration backfill                       | SHARE ROW EXCLUSIVE                     | Forward fix    |
| 0009      | 07.3 / 04.5 | Domain-owned user roles with history                       | SHARE ROW EXCLUSIVE                     | Forward fix    |
| 0010      | 03.2        | Capacity guard on cohort updates                           | SHARE ROW EXCLUSIVE                     | Forward fix    |
| 0011      | 03.2        | Gate results cannot be truncated                           | SHARE ROW EXCLUSIVE                     | Forward fix    |
| 0012      | 03.2 / 03.4 | Outbox envelope (version, trace)                           | ACCESS EXCLUSIVE (short)                | Forward fix    |
| 0013      | 01.4 / 04.5 | Access origin (payment or grant)                           | ACCESS EXCLUSIVE (short)                | Forward fix    |
| 0014      | 03.2 / 03.4 | Assessments as verdict authority                           | ACCESS EXCLUSIVE on gate_results        | Forward fix    |
| 0015      | 03.2 / 03.4 | Certificates                                               | SHARE ROW EXCLUSIVE                     | Forward fix    |
| 0016      | 07.3        | Cohort instructors                                         | SHARE ROW EXCLUSIVE                     | Forward fix    |
| 0017      | 07.3        | RLS foundation (role, helpers, policies)                   | ACCESS EXCLUSIVE                        | Forward fix    |
| 0018      | 07.3        | Capacity count under RLS                                   | Minimal                                 | Forward fix    |
| 0019      | 07.3        | Lock privilege for cohorts                                 | Minimal                                 | Forward fix    |
| 0020      | 07.3        | RLS hardening (grant, policies, freeze)                    | ACCESS EXCLUSIVE                        | Forward fix    |
| 0021      | 07.3        | Definer search_path, self-approval, state machine          | ACCESS EXCLUSIVE                        | Forward fix    |
| 0022      | 07.3        | Audit/outbox visibility and enrollment constraints         | Policy updates                          | Forward fix    |
| 0023      | 08.3        | API role, JIT function, shared quotas, active assignments  | Policy and grant updates; 3s lock limit | Forward fix    |
| 0024      | 07.3        | Enrollment lifecycle matrix and relay retry grants         | Trigger replacement; short              | Forward fix    |

0023 requires PostgreSQL 16+ and role creation rights. Check for a preexisting
cluster-wide `core_api` or `core_relay` role first. The migration intentionally stops on a collision.
It creates NOLOGIN principals; activate LOGIN and credentials separately via an
approved secret workflow. Never put a password in a migration. Provision the same
roles and membership before restoring database-only archives.

## Applying

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0001_init.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0002_align_enrollment_state.sql
# ... in order
```

## Verifying

A full local verification (Docker + migration + seed + invariants + demos) is scripted in
`db/verify.sh`.

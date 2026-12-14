# Full-project doublecheck - Wave 1 (2026-12-12)

- **Controller:** the main agent (consolidation and adjudication).
- **Snapshot:** `853bf4c` plus a moving working tree; findings are anchored to
  the content each inspector cited. Re-audit follows on the final commit.
- **Roster (8 independent, read-only inspectors):** Verifier, API code, contracts
  and domain, database, infrastructure and CI, security, consistency, Red Team.
- **Rule:** a phase is not "100%" until there is no open BLOCKER or MAJOR and
  every MINOR is fixed or explicitly deferred with an owner, target and
  re-entry condition. "100%" means that state with evidence, not literal
  perfection.

## Inspector verdicts

| Inspector | Verdict |
|---|---|
| Verifier | 18/18 checks passed (159 unit tests, integration, RLS, DB invariants, E2E, perf, mutation, Terraform, Trivy) |
| API code | No BLOCKER; 1 MAJOR (global admission buckets), 11 MINOR |
| Contracts/domain | No BLOCKER; 4 MAJOR (progress formula, assessorType drift, replay bodies, A2A schemes), 7 MINOR |
| Database | No BLOCKER; 2 MAJOR (state machine, unconstrained outbox), 8 MINOR |
| Infrastructure/CI | No BLOCKER; 2 MAJOR (edge invocation IAM, API enablement order), 12 MINOR |
| Security | No BLOCKER, no committed secret in 95 commits; 1 MAJOR (signing key reachability), 10 MINOR |
| Consistency | No BLOCKER; 2 MAJOR (telemetry order, reviewers claim), 11 MINOR |
| Red Team | No BLOCKER; 4 MAJOR, 8 MINOR |

## MAJOR adjudication

| # | Finding (source) | Disposition |
|---|---|---|
| 1 | Global pre-auth bucket allows a whole-service lockout (API 1, Red Team 2) | **REVERTED in Wave 2**: X-Forwarded-For cannot be attributed behind the ALB (two inspectors proved the rightmost entry is the LB). The global budget remains, `/healthz` is exempt, and per-client pre-auth limiting is deferred to Cloud Armor at the edge (authored, not deployed). |
| 2 | Release can sign unreviewed code (Red Team 1) | **FIXED**: commit must be an ancestor of `main`, CI must be green for the latest run, signing is a separate job under the `release` environment. Hosted release test deferred until merged. |
| 3 | Telemetry loaded after the instrumented libraries (Consistency 1) | **FIXED**: Node preload (`--import`), proven by a span-export smoke test. |
| 4 | Docs claimed environment reviewers configured (Consistency 2, Security 1) | **CORRECTED**: docs now say the owner must configure them. Key exposure remains OPEN until then. |
| 5 | Edge cannot invoke Cloud Run (Infra 1) | **FIXED**: `run.invoker` for `allUsers` only with LB-restricted ingress, application auth retained. |
| 6 | API enablement not a dependency of edge/monitoring (Infra 2) | **FIXED**: explicit `depends_on` on the affected resources. |
| 7 | Enrollment lifecycle advisory; cancelled enrollment resurrects (DB 1, Red Team 5) | **FIXED locally** in `0024` with RLS lifecycle tests. **Applied to the production Neon branch on 2026-12-12** after the owner's authorization (verified at version 0024). |
| 8 | Outbox events unconstrained; forged events are relayed (DB 2, Red Team 3) | **DEFERRED** (owner: maintainer; target: 08.5 / before any downstream consumer). Consumers must validate the event contract and aggregate ids; residual documented. |
| 9 | RLS does not bound a compromised runtime (audit/idempotency forging) (Red Team 3) | **DEFERRED** with the same owner and target; RLS is a mistake boundary, not an RCE boundary. |
| 10 | Progress percent under-reports by one (Contracts 1) | **FIXED**: integer math, property test, prototype updated. |
| 11 | `assessorType` OpenAPI/Zod drift (Contracts 2) | **FIXED**: the public contract accepts `human` only; types regenerated. |
| 12 | Idempotent replay `200` typed bodyless (Contracts 3) | **FIXED**: component schemas referenced by both 201 and 200. |
| 13 | A2A card uses the pre-1.0 `securitySchemes` shape (Contracts 4) | **FIXED**: v1.0 oneof (`oauth2SecurityScheme.flows`), card regenerated. |
| 14 | DB URL visible in process argv (Security 5, Red Team 4) | **DEFERRED** (owner: maintainer; target: credential broker). `migrate-remote.sh` already uses a private file. |

## MINOR dispositions

- **Fixed:** MCP input schema (`io: input`), eval dataset version derived from
  the dataset hash, skipped evals exit non-zero, perf baseline fails closed,
  test database ports bound to loopback, `assign-instructor` refuses without an
  active role, relay retry grants, `grantRole` connection handling, bounded
  shutdown, stale suppression removed, repo map/security status tables, CI job
  list, malformed checklist row, A2A test, prototype percent formula.
- **Tracked:** dev-only advisories (Dependabot on), CI tool version pins
  (integrity comes from npm/PyPI), mutation score of auth (50 no-coverage
  mutants need a Clerk/JWKS harness).
- **Accepted with a reason:** JWKS treats the issuer's `sub` as the internal id
  (the issuer is the trust anchor; `dev` is rejected in production), cohort
  census is intentionally visible for enrollment, capacity trigger relies on the
  API pre-locking the cohort, the 504-after-COMMIT window is documented as an
  unknown outcome with idempotent retry, historical audit header dates.
- **Owner actions:** GitHub Pro for branch protection, required reviewers on the
  `release`/`preview` environments, Clerk dashboard verification, and the
  (resolved: `0024` was applied to Neon on 2026-12-12).

## Verification after Wave 1 fixes

All rerun locally: typecheck, lint (97 files), unit suite, integration, RLS
(17 checks), DB invariants (24 migrations), DR rehearsal, telemetry smoke,
container smoke, perf baseline, mutation, Terraform (14 mock plans), Trivy.
Hosted CI: see the final run on the branch head.

## Wave 2 (fresh re-auditors)

Three new inspectors (code/contracts, data/infra, Red Team) re-checked the Wave 1
fixes. Verdicts: no BLOCKER; the contract, A2A, progress, RLS-depth, telemetry
preload and MCP fixes were proven; several fixes needed correction.

| Wave 2 finding | Disposition |
|---|---|
| Per-IP admission keyed on the load balancer address (MAJOR x2) | **REVERTED** as above; docs corrected; the global budget is the only in-app pre-auth control |
| An instructor-role user got 404 on their own enrollment (MAJOR) | **FIXED**: owner check before the staff scoping check, with tests |
| `0024` rejected `Active -> Expired` and treated `Expired` as mutable (MAJOR/MINOR) | **FIXED**: `Expired` is reachable and terminal; RLS test added; domain model updated |
| Release mainline gate failed on a private repo (MAJOR) | **FIXED**: GitHub compare API (`ahead`/`identical`) instead of an unauthenticated `git fetch` |
| Release gate trusted only the latest run | **FIXED**: requires the successful `push` run on `main` |
| Shutdown not idempotent, bound exceeded the grace period | **FIXED**: single guard, 8 s bound, half-open connection cut |
| Sibling admin scripts kept the unsafe client pattern | **FIXED**: `grant-access` and `assign-instructor` now handle client errors |
| Docs drift after Wave 1 (formula, assessorType, owner-only, invoker) | **FIXED** |
| Eval dataset version still defaulted to `v1` | **FIXED**: the parameter is required |
| API listeners bound all interfaces during tests | **FIXED**: `HOST` config, loopback in the harnesses |
| `allUsers` invoker docs contradicted the code | **FIXED**: docs state the ingress constraint and the VPC-internal residual |

Still open with owners: signing-key reachability and branch protection (owner,
GitHub plan), RLS as a compromised-runtime boundary and outbox event forgery
(deferred to 08.5), DB URL in argv (credential broker), mutation coverage of the
Clerk/JWKS paths, JWKS `sub` trust, the global pre-auth budget as a DoS budget,
the uptime alert window, and the VPC-internal path around the edge.

Final verification (local, on the final tree): typecheck, lint, unit suite,
integration, RLS (18 checks), DB invariants (24 migrations), DR rehearsal,
telemetry smoke, container smoke, perf baseline, mutation, Terraform (14 mock
plans) and Trivy. Hosted CI: the final run on the branch head.

# Quality System

- **Status:** Active (2026-12-10)
- **Applies to:** every phase of the AI-Native SDLC, every artifact (course, system, app)
- **Reference:** the private CORE playbook (the interactive SDLC map) is the source of the phase gates
- **Rule:** a process is done only when its gate is demonstrated by committed, reproducible evidence

---

## 1. Why

AI makes producing artifacts cheap. The bottleneck is no longer writing; it is **trusting**.
A "vibe-coded" system fails not because AI wrote it, but because nobody verified it with the
same rigor used to build it. This system exists to prove that AI-first development can be
responsible, secure, structured and auditable.

The 2026-12-10 audit of phases 01–03 found 2 blockers and ~12 majors in material that looked
complete. That is the baseline this system is designed to prevent.

## 2. Principles

1. **Gate = evidence, not opinion.** No PASS without a committed test, plan, URL or command output.
2. **Two-pass rule.** Every artifact is inspected by an agent that did not write it, with fresh context.
3. **Stop the line.** A BLOCKER or unmitigated MAJOR halts the next phase.
4. **No hidden deferrals.** Deferred work is named, owned and scheduled; the artifact says "Draft", never "Verified".
5. **Executable truth beats prose.** If it cannot be reproduced from the repository, it is not evidence.
6. **Risk-based depth.** P1 processes get the full panel; P2 targeted inspection; P3 automated checks.
7. **Adversarial by default.** The inspector's job is to break the artifact, not to agree with the author.
8. **The author never audits their own work.**
9. **Every finding becomes a rule or a test.** No finding is fixed twice.
10. **The CORE is the reference.** Deviating from the playbook requires an ADR.

## 3. Gate Levels

| Level | What it proves | Who signs |
|---|---|---|
| **Process gate** | One of the 45 processes has its artifacts and DoD met | Inspector + owner |
| **Phase gate** | All processes of a phase pass or are explicitly deferred | Consolidated audit + owner |
| **Release gate** | The product is secure, observable, reversible and documented | Security + Infra + Red Team + owner |

## 4. Inspector Roster

| Inspector | Scope | When | Judgement or script |
|---|---|---|---|
| **Spec Inspector** | 01.x: problem, ICP, JTBD, scope, non-scope, domain model | Phase 01 | Judgement |
| **Architecture Inspector** | 03.x: boundaries, deterministic/AI split, ADRs, dependency direction | Phases 02–03, 07 | Judgement |
| **Contract Inspector** | OpenAPI, Zod, events, MCP, versioning, idempotency | Phases 02–05 | Judgement + lint |
| **Data Inspector** | Schema, constraints, EXPLAIN, migrations, append-only, capacity | Phases 03, 06 | Judgement + SQL |
| **Code Inspector** | Types, lint, tests, error handling, dead code, invariant coverage | Phases 05–06 | Judgement + tools |
| **Security Inspector** | AuthN/AuthZ, RLS, secrets, injection, sandbox, PII, dependencies | Phases 07–09 | Judgement |
| **Infra Inspector** | IaC reproducibility, least privilege, rollback, CI gates, canary | Phases 08–09 | Judgement |
| **UX/A11y Inspector** | WCAG 2.2 AA, states, HITL, design tokens, responsiveness | Phase 04 | Judgement |
| **Operations Inspector** | OTel, SLOs, runbooks, cost caps, postmortems | Phase 10 | Judgement |
| **Consistency Inspector** | Language, links, terminology, duplicates, stale numbers | Every phase | Judgement + grep |
| **Verifier** | Runs every command and reports raw results | Every phase | Script |
| **Red Team Inspector** | Challenges PASS verdicts and hunts what the others missed | Phases 06–09, release | Judgement |

## 5. Phase → Inspector Matrix

| Phase | Mandatory inspectors | Optional / risk-based |
|---|---|---|
| 01 Discovery | Spec, Consistency, Verifier | Red Team (if the domain shifts) |
| 02 Spec & Context | Contract, Architecture, Consistency, Verifier | Spec |
| 03 Architecture & Data | Architecture, Data, Contract, Security (early), Verifier | Red Team |
| 04 UI/UX | UX/A11y, Architecture, Consistency, Verifier | Spec |
| 05 Build | Code, Contract, Security, Verifier | Architecture |
| 06 Verification | Code, Data, Red Team, Verifier | Contract |
| 07 Security | Security, Code, Infra, Red Team, Verifier | Data |
| 08 Infra | Infra, Security, Operations, Verifier | Architecture |
| 09 CI/CD & Release | Infra, Red Team, Verifier | Code |
| 10 Operations | Operations, Security, Data, Consistency, Verifier | Red Team |

## 6. Standard Operating Procedure (per phase)

1. **Freeze scope.** The phase's process list and gates are fixed before inspection.
2. **Author self-check.** The author runs the phase exit checklist (`PHASE-EXIT-CHECKLIST.md`).
3. **Verifier first.** Run every executable check; capture raw output.
4. **Spawn inspectors in parallel.** Read-only, isolated context, each with the process list and gates.
5. **Adjudicate.** Deduplicate findings, classify severity, discard false positives with a written reason.
6. **Remediate in batches.** Fix, then double-check each batch with a second run.
7. **Re-audit.** A fresh inspector verifies the fixes; the author does not sign off alone.
8. **Sign off or stop.** Only zero BLOCKER and zero unmitigated MAJOR advance.
9. **Retrospective.** Convert findings into rules, tests or scripts.

## 7. Evidence Standard

Every gate row must contain:

| Field | Required |
|---|---|
| Process code | e.g., `03.2` |
| CORE gate | The gate statement |
| Artifact | Path in the repository |
| Evidence | Path or command producing the proof |
| Inspector | Who verified |
| Verdict | PASS / PARTIAL / MISSING |
| Date | When |
| Deferred to | Phase + owner, if not fixed now |

**No evidence link, no PASS.**

## 8. Severity and Adjudication

| Severity | Meaning | Action |
|---|---|---|
| **BLOCKER** | Gate cannot be met; data, security or legal risk; false claim | Stop the line |
| **MAJOR** | Gate partially met or status misleading | Fix before the next phase |
| **MINOR** | Quality, consistency or documentation issue | Fix or defer with owner |
| **FALSE POSITIVE** | Inspector was wrong | Record why and close |

Inspectors can be wrong. Adjudication is mandatory and must be written down.

### Waivers

A gate can be waived only by the owner, in writing, with a reason, a target phase and a
re-entry condition. A waived gate stays **PARTIAL**; it is never marked PASS. Every waiver is
listed in the phase audit and reviewed at the next phase exit.

## 9. Anti-Patterns (forbidden)

- Marking "Verified" without a committed artifact.
- Self-attested checkboxes.
- Describing plans as results.
- Tests that mock the thing they claim to verify.
- Auditing only at the end of the project.
- The author auditing their own work.
- "Fixing" a finding by deleting the test or downgrading the requirement.
- Silent scope changes.
- One giant audit with no per-batch double-check.

## 10. What Is Automated vs Agentic

| Must be a script | Must be an agent |
|---|---|
| Typecheck, lint, tests, build | Architecture boundaries |
| OpenAPI lint and type generation | Spec quality and JTBD |
| DB migrations, invariants and EXPLAIN | Domain modeling |
| Secrets scan, link check | Security threat modeling |
| Git hygiene | UX and accessibility judgement |
| Contract example validation | Red-team creativity |

Never use an agent for what a script can decide. Never trust a script for what requires judgement.

## 11. Cost and Cadence

- Inspectors run **per phase**, not per file.
- P1 processes get the full panel; P2 a subset; P3 automated checks only.
- Inspectors run in parallel with isolated context; consolidation is a single adjudicated report.
- A phase audit is expected to take minutes, not days; the cost is bounded by the number of inspectors.

## 12. CORE Alignment

- The private playbook defines the 45 processes and their gates.
- This repository only contains what is intentionally public; the full CORE matrix stays private.
- Any deviation from the CORE's gate is an ADR, not an improvisation.
- The CORE itself is subject to this quality system: it is not exempt from inspection.

## 13. Current Adoption

| Item | State |
|---|---|
| Multi-agent audit of phases 01–03 | Done (2026-12-10), with remediation log |
| Invariant SQL tests | `db/tests/invariants.sql` |
| Database verification script | `db/verify.sh` |
| CI pipeline | `.github/workflows/ci.yml` |
| Contract example tests | `tests/contracts.test.ts` |
| Phase exit checklist | `docs/quality/PHASE-EXIT-CHECKLIST.md` |
| Next application | Phase 04 before any UI work |

# AGENTS.md

Instructions for AI agents working in this repository.

## Project

**Core AI-Native** is a free-to-learn, proprietary course about building software in an
AI-native way, plus the **CORE** system it is built on. The CORE is private and not
open source. See `README.md` and `docs/adr/0006-free-course-closed-core.md`.

## Language Policy

- **English (en-US) is canonical** in code, docs, UI, identifiers and commit messages.
- PT-BR exists only as a localization layer.
- Conversation with the maintainer may happen in Portuguese.

## Public vs Private

- **Public:** this documentation, the course material, an illustrative simplified map.
- **Private:** the full neural map, prompts, rubrics, gate thresholds, evaluation data
  and platform runtime.
- Never paste private CORE material into a public file or commit.

## Repository Map

```
db/              # SQL migrations, seeds, queries, examples and invariant tests
docs/
├── discovery/   # problem, scope, KPIs, domain model, delta specs
├── specs/       # executable specs, OpenAPI, Zod contracts
├── architecture/# phase 03/08/09/10 documents (AI boundary, data, infra, ops)
├── design/      # design system, HITL, hybrid UI, prototype plan, A2A
├── a2a/         # agent card, llms.txt, OAuth scopes
├── adr/         # architecture decision records
├── audit/       # consolidated audits
├── quality/     # quality system and phase exit checklist
├── context/     # repo map and canonical examples
└── legal/       # Terms, Privacy, Trademark drafts
prototypes/      # clickable enrollment prototype
scripts/         # token CSS, OG image and agent card generators
src/
├── api/         # Hono API, auth, stores, limits, metrics, telemetry
├── ai/          # model gateway and circuit breaker
├── contracts/   # Zod schemas (shared types: enrollment, events)
├── domain/      # pure domain logic
├── design/      # tokens and contrast utilities
├── mcp/         # MCP tool catalog
└── a2a/         # agent capability registry and A2A card
tests/           # unit, property, contract and prototype tests
```

## Commands

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run e2e
npm run build
```

## Conventions

- TypeScript **strict**; no `any` without an explicit, reviewed justification.
- **Zod schemas are the source of truth** for request/response types.
- Error shape: `{ error: { code, message, details?, requestId } }`.
- IDs are opaque prefixed ULIDs (`enr_...`); clients never parse them.
- Dates are RFC 3339 UTC.
- Commits follow Conventional Commits plus the process tag:
  `feat(02.1): enrollment endpoint [P1]`.

## Architecture Rules

- Bounded contexts are modules; never read another module's tables directly.
- UI never touches the database; business rules never live in components.
- **Progress is derived, never stored.**
- Domain events go through the outbox.
- Every unsafe mutation is idempotent or documented as unsafe to retry.
- AI may suggest, but a critical gate requires deterministic verification or a human.

## Workflow

1. Read the relevant spec in `docs/specs/`.
2. If behavior changes, update the spec first.
3. Implement in small tasks (one objective per change).
4. Add a test for every invariant touched.
5. Run typecheck, lint and tests.
6. Commit atomically, referencing the process code.

## Ask First

- Database schema changes.
- New dependencies.
- Changing error codes, contracts or the percent formula.
- Changing the auth model.

## Never

- Commit secrets or tokens.
- Publish private CORE material.
- Store derived values (progress, totals, statuses that can be computed).
- Trust client-provided identity, state or content version.

## Definition of Done

- [ ] Spec updated
- [ ] Invariant covered by a test
- [ ] `typecheck`, `lint` and `test` green (and `e2e` for UI changes)
- [ ] Docs updated
- [ ] Atomic commit

## Quality Gates

- No process is "done" without evidence: a committed test, plan, URL or command output.
- Every phase exits with an independent audit (`docs/quality/QUALITY-SYSTEM.md`).
- Stop the line on any BLOCKER or unmitigated MAJOR.
- Never mark "Verified" what is only designed or planned; use "Draft" and record the deferral.
- Inspectors are read-only and adversarial; the author never audits their own work.
- Run `./db/verify.sh` for database changes.

## Key Documents

- `docs/quality/QUALITY-SYSTEM.md` and `docs/quality/PHASE-EXIT-CHECKLIST.md` — quality gates
- `docs/audit/` — past audits and remediation logs
- `docs/discovery/01.4-domain-model.md` — bounded contexts and invariants
- `docs/specs/02.1-executable-spec.md` — enrollment slice
- `docs/specs/02.2-contracts-and-schemas.md` — versioning policy
- `docs/adr/` — decisions
- `docs/context/repo-map.md` and `docs/context/canonical-examples.md`

# Repository Map

## Purpose

Orient a new agent or developer in under five minutes: what exists, where it lives and
how the pieces connect.

## Current Structure

```
formacao-ai-native/
├── AGENTS.md
├── README.md
├── .secretlintrc.json
├── Dockerfile / .dockerignore
├── LICENSE / NOTICE
├── package.json / package-lock.json
├── tsconfig.json / tsconfig.build.json
├── biome.json
├── .github/workflows/ci.yml / iac.yml / preview.yml / release.yml
├── playwright.config.ts / vitest.config.ts
├── db/
│   ├── migrations/0001..0024 + README.md
│   ├── seeds/dev.sql
│   ├── queries/critical.sql
│   ├── tests/invariants.sql
│   ├── explain/2026-12-10.txt
│   ├── examples/{expand-contract,rag}/
│   ├── dr-read.ts / dr-rehearsal.sh / logical-backup.sh / apply-pending.sh
│   └── verify.sh
├── docs/
│   ├── build/          # phase 05 documents
│   ├── deploy/         # deploy guide
│   ├── discovery/
│   │   ├── 01.1-problem-pain-jtbd.md
│   │   ├── 01.2-feasibility-regulatory-risk.md
│   │   ├── 01.3-scope-kpis.md
│   │   ├── 01.3-scope-kpis.delta-free-course-closed-core.md
│   │   ├── 01.4-domain-model.md
│   │   └── archive/01.3-scope-kpis.v0.md
│   ├── specs/
│   │   ├── 02.1-executable-spec.md
│   │   ├── 02.2-contracts-and-schemas.md
│   │   └── openapi.yaml
│   ├── architecture/   # 03.x, 08.x, 09.x, 10.x
│   ├── adr/            # 0001 .. 0010
│   ├── audit/          # consolidated audits
│   ├── verification/   # phase 06 documents
│   ├── a2a/             # agent card, llms.txt, OAuth scopes
│   ├── quality/        # quality system and exit checklist
│   ├── context/        # repo map, canonical examples, 02.4
│   ├── design/         # design system, tokens guide and assets
│   └── legal/          # Terms, Privacy, Trademark drafts
├── src/
│   ├── api/            # Hono API, services and stores
│   ├── contracts/{enrollment,events}.ts
│   ├── contracts/generated/api.d.ts   # generated from OpenAPI
│   ├── a2a/agent-card.ts
│   ├── design/{tokens.json,tokens.ts,tokens.css,contrast.ts}
│   ├── domain/progress.ts
│   ├── mcp/tools.ts
│   └── index.ts
├── e2e/
│   ├── prototype.spec.ts
│   └── journeys.spec.ts
├── evals/             # AI eval harness (types, scorers, runner, dataset)
├── perf/              # load/chaos scripts, k6 artifact and baselines
├── infra/              # Terraform: bootstrap, optional release and edge
├── prototypes/
│   └── enrollment/{index.html,styles.css}
├── web/                 # student and staff UI (React + Vite, own lockfile)
│   └── src/{App.tsx,api.ts,auth.ts,router.ts,hooks.ts,pages/,components/}
├── scripts/
│   ├── build-css-tokens.mjs
│   ├── build-agent-card.ts
│   ├── check-dependencies.mjs
│   ├── check-provenance.mjs
│   ├── check-suppressions.mjs
│   ├── grant-access.ts / grant-role.ts
│   ├── pre-commit.sh
│   ├── rls-check.ts
│   ├── container-smoke.sh
│   ├── rollback.sh
│   ├── changelog.ts
│   └── render-og.mjs
└── tests/             # 20+ Vitest suites (API, auth, RLS, contracts, properties, ...)
```

## Planned Structure (modular monolith)

```
apps/
├── web/       React + Vite frontend
├── api/       Hono HTTP API
└── worker/    outbox relay and background jobs
packages/
├── contracts/ Zod schemas + generated OpenAPI types
├── domain/    Pure domain logic per bounded context
└── db/        Drizzle schema and SQL migrations
```

## Bounded Contexts → Modules

| Context | Module | Owns |
|---|---|---|
| Learning | `packages/domain/learning` | Enrollment, Evidence, Gate, Progress |
| Assessment & Certification | `packages/domain/assessment` | Rubric, Assessment, Certificate |
| Content Catalog | `packages/domain/catalog` | Course, Track, Module, Mission, Content Version |
| Commerce | `packages/domain/commerce` | Offer, Order, Payment, Access |
| Community | `packages/domain/community` | Space, Topic, Message |
| Identity & Permissions | `packages/domain/identity` | User, Role, Permission |
| AI Mentorship | `packages/domain/mentorship` | Mentorship session, prompt, response |

## Data Flow

```
Browser (React) ──HTTP/JWT──► Hono API ──► Postgres
                                  │
                                  └── outbox ──► Worker ──► events / external services
```

- **Postgres** is the single source of truth.
- **Outbox** guarantees events are published when state changes.
- **Worker** relays events and runs async jobs (emails, evals, certificate issuance).
- **External services:** Neon (Postgres), Cloud Run (API), Clerk (OIDC), Stripe (future paid products), LLM gateway.

## Where Things Live

| Need | Location |
|---|---|
| Product decisions | `docs/discovery` |
| API contracts | `docs/specs` |
| Architecture decisions | `docs/adr` |
| Architecture documents | `docs/architecture` |
| Agent instructions | `AGENTS.md` |
| Audit reports | `docs/audit` |
| Legal drafts | `docs/legal` |
| Shared types | `src/contracts` (later `packages/contracts`) |
| Pure logic | `src/domain` (later `packages/domain`) |
| Database | `db` (later `packages/db`) |
| Tests | `tests` (later colocated per package) |

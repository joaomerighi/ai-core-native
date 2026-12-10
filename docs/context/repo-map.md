# Repository Map

## Purpose

Orient a new agent or developer in under five minutes: what exists, where it lives and
how the pieces connect.

## Current Structure

```
formacao-ai-native/
├── AGENTS.md
├── README.md
├── package.json
├── tsconfig.json
├── biome.json
├── docs/
│   ├── discovery/
│   │   ├── 01.3-scope-kpis.md
│   │   ├── 01.3-scope-kpis.delta-free-course-closed-core.md
│   │   └── 01.4-domain-model.md
│   ├── specs/
│   │   ├── 02.1-executable-spec.md
│   │   ├── 02.2-contracts-and-schemas.md
│   │   ├── openapi.yaml
│   │   └── contracts/enrollment.ts
│   ├── adr/
│   │   └── 0001..0007
│   └── context/
│       ├── repo-map.md
│       └── canonical-examples.md
├── src/
│   ├── contracts/enrollment.ts
│   ├── domain/progress.ts
│   └── index.ts
└── tests/
    └── progress.test.ts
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
- **External services:** Neon (Postgres), Cloud Run (API), Auth.js (OIDC), Stripe (payments), LLM gateway.

## Where Things Live

| Need | Location |
|---|---|
| Product decisions | `docs/discovery` |
| API contracts | `docs/specs` |
| Architecture decisions | `docs/adr` |
| Agent instructions | `AGENTS.md` |
| Shared types | `src/contracts` (later `packages/contracts`) |
| Pure logic | `src/domain` (later `packages/domain`) |
| Tests | `tests` (later colocated per package) |

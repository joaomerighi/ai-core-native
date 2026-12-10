# ADR-0001: Canonical TypeScript Stack

- **Status:** Accepted
- **Date:** 2026-12-10
- **Deciders:** João
- **Related:** `02.1-executable-spec.md`, `02.2-contracts-and-schemas.md`, `01.3-scope-kpis.md`

## Context

We need one stack that teaches beginners from zero while remaining production-grade,
explicit about boundaries and friendly to AI agents. Criteria: one language, strict
types, clear front/back separation, Postgres, managed deploy, strong testing
ecosystem and open-source tools only.

## Decision

- **Language:** TypeScript strict, end to end.
- **API:** Hono.
- **UI:** React + Vite.
- **Database:** Postgres (Neon in v1) with Drizzle and plain SQL migrations.
- **Contracts:** Zod as the type source of truth; OpenAPI for the HTTP surface.
- **Tests:** Vitest, fast-check, Playwright, k6.
- **Tooling:** Biome for lint/format, GitHub Actions for CI.
- **Deploy:** static frontend (Cloudflare Pages/Vercel) + API on Cloud Run; Terraform from phase 08.

## Consequences

**Positive**
- One language reduces cognitive load for beginners.
- The compiler is the cheapest reviewer of AI-generated code.
- Types flow from database to API to UI.
- The stack is entirely open source and portable.

**Negative**
- Two deploy targets instead of one.
- React adds conceptual weight early.
- Node runtime differences must be documented.

**Neutral**
- The framework is replaceable; the domain and contracts are the durable assets.

## Alternatives Considered

- **Next.js full-stack:** fastest start, but hides the front/back boundary the course exists to teach.
- **Python/FastAPI:** strong ML ecosystem, but forces two languages in the course.
- **Rails:** excellent solo-product velocity, weaker fit for AI-native tooling and the target audience.

# Core AI-Native

> Free to learn. Closed where it matters.

An AI-native software engineering course and the reference SDLC system behind it. The course is free to access; the system that powers it (the **CORE**) is proprietary.

English (en-US) is the canonical language. PT-BR is an official translation.

---

## The Three Layers

| Layer | What it is | License |
|---|---|---|
| **Course** | Lessons, missions and explanations, free to access | All rights reserved. Free access, no copying or remixing |
| **CORE** | The private SDLC map, gates, rubrics, prompts, evidence engine and platform code | Proprietary and private. Not open source |
| **Open stack** | Third-party tools used to teach and build: TypeScript, Hono, React, Postgres, Drizzle, Zod, Vitest, Playwright, OpenTelemetry | Each project's own license |

**"Free" means free of charge.** It does not mean open source or open educational resource. The course can be read at no cost; the material cannot be redistributed, remixed or used commercially.

---

## What Is Public

- The course content on the official platform.
- An **illustrative**, simplified map of the methodology (clearly labeled as illustrative).
- This documentation repository, limited to what is intentionally public.

## What Is Private

- The full interactive SDLC map.
- Process definitions, gate thresholds, rubrics and prompts.
- Evaluation datasets and scoring logic.
- The platform runtime.

The private material is never committed to a public repository.

---

## Repository Map

```
db/              # SQL migrations, seeds, queries and invariant tests
docs/
├── discovery/   # problem, scope, KPIs and domain model
├── specs/       # executable specs, OpenAPI contract and Zod schemas
├── architecture/# AI boundary, data model, migrations, APIs, RAG
├── design/      # design system, HITL, hybrid UI, prototype plan, A2A
├── a2a/         # agent card, llms.txt, OAuth scopes
├── adr/         # architecture decision records
├── audit/       # consolidated audits
├── quality/     # quality system and phase exit checklist
├── context/     # agent context pack
└── legal/       # Terms, Privacy Policy, Trademark (drafts)
prototypes/      # clickable enrollment prototype
scripts/         # token CSS, OG image and agent card generators
src/             # API, AI gateway, contracts, domain, design tokens, MCP and A2A
tests/           # unit, property, contract and prototype tests
```

Key documents:

- `docs/discovery/01.3-scope-kpis.md` and its delta `01.3-scope-kpis.delta-free-course-closed-core.md`
- `docs/discovery/01.4-domain-model.md`
- `docs/specs/02.1-executable-spec.md`
- `docs/specs/openapi.yaml`

---

## Student Template

The starter repository is proprietary. Enrolled students receive a personal license to use it for learning. Redistribution is not allowed.

---

## Contributing

This project does not accept external contributions in v1. A contributor license agreement may be introduced later.

---

## Trademark

The course and product names, logo and identity belong to the author. No use without permission.

---

## Contact

Maintained by João. Open an issue in the official repository for questions about access.

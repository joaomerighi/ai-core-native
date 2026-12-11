# Architecture Decision Records

One decision per file: `NNNN-short-title.md`.

| ADR | Title | Status |
|---|---|---|
| 0001 | Canonical TypeScript stack | Accepted |
| 0002 | Authentication transport | Superseded by 0010 (provider); token model accepted |
| 0003 | Idempotency strategy | Accepted |
| 0004 | API versioning and compatibility | Accepted |
| 0005 | Modular monolith before microservices | Accepted |
| 0006 | Free course, closed core | Accepted |
| 0007 | Text-first content, derived media | Accepted |
| 0008 | Opaque prefixed ULID identifiers | Accepted |
| 0009 | Derived values are never stored | Accepted |
| 0010 | Adopt Clerk as the OIDC provider | Accepted |

## Rules

- An ADR records context, decision, consequences and alternatives.
- An accepted ADR is not rewritten; a new ADR supersedes it and the old one is marked.
- Every structural decision gets an ADR (see `docs/quality/QUALITY-SYSTEM.md`).
- Use `TEMPLATE.md` for a new one.

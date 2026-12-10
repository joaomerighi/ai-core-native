# ADR-0004: API Versioning and Compatibility

- **Status:** Accepted
- **Date:** 2026-12-10
- **Deciders:** João
- **Related:** `02.2-contracts-and-schemas.md` (§10 Resolved Questions)

## Context

The API will be consumed by our own UI, by agents and possibly by third-party tools.
We need a policy that prevents silent breakage without multiplying versions.

## Decision

- Major version in the URL: `/v1`.
- **Additive-only** changes inside a major version: new endpoints, optional request
  fields, response fields and error codes.
- **Breaking changes** require `/v2`: removing/renaming fields, changing types or
  semantics, making optional fields required, removing enum values.
- Clients are **tolerant readers** for responses: ignore unknown fields and enum values.
- Request bodies are strict (`additionalProperties: false`).
- Error codes are append-only and never repurposed.
- Deprecation uses `Deprecation` and `Sunset` headers with a 90-day minimum.
- `oasdiff breaking` runs in CI against the base branch.
- OpenAPI is **internal in v1**; it is published when third-party consumers exist.
- A TypeScript client is generated when the UI slice starts; types are generated now.

## Consequences

**Positive**
- Predictable evolution and explicit breaking-change signals.
- Agents can rely on stable error codes.

**Negative**
- Some tempting changes must wait for v2.
- Both versions may need to run during a migration window.

**Neutral**
- One-version rule: parallel versions are temporary, never permanent.

## Alternatives Considered

- **Header-based versioning:** flexible but harder to cache, document and debug.
- **GraphQL:** strong typing, but adds a query layer the course does not need yet.
- **No versioning:** rejected; agents and clients break silently.

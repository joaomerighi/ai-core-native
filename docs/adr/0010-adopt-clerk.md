# ADR-0010: Adopt Clerk as the OIDC Provider

- **Status:** Accepted
- **Date**: 2026-12-10
- **Deciders:** João
- **Supersedes:** the provider choice in ADR-0002 (Auth.js). The token model (JWT bearer, short lifetime, no token in localStorage) stays.
- **Related:** `04.5-a2a-interoperability.md`, `db/migrations/0008_user_identities.sql`

## Context

ADR-0002 chose Auth.js as the OIDC provider. The project now uses Clerk, selected by the owner, which provides managed sign-in, session tokens, a JWKS endpoint and a CLI/MCP integration. The API already verifies bearer JWTs and must map an external subject to its internal `usr_...` identity.

## Decision

- Clerk is the OIDC provider for the course platform.
- The API keeps verifying bearer JWTs through `@clerk/hono` (`clerkMiddleware` + `getAuth`).
- External subjects are mapped to internal users in `user_identities (provider, subject)` with just-in-time provisioning on first authenticated request.
- Roles remain `student` by default until a role source is defined.
- `dev` mode stays for tests; `jwks` stays as a provider-agnostic fallback.

## Consequences

**Positive**
- Managed sign-in, MFA, passkeys and account recovery without building them.
- Standard JWKS verification; no token in localStorage.
- One identity bridge works for any future provider.

**Negative**
- Vendor dependency and a new external service.
- A user record can be created by first login (JIT); invite-only would need a policy change.
- Role mapping is not implemented yet.

**Neutral**
- The `users.email` copy is now nullable; Clerk owns the authoritative email.

## JIT Provisioning Policy (approved 2026-12-10)

- The first Clerk login provisions a user with **no privileged role** (effective `student`).
- Roles live in `user_roles` (migration `0009`); the highest active role applies.
- Role grants are explicit, audited (`audit_log`) and revocable; one active role per user.
- Guardrails: Clerk email verification and bot protection, API rate limiting, and an AI cost cap per account.
- `npm run roles:grant -- --role <role> --email <email>` bootstraps the first admin.

## Role Model (v1)

- One active role per user in `user_roles` (global), read as the highest active role.
- Context-scoped roles (per cohort or tenant) are a future extension; 01.4 ID-1 documents this.
- Role grants are explicit, audited and revocable (`npm run roles:grant`).

## Alternatives Considered

- **Auth.js (ADR-0002):** open source and self-hosted, but more setup and operations for the same outcome.
- **Keep JWKS only:** works, but leaves the subject mapping and provider configuration to the developer.

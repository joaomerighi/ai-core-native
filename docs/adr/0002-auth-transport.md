# ADR-0002: Authentication Transport

- **Status:** Superseded by ADR-0010 for the provider choice; the token model below still applies
- **Date:** 2026-12-10
- **Deciders:** João
- **Related:** `02.1-executable-spec.md` (§14 Resolved Decisions)

> **Superseded by ADR-0010** for the provider choice. The rejection of Clerk below no longer applies; the token model still does.

## Context

The frontend and the API are deployed separately. We need an auth model that is
secure by default, teachable, and does not put long-lived tokens in `localStorage`.
Options ranged from plain session cookies to third-party auth providers.

## Decision

- **OIDC identity provider:** Auth.js, exposing standard OIDC claims.
- **API authentication:** short-lived **JWT bearer access token** (15 minutes),
  validated by Hono middleware against the provider's JWKS.
- **Refresh:** rotating refresh token in an `HttpOnly`, `Secure`, `SameSite=Lax`
  cookie. Access tokens live **in memory only**.
- **Refresh endpoint:** validates `Origin` and the cookie; no access token in the
  browser storage.
- **Revocation:** refresh token stored hashed in the database with rotation and
  reuse detection; a `token_version` per user allows global revocation.
- **Logout:** revokes the refresh token and clears the cookie.

## Consequences

**Positive**
- No token in `localStorage`; XSS cannot exfiltrate the refresh token.
- Bearer calls are CSRF-free by construction.
- The model is standard and explainable.

**Negative**
- More moving parts (JWKS, rotation, reuse detection).
- Clock skew and key rotation need care.
- Cross-site cookie constraints must be respected.

**Neutral**
- Authorization remains a separate concern (see 07.3): the JWT proves *who*, policies decide *what*.

## Alternatives Considered

- **Session cookie only:** simplest, but cross-site cookies and CSRF handling add their own complexity.
- **Clerk/managed auth:** fast, but hides the mechanics the course teaches and adds vendor lock-in.
- **Long-lived JWT in localStorage:** rejected for security.

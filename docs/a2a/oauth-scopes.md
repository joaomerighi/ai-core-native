# OAuth Scopes for Agents

- **Status:** Draft (v0.1, 2026-12-10)
- **Related:** `04.5-a2a-interoperability.md`, ADR-0002, `src/a2a/agent-card.ts`

## Scope Registry

| Scope | Grants | Consent | Mutation | Max token lifetime |
|---|---|---|---|---|
| `course:read` | Read published course content | Explicit for agents (implicit for a logged-in UI session) | No | 15 minutes |
| `enrollment:read` | Read the user's own enrollment progress | Explicit | No | 15 minutes |
| `evidence:draft` | Create an evidence draft | Explicit | No (draft only) | 15 minutes |

## Consent Model

1. The user authenticates with the identity provider.
2. The agent presents its client id and requested scopes.
3. The consent screen names the agent, the scopes and the consequence.
4. The user approves; the agent receives a short-lived access token via token exchange (RFC 8693).
5. The token carries `sub` = user and `act` = agent.
6. No refresh token is issued to the agent; it repeats consent when needed.
7. Revoking the grant invalidates the token.

## Enforcement

- The API validates the token and checks the scope server-side (never from the prompt).
- Every call is rate limited per agent and per user.
- Every call is written to `audit_log` with agent id, on-behalf-of user, scope and outcome.

## Forbidden

- Mutation scopes in v1 (gate approval, certificate, access, payment).
- Scope escalation by the agent.
- Long-lived or refresh tokens for agents.
- Anonymous agent calls.

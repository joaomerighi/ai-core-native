# Mutation Testing

- **Status:** Active (2026-12-12)
- **Tool:** Stryker with the Vitest runner (`npm run mutation`).
- **Scope:** `src/api/feature-flags.ts`, `src/domain/progress.ts`, `src/api/auth.ts`.

## Current score (2026-12-12)

| File | Score | Survived | No coverage |
|---|---|---|---|
| feature-flags.ts | 100% | 0 | 0 |
| progress.ts | 100% | 0 | 0 |
| auth.ts | 56.86% | 16 | 50 |
| **Total** | **63.93%** (87.97% of covered) | 16 | 50 |

The uncovered `auth.ts` mutants are the Clerk middleware and JWKS verification
paths: they need a mocked Clerk session and a local JWKS server. The dev-token
grammar and scope parsing are covered (`tests/auth.test.ts`).

## Rules

- Never lower the break threshold (60) or the scope to make a run pass.
- A survived mutant in security-relevant code is a missing test: add it.
- No-coverage code must be justified or covered; a new file starts at high
  coverage or documents why not.
- Run after changing auth, flags or domain logic.

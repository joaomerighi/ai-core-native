# Pull Request

## What

<!-- One sentence: what changes. -->

## Why

<!-- Link the spec/process: docs/specs/..., 0X.Y -->

## Risk

<!-- What can break? Which invariant is touched? -->

## Verification

<!-- Paste commands and results, or link CI. -->

- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm test`
- [ ] `npm run e2e` (UI changes)
- [ ] `./db/verify.sh` (database changes)
- [ ] `npm run contracts:lint` (contract changes)
- [ ] `npm run check:deps` (dependency changes)

## Checklist

- [ ] One objective, small diff.
- [ ] Spec updated if behavior changed.
- [ ] Tests added for every invariant touched.
- [ ] No secret, token or personal data in the diff.
- [ ] No `any` or suppression without a written reason.
- [ ] Generated files were regenerated, not edited.
- [ ] Critical module? A human owner approved.

## Critical modules (human approval required)

`src/api/auth.ts`, `src/contracts/**`, `src/a2a/**`, `db/migrations/**`,
`docs/specs/openapi.yaml`, payment/access/gate/certificate code, `.github/**`,
`Dockerfile`, `biome.json`, `tsconfig*.json`, `docs/legal/**`, `infra/**`.

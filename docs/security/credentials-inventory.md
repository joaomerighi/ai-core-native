# Credentials Inventory

Owner: maintainer. No secret values belong in this file or the repository.
Review on every new integration, role change and offboarding.

| Credential | Kind | Where it lives | Used by | Rotation / revocation |
|---|---|---|---|---|
| `DATABASE_URL` (Neon owner) | Secret | GCP Secret Manager `database-url` (planned); local `.env.local` | API runtime | Rotate on suspicion; revoke role password in Neon |
| `CLERK_SECRET_KEY` | Secret | Secret Manager `clerk-secret-key` (planned); local `.env.local` | API runtime | Rotate in Clerk, publish a new secret version |
| `CLERK_PUBLISHABLE_KEY` | Public identifier | Cloud Run env (planned) | API runtime | No secret rotation; changes with the Clerk instance |
| `NEON_API_KEY` | Secret | GitHub Actions secret (project-scoped to the preview project) | `preview.yml` | Revoke in Neon; recreate scoped key |
| `COSIGN_PRIVATE_KEY` / `COSIGN_PASSWORD` | Secret | GitHub Actions secrets | `release.yml` signing | Regenerate the pair, update `infra/cosign.pub` and re-sign |
| `infra/cosign.pub` | Public key | Repository | Release verification | Replace on key rotation |
| GCP deploy identity | Federated | Workload Identity Federation (planned; no long-lived key) | Release workflow | Remove the binding |
| GitHub Actions | Federated (OIDC) | GitHub-managed | CI/CD | Per-repository permissions |
| `ADMIN_DATABASE_URL` | Secret | Operator machine only (`.env.local`) | Admin scripts (`grant-role`, `grant-access`, `assign-instructor`) | Same as the owner credential |
| Test runtime/relay logins | Ephemeral | Generated per local test run | Integration tests | Container is destroyed after the run |

## Rules

- One person, one identity. No shared logins.
- Remove access the day someone leaves: Clerk member, GitHub collaborator, Neon
  organization member, GCP IAM binding and Secret Manager accessor.
- Secret values never enter git, logs, argv, PR comments or the Terraform state.
  Terraform state still contains resource metadata and must stay in a private,
  versioned bucket.
- Prefer short-lived federated credentials over service-account keys.

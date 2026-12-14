# Deploy Guide — API on Cloud Run

- **Status:** Draft (2026-12-10)
- **Artifact:** `Dockerfile` (multi-stage, non-root runtime)
- **Target:** Cloud Run (API) + Neon (Postgres)
- **Hold:** remote state, trusted deployment automation, authenticated invocation and edge controls are pending. No production apply yet.

## 1. Prerequisites

- A Google Cloud project with billing.
- `gcloud` authenticated and `docker` installed.
- A Neon Postgres database and its connection string.
- A production Clerk application with matching secret and publishable keys.
- A versioned, access-controlled state bucket and verified state locking.

## 2. Bootstrap and publish

Review a bootstrap plan with `project_id` and no `release` in a new environment.
It provisions APIs, the registry, service identity, secret containers and grants.
After approved bootstrap, take the image digest produced and signed by the
release workflow (`release.json` artifact, GHCR). Never build or push from a
developer machine for a deployment. When GCP is available, mirror that exact
digest into Artifact Registry and deploy by digest; the Terraform `release`
input accepts only `${region}-docker.pkg.dev/${project}/core-ai-native/api@sha256:...`.

```bash
PROJECT_ID=your-project
REGION=us-central1
DIGEST=sha256:...   # from release.json, never a local build
REF=$REGION-docker.pkg.dev/$PROJECT_ID/core-ai-native/api@$DIGEST

gcloud auth configure-docker $REGION-docker.pkg.dev
# Copy the signed digest between registries while preserving signatures and
# attestations (cosign copies the image plus its OCI artifacts), then verify:
cosign copy ghcr.io/joaomerighi/ai-core-native-api@$DIGEST $REF
cosign verify --key infra/cosign.pub --insecure-ignore-tlog=true ghcr.io/joaomerighi/ai-core-native-api@$DIGEST
```

## 3. Migrate the Database

Verify the target branch, compare the full migration ledger to the release manifest
and rehearse missing migrations on a disposable branch. Stop on gaps or unexpected
versions. Do not replay the directory or infer readiness from a nonempty schema.

Expand & Contract rule: deploy a compatible API version first, contract later.

## 4. Populate secrets

Publish the runtime database URL and Clerk secret as enabled versions outside Terraform
through a trusted secret writer. Verify runtime access. Pass only numeric versions to IaC.

## 5. Deploy

Set `release` as in `infra/terraform.tfvars.example` using real immutable references.
Review the plan before applying. Never unset `release` after deployment: this plans
service removal. Reject destructive plans. Keep the previous release inputs for rollback.
Ingress is restricted to load balancing and VPC-internal sources. The edge must support
authenticated service invocation while preserving application bearer authentication.

## 6. Environment Variables

| Variable | Required | Secret | Example |
|---|---|---|---|
| `DATABASE_URL` | Yes | Yes | `postgres://user:pass@host/db?sslmode=require` |
| `AUTH_MODE` | Yes | No | `clerk` (production) · `jwks` (other OIDC) · `dev` (local only) |
| `CLERK_SECRET_KEY` | In `clerk` | Yes | `sk_live_****` (Secret Manager) |
| `CLERK_PUBLISHABLE_KEY` | In `clerk` | No | `pk_live_****` |
| `JWKS_URL` | In `jwks` | No | `https://idp.example/.well-known/jwks.json` |
| `JWT_ISSUER` | In `jwks` | No | `https://idp.example` |
| `JWT_AUDIENCE` | In `jwks` | No | `core-ai-native` |
| `PORT` | No | No | Injected by Cloud Run (default 8080) |

## 7. Verify

From the authorized path, check `/healthz`, then an authenticated database-backed
read and a denied unauthorized request. Verify direct internet access is blocked.
Liveness alone cannot confirm migration readiness or authentication.

## 8. Scaling and Operations

- Scale to zero for a free course; max 4 instances protects the database.
- Concurrency 80 (default) is fine for this I/O-bound API.
- Logs: Cloud Logging (structured JSON from the API).
- Backups: Neon PITR (phase 08 policy).
- Rollback: review and redeploy the previous compatible release tuple; repeat verification.

## 9. Local Container Run

```bash
docker run --rm -p 8080:8080 --network host \
  -e NODE_ENV=development \
  -e DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/course \
  -e AUTH_MODE=dev \
  core-ai-native-api:test
```

`--network host` (Linux) lets the container reach a local Postgres.

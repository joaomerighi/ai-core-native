# Deploy Guide — API on Cloud Run

- **Status:** Draft (2026-12-10)
- **Artifact:** `Dockerfile` (multi-stage, non-root runtime)
- **Target:** Cloud Run (API) + Neon (Postgres)
- **Not covered here:** Terraform (phase 08), CI/CD automation (phase 09), custom domain/TLS, WAF/rate limiting at the edge.

## 1. Prerequisites

- A Google Cloud project with billing.
- `gcloud` authenticated and `docker` installed.
- A Neon Postgres database and its connection string.
- A Clerk application (`CLERK_SECRET_KEY`) or another OIDC provider with a JWKS URL.

## 2. Build and Push the Image

```bash
PROJECT_ID=your-project
REGION=us-central1
REPO=core-ai-native
IMAGE=$REGION-docker.pkg.dev/$PROJECT_ID/$REPO/api:$(git rev-parse --short HEAD)

gcloud artifacts repositories create $REPO \
  --repository-format=docker --location=$REGION

gcloud auth configure-docker $REGION-docker.pkg.dev

docker build -t $IMAGE .
docker push $IMAGE
```

## 3. Migrate the Database

Run every migration in order against Neon **before** deploying the new API version:

```bash
for f in db/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"
done
```

Expand & Contract rule: deploy a compatible API version first, contract later.

## 4. Store the Secret

```bash
printf '%s' "$DATABASE_URL" | gcloud secrets create database-url --data-file=-
# later updates:
# printf '%s' "$DATABASE_URL" | gcloud secrets versions add database-url --data-file=-
```

## 5. Deploy

```bash
gcloud run deploy core-ai-native-api \
  --image $IMAGE \
  --region $REGION \
  --platform managed \
  --allow-unauthenticated \
  --port 8080 \
  --memory 512Mi --cpu 1 \
  --min-instances 0 --max-instances 4 \
  --set-env-vars AUTH_MODE=clerk \
  --set-secrets DATABASE_URL=database-url:latest,CLERK_SECRET_KEY=clerk-secret-key:latest
```

`--allow-unauthenticated` is required for the browser client; the application still enforces
bearer auth on `/v1/*`. Edge rate limiting is a phase 08/09 item.

## 6. Environment Variables

| Variable | Required | Secret | Example |
|---|---|---|---|
| `DATABASE_URL` | Yes | Yes | `postgres://user:pass@host/db?sslmode=require` |
| `AUTH_MODE` | Yes | No | `clerk` (production) · `jwks` (other OIDC) · `dev` (local only) |
| `CLERK_SECRET_KEY` | In `clerk` | Yes | `sk_live_****` (Secret Manager) |
| `JWKS_URL` | In `jwks` | No | `https://idp.example/.well-known/jwks.json` |
| `JWT_ISSUER` | In `jwks` | No | `https://idp.example` |
| `JWT_AUDIENCE` | In `jwks` | No | `core-ai-native` |
| `PORT` | No | No | Injected by Cloud Run (default 8080) |

## 7. Verify

```bash
SERVICE_URL=$(gcloud run services describe core-ai-native-api --region $REGION --format 'value(status.url)')
curl -s "$SERVICE_URL/healthz"
# {"status":"ok"}
```

## 8. Scaling and Operations

- Scale to zero for a free course; max 4 instances protects the database.
- Concurrency 80 (default) is fine for this I/O-bound API.
- Logs: Cloud Logging (structured JSON from the API).
- Backups: Neon PITR (phase 08 policy).
- Rollback: `gcloud run services update-traffic core-ai-native-api --to-revisions <REVISION>=100`.

## 9. Local Container Run

```bash
docker run --rm -p 8080:8080 --network host \
  -e NODE_ENV=development \
  -e DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/course \
  -e AUTH_MODE=dev \
  core-ai-native-api:test
```

`--network host` (Linux) lets the container reach a local Postgres.

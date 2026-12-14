#!/usr/bin/env bash
# Shifts 100% of Cloud Run traffic to a revision. Dry-run unless --execute.
# Usage: scripts/rollback.sh <service> <region> <revision> [--execute]
# --execute also requires ALLOW_CLOUD_CHANGES=1.
set -euo pipefail

service=${1:?service}
region=${2:?region}
revision=${3:?revision}
mode=${4:-}

[[ "$service" =~ ^[a-z][a-z0-9-]*$ ]] || { echo "Invalid service name" >&2; exit 2; }
[[ "$region" =~ ^[a-z]+-[a-z]+[0-9]+$ ]] || { echo "Invalid region" >&2; exit 2; }
[[ "$revision" =~ ^[a-z0-9]([-a-z0-9]*[a-z0-9])?$ ]] || { echo "Invalid revision" >&2; exit 2; }

cmd=(gcloud run services update-traffic "$service" --region "$region" --to-revisions "$revision=100")

if [[ "$mode" != "--execute" ]]; then
  printf 'DRY RUN:'
  printf ' %q' "${cmd[@]}"
  echo
  echo "Pass --execute (and ALLOW_CLOUD_CHANGES=1) to apply."
  exit 0
fi

[[ "${ALLOW_CLOUD_CHANGES:-}" == "1" ]] || {
  echo "Refusing: set ALLOW_CLOUD_CHANGES=1 to change production traffic." >&2
  exit 1
}
command -v gcloud >/dev/null || { echo "gcloud is required" >&2; exit 1; }
"${cmd[@]}"

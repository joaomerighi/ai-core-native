#!/usr/bin/env bash
# Pre-commit guard: scan staged files for secrets.
set -euo pipefail

staged=$(git diff --cached --name-only --diff-filter=ACM)
if [ -z "$staged" ]; then
  exit 0
fi

printf '%s\n' "$staged" | xargs -r ./node_modules/.bin/secretlint

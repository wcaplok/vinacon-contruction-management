#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export OWNER_URL="${OWNER_URL:-postgres://vinacon_owner:dev@localhost:5432/vinacon_test}"
export DATABASE_URL="${DATABASE_URL:-postgres://vinacon_api:dev@localhost:5432/vinacon_test}"
export RUN_JOBS=false
pnpm --filter @vinacon/api test
pnpm --filter @vinacon/app test

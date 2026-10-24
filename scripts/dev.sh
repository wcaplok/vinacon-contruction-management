#!/usr/bin/env bash
set -euo pipefail

pnpm --filter @vinacon/api dev &
api_pid=$!
pnpm --filter @vinacon/app start &
app_pid=$!

cleanup() {
  kill "$api_pid" "$app_pid" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

status=0
wait -n "$api_pid" "$app_pid" || status=$?
exit "$status"

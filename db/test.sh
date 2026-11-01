#!/usr/bin/env bash
# Chạy kiểm chứng CSDL trong MỘT phiên psql (test.sql và test_002.sql dùng chung bảng tạm). Cần chạy sau reset.sh trên cùng CSDL kiểm thử.
set -euo pipefail
cd "$(dirname "$0")"
OWNER_URL="${OWNER_URL:-postgres://vinacon_owner:dev@localhost:5432/vinacon_test}"
OWNER_USER="${OWNER_URL#postgres://}"
OWNER_USER="${OWNER_USER%%:*}"
DB="${OWNER_URL##*/}"
if command -v psql >/dev/null 2>&1; then
  out=$(cat test.sql test_002.sql | psql "$OWNER_URL" -v ON_ERROR_STOP=1 -q 2>&1)
else
  out=$(cat test.sql test_002.sql | docker compose exec -T db psql -U "$OWNER_USER" -d "$DB" -v ON_ERROR_STOP=1 -q 2>&1)
fi
echo "$out" | sed -n '/gồm 002/,$p'
if echo "$out" | grep -q "KHÔNG ĐẠT"; then echo "CÓ TÌNH HUỐNG KHÔNG ĐẠT"; exit 1; fi

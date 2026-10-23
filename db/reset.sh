#!/usr/bin/env bash
# Tạo lại CSDL dev: 001 → 002 → seed → comments, rồi tạo vai trò đăng nhập của API.
# Biến: OWNER_URL (chủ sở hữu, mặc định theo docker-compose), API_PASSWORD (mặc định dev)
set -euo pipefail
cd "$(dirname "$0")"
OWNER_URL="${OWNER_URL:-postgres://vinacon_owner:dev@localhost:5432/vinacon}"
ADMIN_URL="${OWNER_URL%/*}/postgres"
DB="${OWNER_URL##*/}"
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" -c "CREATE DATABASE $DB"
for f in migrations/001_schema.sql migrations/002_truoc_lap_trinh.sql seed.sql comments.sql; do
  echo "→ $f"; psql "$OWNER_URL" -v ON_ERROR_STOP=1 -q -o /dev/null -f "$f"
done
psql "$OWNER_URL" -v ON_ERROR_STOP=1 -q <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vinacon_api') THEN
    CREATE ROLE vinacon_api LOGIN PASSWORD '${API_PASSWORD:-dev}' IN ROLE vinacon_app;
  END IF;
END \$\$;
ALTER ROLE vinacon_api SET search_path = vinacon;
SQL
echo "Xong: CSDL $DB"

#!/usr/bin/env bash
# Tạo lại CSDL kiểm thử: 001 → 002 → migrations tăng dần → seed → comments; cuối cùng tạo vai trò đăng nhập API.
# Biến: OWNER_URL (chủ sở hữu, mặc định theo docker-compose), API_PASSWORD (mặc định dev)
set -euo pipefail
cd "$(dirname "$0")"
OWNER_URL="${OWNER_URL:-postgres://vinacon_owner:dev@localhost:5432/vinacon}"
ADMIN_URL="${OWNER_URL%/*}/postgres"
DB="${OWNER_URL##*/}"
OWNER_USER="${OWNER_URL#postgres://}"
OWNER_USER="${OWNER_USER%%:*}"
if [[ ! "$DB" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ ]]; then
  echo "Tên CSDL không hợp lệ trong OWNER_URL" >&2
  exit 2
fi

if command -v psql >/dev/null 2>&1; then
  psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" -c "CREATE DATABASE $DB"
  psql_owner() { psql "$OWNER_URL" -v ON_ERROR_STOP=1 -q "$@"; }
else
  docker compose exec -T db psql -U "$OWNER_USER" -d postgres -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" -c "CREATE DATABASE $DB"
  psql_owner() { docker compose exec -T db psql -U "$OWNER_USER" -d "$DB" -v ON_ERROR_STOP=1 -q "$@"; }
fi

for f in migrations/001_schema.sql migrations/002_truoc_lap_trinh.sql migrations/003_nguong_sap_den_han_theo_cong_viec.sql migrations/004_quan_ly_danh_muc_nghe.sql migrations/005_tong_quan_tien_do.sql migrations/006_quyen_doc_v_task_health.sql seed.sql comments.sql; do
  echo "→ $f"
  if command -v psql >/dev/null 2>&1; then
    psql_owner -o /dev/null -f "$f"
  else
    # Nhánh Docker: file nằm trong container tại /db (xem docker-compose.yml)
    psql_owner -o /dev/null -f "/db/$f"
  fi
done
psql_owner <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vinacon_api') THEN
    CREATE ROLE vinacon_api LOGIN PASSWORD '${API_PASSWORD:-dev}' IN ROLE vinacon_app;
  END IF;
END \$\$;
ALTER ROLE vinacon_api SET search_path = vinacon;
SQL
echo "Xong: CSDL $DB"

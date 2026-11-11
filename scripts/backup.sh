#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?Cần cấu hình DATABASE_URL cho cơ sở dữ liệu cần sao lưu}"
: "${STORAGE_DIR:?Cần cấu hình STORAGE_DIR cho thư mục ảnh}"

BACKUP_DIR="${BACKUP_DIR:-./backup}"
if [[ ! -d "$STORAGE_DIR" ]]; then
  printf 'Không tìm thấy thư mục ảnh: %s\n' "$STORAGE_DIR" >&2
  exit 1
fi

storage_path="$(cd "$STORAGE_DIR" && pwd -P)"
mkdir -p "$BACKUP_DIR"
backup_path="$(cd "$BACKUP_DIR" && pwd -P)"
if [[ "$backup_path" == / || "$backup_path" == "$storage_path" || "$backup_path" == "$storage_path"/* ]]; then
  printf 'BACKUP_DIR phải là thư mục riêng, không nằm trong STORAGE_DIR.\n' >&2
  exit 1
fi

date_key="$(date +%Y%m%d)"
destination="$backup_path/$date_key"
staging="$(mktemp -d "$backup_path/.backup-$date_key.XXXXXX")"
previous=""

cleanup() {
  if [[ -n "$staging" && -d "$staging" ]]; then
    rm -rf -- "$staging"
  fi
  if [[ -n "$previous" && -d "$previous" && ! -e "$destination" ]]; then
    mv -- "$previous" "$destination"
  fi
}
trap cleanup EXIT

pg_dump --format=custom --file="$staging/database.dump" "$DATABASE_URL"
tar --create --file="$staging/storage.tar" --directory="$storage_path" .
printf 'created_at=%s\nstorage_dir=%s\n' "$(date --iso-8601=seconds)" "$storage_path" > "$staging/manifest.txt"

if [[ -e "$destination" ]]; then
  previous="$backup_path/.previous-$date_key-$$"
  mv -- "$destination" "$previous"
fi
mv -- "$staging" "$destination"
staging=""
if [[ -n "$previous" ]]; then
  rm -rf -- "$previous"
  previous=""
fi

mapfile -t expired_backups < <(
  find "$backup_path" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended \
    -regex '.*/[0-9]{8}' -printf '%f\n' | LC_ALL=C sort -r | tail -n +31
)
for expired_backup in "${expired_backups[@]}"; do
  rm -rf -- "$backup_path/$expired_backup"
done

printf 'Đã sao lưu CSDL và ảnh vào %s\n' "$destination"

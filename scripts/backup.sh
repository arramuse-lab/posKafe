#!/usr/bin/env bash
set -euo pipefail

# Omon Omon POS — Skrip Backup Harian Database & Lampiran Privat
# Penggunaan: DB_MIGRATE_PASSWORD="..." ./scripts/backup.sh [output_dir]

OUT_DIR="${1:-./backups}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_NAME="${DB_NAME:-omon_omon_dev}"
DB_USER="${DB_MIGRATE_USER:-omon_migrator}"
STORAGE_DIR="${STORAGE_DIR:-./storage/private}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "$OUT_DIR"

echo "[backup] Membuat dump konsisten MySQL ($DB_NAME)..."
mysqldump \
  --single-transaction \
  --routines \
  --triggers \
  --hex-blob \
  -h "$DB_HOST" \
  -P "$DB_PORT" \
  -u "$DB_USER" \
  -p"${DB_MIGRATE_PASSWORD:?DB_MIGRATE_PASSWORD wajib diisi}" \
  "$DB_NAME" | gzip > "${OUT_DIR}/${DB_NAME}_${STAMP}.sql.gz"

echo "[backup] Mengarsipkan direktori lampiran privat ($STORAGE_DIR)..."
tar -czf "${OUT_DIR}/storage_${STAMP}.tar.gz" -C "$STORAGE_DIR" .

echo "[backup] Selesai:"
ls -lh "${OUT_DIR}/${DB_NAME}_${STAMP}.sql.gz" "${OUT_DIR}/storage_${STAMP}.tar.gz"

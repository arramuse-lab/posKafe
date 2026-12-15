#!/usr/bin/env bash
set -euo pipefail

# Omon Omon POS — Uji Pemulihan Backup ke Database Verifikasi Terpisah
# Penggunaan: DB_MIGRATE_PASSWORD="..." ./scripts/restore-verify.sh backups/omon_omon_dev_XXXX.sql.gz

DUMP_GZ="${1:?Sertakan path file .sql.gz yang akan diuji pemulihannya}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_USER="${DB_MIGRATE_USER:-omon_migrator}"
VERIFY_DB="${VERIFY_DB:-omon_omon_restore_verify}"

echo "[restore-verify] Menyiapkan database verifikasi ${VERIFY_DB}..."
mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" -p"${DB_MIGRATE_PASSWORD:?DB_MIGRATE_PASSWORD wajib diisi}" \
  -e "DROP DATABASE IF EXISTS \`${VERIFY_DB}\`; CREATE DATABASE \`${VERIFY_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"

echo "[restore-verify] Memulihkan dump ${DUMP_GZ}..."
gunzip -c "$DUMP_GZ" | mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" -p"$DB_MIGRATE_PASSWORD" "$VERIFY_DB"

echo "[restore-verify] Memeriksa keseimbangan seluruh jurnal POSTED pada hasil restore:"
mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" -p"$DB_MIGRATE_PASSWORD" "$VERIFY_DB" \
  -e "SELECT COUNT(DISTINCT je.id) AS total_jurnal, COALESCE(SUM(jl.debit),0) AS total_debit, COALESCE(SUM(jl.credit),0) AS total_credit, COALESCE(SUM(jl.debit)-SUM(jl.credit),0) AS selisih FROM journal_entries je JOIN journal_lines jl ON jl.journal_entry_id = je.id WHERE je.status='POSTED';"

echo "[restore-verify] Selesai. Hapus database uji bila tidak diperlukan: DROP DATABASE ${VERIFY_DB};"

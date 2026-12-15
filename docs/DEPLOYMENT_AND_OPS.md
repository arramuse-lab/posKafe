# Panduan Deployment Lokal, Produksi (cPanel / VPS), Backup, Restore & Rollback

## 1. Persyaratan Sistem
- **Node.js**: v22 LTS (atau versi LTS aktif yang didukung)
- **Database**: MySQL 8.4 (InnoDB, `utf8mb4`, mode strict, zona waktu `+00:00` UTC)
- **HTTPS**: Wajib di produksi (TLS 1.2/1.3, `COOKIE_SECURE=true`, `TRUST_PROXY=true` di belakang reverse proxy)
- **Tanpa ketergantungan wajib Redis / antrean eksternal**: SSE dapur dan outbox berjalan langsung di satu proses aplikasi Node.js + MySQL.

## 2. Menjalankan Secara Lokal (Pengembangan)
```bash
# 1. Jalankan MySQL 8.4 dengan mode strict & pemisahan user migrator/aplikasi
docker compose up -d

# 2. Salin konfigurasi contoh & isi kata sandi lokal
cp .env.example .env

# 3. Pasang dependensi (menggunakan package-lock.json)
npm install

# 4. Jalankan migrasi berversi & seed master (aman dijalankan ulang)
npm run db:migrate
npm run db:seed:master

# 5. (Opsional — hanya untuk lingkungan demo/pengembangan, JANGAN di produksi)
npm run db:seed:demo

# 6. Jalankan server API + Vite dev server bersamaan
npm run dev
```
Untuk mode **satu domain terpadu** (API + bundel frontend pada satu port):
```bash
npm run build
npm start
# Aplikasi & API /api/v1 aktif di http://127.0.0.1:3001
```

## 3. Opsi Deployment Produksi

### Opsi A: cPanel (Jika Fasilitas Memenuhi)
Prasyarat wajib cPanel:
1. Modul **Setup Node.js App** (Phusion Passenger) mendukung **Node.js 22 LTS**.
2. Server database **MySQL 8.4** (atau minimal 8.0.16+ dengan `CHECK` constraint & generated columns aktif) beserta akses membuat dua akun database terpisah (`omon_migrator` untuk migrasi DDL, `omon_app` untuk runtime DML tanpa hak `DROP`/`ALTER`).
3. Sertifikat **SSL/HTTPS aktif** (AutoSSL / Let's Encrypt) untuk domain tunggal (mis. `pos.omonomon.id`).
4. Direktori privat di luar `public_html` (mis. `/home/<user>/omon_private_storage`) untuk `STORAGE_DIR` (unggah bukti/logo) dan file `.env`.

Langkah singkat cPanel:
1. Unggah kode sumber atau tarik via Git ke `/home/<user>/omon-omon-pos` (di luar `public_html`).
2. Jalankan `npm ci && npm run build` melalui terminal cPanel.
3. Buat `.env` produksi (`NODE_ENV=production`, `COOKIE_SECURE=true`, `TRUST_PROXY=true`, `APP_ORIGIN=https://pos.omonomon.id`, `STORAGE_DIR=/home/<user>/omon_private_storage`).
4. Jalankan `npm run db:migrate && npm run db:seed:master` (JANGAN menjalankan `db:seed:demo` di produksi!).
5. Arahkan **Setup Node.js App** pada domain `pos.omonomon.id` ke entrypoint `server/dist/index.js`.
6. **Catatan keterbatasan cPanel**: Jika cPanel tidak menyediakan MySQL 8.4, tidak mengizinkan `CREATE TRIGGER` (`log_bin_trust_function_creators`), atau Passenger memutus koneksi SSE (`EventSource`) lebih cepat dari 30 detik, layar dapur tetap berjalan aman via polling cadangan 4 detik; namun sangat disarankan menggunakan **Opsi B (VPS Linux + Nginx + systemd/Docker)** untuk stabilitas SSE dan MySQL 8.4 penuh.

### Opsi B: VPS Linux (Ubuntu 24.04 + Nginx + MySQL 8.4 + systemd) — Direkomendasikan
1. Jalankan MySQL 8.4 dengan konfigurasi strict (`sql_mode=STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION`, `default-time-zone=+00:00`).
2. Konfigurasikan Nginx dengan HTTPS (Certbot) sebagai reverse proxy ke `http://127.0.0.1:3001` dengan `proxy_buffering off;` pada lokasi `/api/v1/kitchen/stream` agar SSE mengalir real-time tanpa buffer.
3. Jalankan aplikasi Node.js melalui layanan `systemd` dengan user non-root dan `STORAGE_DIR` berizin `0700`.

## 4. Jadwal Backup, Retensi & Uji Pemulihan
Backup wajib mencakup **database MySQL** dan **direktori lampiran privat (`STORAGE_DIR`)**.

```bash
# Contoh skrip backup harian terenkripsi (cron pukul 02:00 WIB)
STAMP=$(date +%Y%m%d_%H%M%S)
mkdir -p /var/backups/omon-omon
mysqldump --single-transaction --routines --triggers --hex-blob \
  -h 127.0.0.1 -u omon_migrator -p"$DB_MIGRATE_PASSWORD" omon_omon_prod \
  | gzip > /var/backups/omon-omon/db_${STAMP}.sql.gz
tar -czf /var/backups/omon-omon/storage_${STAMP}.tar.gz -C /home/omon/private_storage .
```
- **Retensi**: Harian disimpan 14 hari, mingguan 8 minggu, bulanan 12 bulan (disimpan juga salinan offsite terenkripsi).
- **Uji Pemulihan Rutin**: Setiap bulan, pulihkan dump terbaru ke database terpisah (`omon_omon_restore_check`) dan cocokkan total debit/kredit seluruh akun `journal_lines` serta nilai persediaan `inventory_balances` terhadap laporan produksi.

## 5. Prosedur Rollback Rilis Tanpa Menghapus Data Transaksi
1. **Prinsip Migrasi**: Seluruh migrasi (`db/migrations/*.sql`) bersifat aditif (expand-and-contract). Hindari `DROP COLUMN` / `DROP TABLE` dalam rilis yang sama dengan perubahan kode.
2. Sebelum menerapkan rilis baru:
   - Ambil snapshot backup database (`mysqldump --single-transaction`) dan simpan tag rilis lama (`git tag release-vX.Y.Z`).
3. Jika rilis baru mengalami kendala:
   - Hentikan proses aplikasi rilis baru (`systemctl stop omon-pos`).
   - Kembalikan kode & bundel build ke tag rilis sebelumnya (`git checkout release-vX.Y.Z && npm ci && npm run build`).
   - **JANGAN menghapus atau membalik tabel transaksi** — data transaksi yang sudah sah tetap utuh di MySQL.
   - Nyalakan kembali layanan (`systemctl start omon-pos`) dan periksa `/api/v1/health` serta rekonsiliasi neraca saldo.

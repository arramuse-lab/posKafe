# Omon Omon POS

Aplikasi web Point of Sale restoran, persediaan berbasis resep perpetual (Moving Weighted Average / WAC), layar dapur real-time (SSE + polling cadangan), pembayaran tunai & QRIS simulasi, serta akuntansi pembukuan berpasangan (IDR, `Asia/Jakarta` WIB) yang dapat ditelusuri dari neraca hingga bukti transaksi.

## Pratinjau Online (GitHub Pages)
- **URL Live**: https://arramuse-lab.github.io/posKafe/
- **Mode**: **Demo Statis In-Browser** (`VITE_DEMO_STATIC=true`, dibangun otomatis melalui [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml)). Karena GitHub Pages hanya melayani berkas statis tanpa runtime Node.js/MySQL, versi online menjalankan mesin resep WAC, dapur, dan pembukuan berpasangan di browser (`localStorage`) dengan data awal skenario Bagian 11 serta tombol **Reset Demo Bagian 11**.
- **Akun Demo**: `pemilik`, `kasir1`, `dapur1`, `gudang1`, `manajer`, `keuangan1`, `admin` — Kata sandi: `OmonPassword123!`.
- **Produksi Nyata**: Gunakan server Node.js 22 + MySQL 8.4 melalui `npm run build && npm start` (lihat [`docs/DEPLOYMENT_AND_OPS.md`](docs/DEPLOYMENT_AND_OPS.md)).

## Ringkasan Modul
- **Autentikasi, Karyawan & RBAC**: Sesi sisi server (`HttpOnly` cookie), proteksi CSRF, Argon2id, pembatasan percobaan login, 7 peran & 51 izin granular, pengaturan aktivasi/nonaktif akun (`pemilik`, `kasir1`, `dapur1`, `gudang1`, `manajer`, `keuangan1`, `admin`, dan pengguna baru) dengan pencabutan sesi instan dan proteksi anti-lockout, **Profile User Editor** (detail karyawan, jabatan, jadwal sif, kontak, multi-peran, uraian tugas, reset sandi), profil mandiri karyawan, serta pemisahan tugas (maker-checker) untuk persetujuan.
- **Tampilan Liquid Glass (Gaya FlashSEO)**: Antarmuka transparan **Liquid Glass (iOS Clear)** sebagai bawaan ditambah 3 preset siap pakai (**Default White**, **Flat Box**, **Midnight Glass**), kontrol posisi sidebar Kiri/Kanan, mode tanpa garis tepi (*Borderless*), slider sudut/opasitas/blur, serta kustomisasi palet warna.
- **Kasir & Sif**: Buka sif tanpa jurnal modal ganda, pesanan makan di tempat (maks 1 pesanan aktif per meja) & bungkus, pengiriman ke dapur dengan reservasi stok terkunci, penyerahan parsial/penuh, pembayaran tunai/QRIS/gabungan, struk termal 58/80mm + cetak ulang bertanda `SALINAN`, hitung fisik blind count & tutup sif.
- **Dapur (KDS)**: Streaming real-time Server-Sent Events (`/api/v1/kitchen/stream`) + polling cadangan 4 detik, penanda pesanan tambahan vs cetak ulang tiket.
- **Gudang & Persediaan**: Saldo fisik, reservasi dapur, tersedia, harga rata-rata tertimbang bergerak (WAC), kartu stok permanen, stok opname dengan pemeriksaan mutasi setelah waktu potong, dan bahan rusak berizin.
- **Keuangan & Akuntansi**: Pembelian + penerimaan barang, beban operasional/aset, pelunasan utang teralokasi, transaksi kas/bank/modal, pencairan QRIS multi/parsial, impor & pencocokan mutasi bank, satu layanan pembukuan pusat (`postEvent`), jurnal umum, jurnal pembalik, buku besar, neraca saldo, laba rugi, neraca, arus kas langsung, rekonsiliasi otomatis 6 buku pembantu, penguncian periode, serta ekspor **PDF A4** dan **Excel (.xlsx)** bernilai numerik.

## Perintah Utama
```bash
docker compose up -d          # Jalankan MySQL 8.4 (mode strict, utf8mb4, UTC)
cp .env.example .env          # Siapkan konfigurasi lokal
npm install                   # Pasang dependensi (lockfile tersedia)
npm run db:migrate            # Jalankan migrasi berversi
npm run db:seed:master        # Seed bagan akun, peran, izin, satuan, meja, kasir
npm run db:seed:demo          # (Opsional) Jalankan skenario demo Bagian 11 via layanan domain
npm run dev                   # Jalankan server API (3001) + Vite client (5173)
npm run build && npm start    # Build produksi & jalankan satu domain terpadu di port 3001
npm run build:pages           # Build bundel statis GitHub Pages (/posKafe/, Mode Demo)
npm run lint                  # ESLint server & client
npm run typecheck             # Pemeriksaan tipe TypeScript server & client
npm test                      # Unit test + integrasi MySQL (Bagian 11 & 22 kasus Bagian 12)
npm run test:e2e              # Pengujian browser penuh dengan Playwright
```

## Dokumentasi Lengkap
- [`DESIGN.md`](DESIGN.md) — Identitas visual Omon Omon & token kontras WCAG 2.2
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Rencana implementasi, asumsi, ERD Mermaid, alur transaksi & urutan penguncian
- [`docs/DATA_DICTIONARY.md`](docs/DATA_DICTIONARY.md) — Kamus data 49 tabel relasional MySQL 8.4
- [`docs/OPENAPI.yaml`](docs/OPENAPI.yaml) — Spesifikasi OpenAPI 3.1 untuk `/api/v1`
- [`docs/QRIS_INTEGRATION.md`](docs/QRIS_INTEGRATION.md) — Konfigurasi QRIS simulasi vs produksi, idempotensi & investigasi pembayaran tertunda
- [`docs/USER_MANUAL.md`](docs/USER_MANUAL.md) — Panduan operasional Kasir, Dapur, Gudang, Manajer, Keuangan & Pemilik
- [`docs/DEPLOYMENT_AND_OPS.md`](docs/DEPLOYMENT_AND_OPS.md) — Deployment lokal/cPanel/VPS, HTTPS, backup, restore & rollback tanpa hapus data

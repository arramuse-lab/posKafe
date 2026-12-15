# Integrasi QRIS Simulasi vs Produksi, Idempotensi & Investigasi Pembayaran Tertunda

## 1. Perbedaan Konfigurasi Simulasi dan Produksi

| Aspek | Lingkungan Pengembangan & Pengujian (Simulasi) | Lingkungan Produksi (Uang Nyata) |
|---|---|---|
| `QRIS_PROVIDER` | `simulated` | Penyedia resmi pilihan pemilik (mis. Midtrans, Xendit, BI-SNAP / bank mitra) |
| `QRIS_PRODUCTION_ENABLED` | `false` (diblokir keras di adapter) | `true` setelah izin aktivasi tertulis pemilik & verifikasi sandbox penyedia |
| `QRIS_WEBHOOK_SECRET` | Kunci lokal non-rahasia di `.env` | Rahasia webhook produksi dari dashboard penyedia (rotasi berkala) |
| Dana & Pencairan | Tidak ada transaksi uang nyata; webhook dapat disimulasikan melalui `/api/v1/payments/simulate-qris-webhook` | Dana nyata masuk rekening bank merchant; biaya MDR sesuai tarif resmi penyedia |
| Validasi Webhook | HMAC-SHA256 (`X-QRIS-Signature`), `merchant_id`, `merchant_ref`, `amount`, `currency=IDR`, `provider_ref` | Sesuai spesifikasi kriptografi penyedia (HMAC / RSA-SHA256 + timestamp replay window + IP allowlist) |

## 2. Status Pembayaran QRIS yang Diizinkan

1. `PENDING` (Menunggu) — Kode QR telah diterbitkan. Nominal ditahan (`pending_hold_total`) dari sisa tagihan agar kasir tidak menagih ganda. **Belum membuat jurnal akuntansi.**
2. `SUCCEEDED` (Berhasil) — Terkonfirmasi via webhook HMAC sah atau verifikasi bukti merchant unik oleh petugas berwenang. Membukukan jurnal **D 1104 Piutang QRIS / K 1103 Piutang Pelanggan**.
3. `FAILED` (Gagal) — Ditolak penyedia. Penahanan dilepas; kasir dapat mencoba metode lain.
4. `EXPIRED` (Kedaluwarsa) — Batas waktu QR habis. Wajib cek status ke penyedia sebelum mencoba ulang.
5. `NEEDS_VERIFICATION` (Perlu Verifikasi) — Terjadi ketidaksinkronan status (mis. notifikasi terlambat atau jaringan putus). Pesanan tidak boleh ditutup sebelum status dipastikan.

## 3. Mekanisme Idempotensi & Penanganan Anomali Webhook

- **Idempotensi API (`Idempotency-Key`)**: Setiap operasi mutasi (`POST /orders/:id/payments`, `/fulfillments`, `/qris/settlements`, dll.) mengklaim baris terkunci pada `idempotency_keys(actor_scope, operation, request_key)` beserta `payload_hash`.
  - Pengulangan dengan kunci & isi sama → mengembalikan hasil lama tanpa duplikasi stok/jurnal/pembayaran.
  - Pengulangan dengan kunci sama namun isi berbeda → ditolak **HTTP 409 `IDEMPOTENCY_CONFLICT`**.
- **Deduplikasi Webhook**: Tabel `payment_notifications` mempunyai kunci unik `(provider, external_event_id)`. Pengiriman ulang event yang sama dicatat sebagai `DUPLICATE_IGNORED`.
- **Notifikasi Terlambat / Tidak Berurutan**: Jika notifikasi `SUCCEEDED` tiba setelah pesanan sudah ditutup, dibayar tunai, atau pembayaran sudah `EXPIRED`, sistem **tidak pernah** membukukan pembayaran ganda secara otomatis — notifikasi dicatat ke `payment_notifications` dengan `processing_status = 'QUEUED_RECONCILIATION'` untuk investigasi tim Keuangan.

## 4. Prosedur Investigasi Pembayaran QRIS Tertunda

1. Jangan pernah menandai lunas hanya berdasarkan tangkapan layar aplikasi e-wallet/m-banking pelanggan.
2. Periksa mutasi/dashboard merchant penyedia QRIS resmi dengan mencocokkan `merchant_ref`, nominal tepat, dan waktu WIB.
3. Jika transaksi **tercatat berhasil** di dashboard merchant dan pesanan masih terbuka:
   - Petugas berwenang (`payments.verify`) melakukan verifikasi melalui `POST /api/v1/payments/:id/verify` dengan memasukkan `provider_ref` unik dari bukti merchant dan melampirkan berkas bukti (`evidence_file_id`).
4. Jika transaksi **tercatat berhasil terlambat** sementara pelanggan sudah terlanjur membayar tunai (double pay):
   - Buka menu **Keuangan → QRIS & Pencairan** (tab notifikasi rekonsiliasi), konfirmasi dana masuk ke bank melalui mutasi bank, lalu proses pengembalian dana kepada pelanggan sesuai SOP refund dengan bukti transfer & persetujuan maker-checker.
5. Jika transaksi **tidak ditemukan / gagal** di dashboard merchant:
   - Tandai pembayaran sebagai `FAILED` atau `EXPIRED` agar penahanan tagihan dilepas dan kasir dapat menerima pembayaran ulang.

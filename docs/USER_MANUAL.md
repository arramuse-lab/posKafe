# Panduan Operasional Per Peran — Omon Omon POS

## Akun Contoh Fiktif (Pengembangan & Demo)
Seluruh akun contoh memakai kata sandi bawaan pengembangan: `OmonPassword123!` (WAJIB diganti sebelum produksi).

| Username | Peran | Lingkup Layar Utama |
|---|---|---|
| `pemilik` | Pemilik | Dashboard Pemilik, seluruh laporan, persetujuan, penguncian & pembukaan periode, pengaturan |
| `admin` | Administrator | Pengaturan restoran, manajemen pengguna, peran, meja & perangkat kasir |
| `manajer` | Manajer | Menu, harga, resep berversi, persetujuan diskon/batal/refund/selisih kas & stok |
| `kasir1`, `kasir2` | Kasir | Buka/tutup sif, pesanan, kirim dapur, konfirmasi tersaji, bayar tunai/QRIS, struk & cetak ulang |
| `dapur1` | Dapur | Layar Dapur real-time (SSE + polling cadangan), Mulai Masak, Siap Saji, Cetak Ulang Tiket |
| `gudang1` | Gudang & Pembelian | Saldo bahan, kartu stok, faktur pembelian & terima barang, stok opname, bahan rusak |
| `keuangan1` | Keuangan | Beban, pelunasan utang, pencairan QRIS, mutasi bank, jurnal, buku besar, neraca, tutup periode |

---

## 1. Panduan Kasir
### A. Buka Sif
1. Masuk sebagai kasir (`kasir1`) lalu buka menu **Kasir & Pesanan**.
2. Klik **Buka Sif**, pilih perangkat laci (mis. `KASIR-01`), hitung uang tunai fisik di laci, masukkan nominal, lalu klik **Buka Sif Sekarang**.
3. Membuka sif mencatat saldo awal kasir tanpa membuat jurnal penjualan/modal ganda.

### B. Transaksi Normal (Makan di Tempat & Bungkus)
1. Pilih layanan **Makan di Tempat** (lalu pilih meja kosong) atau **Bungkus**.
2. Cari dan klik menu di panel kiri (sisa porsi tersedia terhitung otomatis dari bahan pembatas). Tambahkan catatan khusus bila perlu.
3. Klik **Kirim ke Dapur** — sistem mengunci saldo bahan dan membuat reservasi stok. Jika ada bahan kurang, sistem menampilkan kekurangan tepat per bahan dan menolak pengiriman agar stok tidak negatif.
4. Setelah dapur menyelesaikan masakan, klik **Konfirmasi Tersaji** — stok berkurang otomatis, HPP dihitung berdasarkan WAC, dan tagihan terbentuk.
5. Klik **Bayar Tagihan**:
   - **Tunai**: masukkan uang diterima (tersedia tombol nominal cepat); kembalian dihitung otomatis.
   - **QRIS**: tampilkan kode QR dan tunggu konfirmasi webhook/verifikasi merchant (jangan andalkan layar pelanggan).
   - **Gabungan / Parsial**: masukkan nominal sebagian pada metode pertama, lalu lanjutkan sisanya pada metode kedua.
6. Setelah sisa tagihan `Rp0`, klik **Tutup Pesanan & Terbitkan Struk**. Jika printer gagal, gunakan **Cetak Ulang (Tanda SALINAN)** — tidak pernah membuat transaksi ganda.

### C. Tutup Sif
1. Pastikan seluruh pesanan pada sif sudah selesai (atau catat berita acara serah terima tagihan) dan tidak ada QRIS berstatus `MENUNGGU`.
2. Klik **Tutup Sif**, hitung seluruh uang fisik di laci terlebih dahulu (QRIS tidak masuk laci), lalu simpan hitungan.
3. Sistem menampilkan kas seharusnya dan selisih fisik. Bila ada selisih, sistem membuat permintaan persetujuan otomatis kepada Manajer/Pemilik. Setelah disetujui (atau selisih Rp0), klik **Kunci & Tutup Sif**.

## 2. Panduan Dapur
1. Buka **Layar Dapur (KDS)** pada tablet dapur. Indikator hijau `Real-time SSE Aktif` menandakan tiket masuk otomatis (dengan cadangan polling 4 detik bila koneksi sempat putus).
2. Perhatikan label `PESANAN TAMBAHAN` (pesanan baru untuk meja yang sama) vs `CETAK ULANG` (salinan tiket lama).
3. Klik **Mulai Masak** saat mulai mengolah, lalu **Siap Saji** saat hidangan siap diantar.
4. Dapur tidak memiliki akses ke laporan pendapatan, HPP, atau margin (dibatasi di server).

## 3. Panduan Gudang & Pembelian
1. **Pembelian**: Masuk ke **Keuangan → Pembelian → Catat Pembelian**, masukkan pemasok, nomor faktur unik pemasok, bahan, satuan beli (otomatis dikonversi ke satuan dasar), harga, dan pembayaran langsung bila ada. Setelah diposting, saldo fisik, WAC, dan akun `1105`/`2101` langsung diperbarui.
2. **Kartu Stok**: Buka **Gudang & Stok → Kartu Stok / Mutasi** untuk menelusuri setiap penerimaan, pemakaian resep, dan penyesuaian beserta tautan ke jurnal.
3. **Stok Opname**: Klik **Buat Stok Opname**, masukkan kuantitas fisik per bahan. Sistem menyimpan waktu potong dan versi saldo lalu mengirimkannya ke **Persetujuan**. Jika ada transaksi masuk setelah waktu potong, sistem menahan posting hingga selisih diperiksa ulang.

## 4. Panduan Manajer
1. Kelola master menu, harga, dan versi resep aktif di **Menu & Resep**. Perubahan harga/resep baru tidak mengubah transaksi lama.
2. Tinjau antrean **Persetujuan & Audit** untuk menyetujui/menolak diskon, pembatalan, bahan rusak, refund, dan selisih kas/stok yang diajukan staf lain (sistem menolak persetujuan terhadap permintaan sendiri).

## 5. Panduan Keuangan & Pemilik
1. **Dashboard Pemilik**: Pantau perbedaan **Penjualan Bersih (Omzet Akrual)** vs **Uang Diterima Periode Ini**, HPP, laba kotor, kas, bank, piutang QRIS, utang jatuh tempo, dan stok minimum.
2. **Penelusuran (Drilldown)**: Buka **Keuangan → Neraca**, klik **Persediaan bahan (1105)** untuk langsung masuk ke **Kartu Stok** dan temukan faktur pembelian / penyerahan yang membentuk saldo; klik akun lain untuk langsung membuka **Buku Besar** dan **Jurnal Umum**.
3. **Pencairan QRIS & Pelunasan Utang**: Cocokkan pencairan dana QRIS bruto, biaya MDR, dan neto masuk bank pada tab **QRIS & Pencairan**; lunasi utang pemasok/beban per dokumen pada tab **Utang & Umur**.
4. **Ekspor & Tutup Periode**: Unduh laporan dalam format **PDF A4** atau **Excel (.xlsx)** dengan nominal sebagai angka asli. Sebelum mengunci periode di tab **Rekonsiliasi & Periode**, pastikan seluruh 6 buku pembantu (`1103`, `1104`, `1105`, `2101`, `2102`, `2104`), Neraca Saldo, dan Neraca menunjukkan selisih **Rp0**.

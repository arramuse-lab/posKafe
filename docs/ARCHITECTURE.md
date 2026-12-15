# Arsitektur, Rencana Implementasi, ERD, dan Peta Alur Transaksi — Omon Omon POS

## 1. Rencana Implementasi & Asumsi Versi Pertama

1. **Lingkup Operasional**: Satu restoran (**Restoran Omon Omon**), satu badan usaha, satu gudang bahan, multi-meja, multi-kasir, multi-sif (lintas tengah malam ditelusuri dengan `shift_id` dan `business_date` lokal `Asia/Jakarta`).
2. **Standar Keuangan & Persediaan**:
   - Mata uang: `IDR` (`DECIMAL(19,0)`), tampilan `Rp25.000`, tanggal `DD/MM/YYYY`, penyimpanan waktu UTC (`DATETIME(6)`).
   - Basis akrual, pembukuan berpasangan (double-entry), persediaan perpetual dengan metode **Harga Rata-Rata Tertimbang Bergerak (Moving Weighted Average / WAC)**.
   - HPP pada versi pertama hanya mencakup bahan langsung (direct ingredients) sesuai resep aktif saat pengiriman ke dapur.
   - Pajak (`tax_enabled=0`), biaya layanan (`service_enabled=0`), dan diskon default nol; aktivasi pajak/layanan memerlukan konfigurasi kebijakan yang disetujui.
   - Pelanggan membayar setelah makanan diserahkan (tunai, QRIS, atau gabungan keduanya).
   - Penutupan periode bulanan berupa penguncian periode (tanpa jurnal penutup nominal otomatis); laba tahun berjalan & saldo laba tahun sebelumnya dihitung dari jurnal `POSTED` tanpa penghitungan ganda.
3. **Pemisahan Lingkungan & QRIS**:
   - Pengembangan (`omon_omon_dev`) dan pengujian (`omon_omon_test`) memakai penyedia QRIS simulasi (`simulated`).
   - Tidak ada transaksi keuangan nyata selama pengembangan/pengujian. Aktivasi produksi memerlukan penyedia resmi, kredensial terenkripsi, dan `QRIS_PRODUCTION_ENABLED=true`.
4. **Arsitektur Server Modular**:
   - Satu aplikasi Express + TypeScript (`/api/v1`) yang juga melayani bundel frontend React/Vite dalam satu domain produksi.
   - Semua modul operasional memanggil **satu layanan pembukuan tunggal** (`AccountingService.postEvent`) di dalam transaksi MySQL yang sama dengan penguncian baris (`SELECT ... FOR UPDATE`).

## 2. Diagram Entitas Relasional (ERD)

```mermaid
erDiagram
    users ||--o{ user_roles : holds
    roles ||--o{ user_roles : assigned
    roles ||--o{ role_permissions : grants
    permissions ||--o{ role_permissions : defined
    users ||--o{ sessions : authenticates
    users ||--o{ shifts : operates
    registers ||--o{ shifts : opens
    accounts ||--o{ registers : drawer_account

    units ||--o{ ingredients : base_unit
    ingredients ||--o{ ingredient_units : purchase_units
    ingredients ||--|| inventory_balances : fast_balance
    ingredients ||--o{ stock_movements : ledger
    menu_categories ||--o{ menu_items : groups
    menu_items ||--o{ recipe_versions : versioned
    recipe_versions ||--o{ recipe_lines : uses
    ingredients ||--o{ recipe_lines : ingredient

    shifts ||--o{ orders : hosts
    dining_tables ||--o{ orders : seated_at
    orders ||--o{ order_items : contains
    order_items ||--o{ stock_reservations : reserves
    orders ||--o{ kitchen_tickets : dispatches
    kitchen_tickets ||--o{ kitchen_ticket_items : lines
    orders ||--o{ fulfillments : serves
    fulfillments ||--o{ fulfillment_items : served_lines
    fulfillment_items ||--o{ ingredient_usages : consumes
    stock_movements ||--o{ ingredient_usages : traces

    orders ||--o{ payments : collects
    payments ||--o{ payment_notifications : webhooks
    qris_settlements ||--o{ qris_settlement_items : allocates
    payments ||--o{ qris_settlement_items : settled_by
    orders ||--o| receipts : issues
    orders ||--o{ refunds : refunds
    refunds ||--o{ refund_items : items

    suppliers ||--o{ purchases : invoices
    purchases ||--o{ purchase_items : receives
    accounts ||--o{ expenses : categorizes
    purchases ||--o{ payable_payments : paid_by
    expenses ||--o{ payable_payments : paid_by
    bank_statement_lines ||--o{ bank_matches : reconciled_with

    accounting_periods ||--o{ journal_entries : contains
    business_events ||--|| journal_entries : posts
    journal_entries ||--o{ journal_lines : lines
    accounts ||--o{ journal_lines : ledger
    journal_lines ||--o{ bank_matches : matched_to
```

## 3. Peta Alur Transaksi (Sekali Input, Konsisten Menyeluruh)

```mermaid
flowchart LR
    A["Pembelian Bahan<br/>(Faktur + Terima Barang)"] -->|"D 1105 Persediaan<br/>K 1101/1102 & 2101"| INV["Kartu Stok & WAC<br/>(inventory_balances + stock_movements)"]
    B["Kasir: Buat Pesanan & Kirim Dapur"] -->|"Kunci saldo bahan<br/>Buat stock_reservations"| KDS["Dapur (SSE + Polling)<br/>ANTRE → DIPROSES → SIAP"]
    KDS --> C["Konfirmasi Penyerahan<br/>(Fulfillment)"]
    C -->|"Konsumsi reservasi & stok<br/>D 1103 Piutang, D 5101 HPP<br/>K 4101 Penjualan, K 1105 Persediaan"| JE["Mesin Pembukuan Tunggal<br/>(postEvent + Idempotency + Lock)"]
    INV --> C
    C --> D{"Pembayaran"}
    D -->|"Tunai"| E["D 1101 Kas Laci<br/>K 1103 Piutang Pelanggan"]
    D -->|"QRIS Terkonfirmasi"| F["D 1104 Piutang QRIS<br/>K 1103 Piutang Pelanggan"]
    F -->|"Pencairan QRIS"| G["D 1102 Bank, D 6108 Biaya QRIS<br/>K 1104 Piutang QRIS"]
    E --> JE
    F --> JE
    G --> JE
    H["Beban, Pelunasan Utang,<br/>Opname, Refund, Kas/Bank"] --> JE
    JE --> REP["Laporan Real-Time & Penelusuran<br/>(Neraca → Buku Besar → Jurnal → Kartu Stok → Dokumen Sumber)"]
```

## 4. Urutan Penguncian Baris (Anti-Deadlock)

Setiap transaksi yang menulis saldo mengunci sumber daya dalam urutan deterministik:
1. `idempotency_keys` (klaim kunci permintaan)
2. `accounting_periods` (validasi periode `OPEN`)
3. `shifts` (validasi sif `OPEN` jika melibatkan kas laci)
4. Dokumen sumber (`orders` / `purchases` / `expenses` / `payments` / `qris_settlements` / `stock_counts`) diurutkan berdasarkan `id ASC`
5. `inventory_balances` diurutkan berdasarkan `ingredient_id ASC`
6. `number_sequences` (penomoran dokumen berurutan)

Jika MySQL mengembalikan deadlock (`errno 1213`), transaksi dicoba ulang terbatas (maksimal 3 kali) dengan backoff singkat menggunakan kunci idempotensi yang sama.

# Kamus Data Relasional — Omon Omon POS (MySQL 8.4 InnoDB, utf8mb4)

Seluruh tabel menggunakan `ENGINE=InnoDB`, `utf8mb4_0900_ai_ci`, `sql_mode=STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION`, serta `ON DELETE RESTRICT` pada seluruh foreign key data historis.

## Konvensi Tipe Data
- `BIGINT UNSIGNED` — Primary Key & Foreign Key (dikirim sebagai string melalui JSON)
- `DECIMAL(19,0)` — Nilai moneter rupiah penuh (IDR)
- `DECIMAL(20,6)` — Kuantitas satuan dasar (gram, ml, pcs/paket)
- `DECIMAL(28,10)` — Harga satuan dasar / biaya rata-rata bergerak (WAC)
- `DECIMAL(20,8)` — Faktor konversi satuan beli ke satuan dasar
- `DATETIME(6)` — Waktu kejadian UTC
- `DATE` — `business_date` lokal (`Asia/Jakarta`), `due_date`, periode manfaat

## 1. Identitas, Akses & Pengawasan
| Tabel | Deskripsi | Kunci Unik & Aturan Integritas |
|---|---|---|
| `users` | Data karyawan, detail profil (`employee_code`, `phone`, `job_title`, `department`, `work_schedule`, `employment_status`, `hire_date`, `address`, `duty_summary`, `notes`), status aktif & kredensial Argon2id | `UQ(username)`, `UQ(email)`, `UQ(employee_code)`, `CHECK(employment_status IN (...))`, `row_version` |
| `roles` | 7 peran sistem (OWNER, ADMIN, MANAGER, CASHIER, KITCHEN, WAREHOUSE, FINANCE) | `UQ(code)` |
| `permissions` | Katalog 50+ izin granular per aksi | `UQ(code)` |
| `user_roles` | Relasi multi-peran per pengguna | PK `(user_id, role_id)` |
| `role_permissions` | Matriks izin per peran | PK `(role_id, permission_id)` |
| `sessions` | Sesi server HttpOnly + CSRF token | `UQ(token_hash)` |
| `files` | Metadata berkas bukti/logo di luar direktori publik | `UQ(storage_key)`, `CHECK(byte_size > 0)` |
| `restaurant_settings` | Identitas restoran, struk 58/80mm, pajak/layanan (default 0) | `CHECK(receipt_width_mm IN (58,80))` |
| `registers` | Daftar perangkat/laci kasir | `UQ(code)`, FK `cash_account_id → accounts` |
| `shifts` | Sesi sif kasir & berita acara hitung kas | `UQ(shift_no)`, `UQ(active_register_id)` kolom terhitung (maks 1 sif aktif/laci) |
| `dining_tables` | Master meja makan | `UQ(table_no)`, `CHECK(capacity > 0)` |
| `number_sequences` | Penomoran dokumen atomik per jenis & tanggal bisnis | `UQ(document_type, business_date)` |
| `approvals` | Antrean persetujuan maker-checker + sidik payload | `CHECK(decided_by IS NULL OR decided_by <> requested_by)` |
| `audit_logs` | Log audit imutabel (trigger blokir UPDATE & DELETE) | Index `(entity_type, entity_id, occurred_at)` |
| `idempotency_keys` | Kunci idempotensi & cache respons aman | `UQ(actor_scope, operation, request_key)` |
| `outbox_events` | Antrean notifikasi pasca-commit (SSE dapur, dll.) | `UQ(event_key)` |

## 2. Menu, Resep & Persediaan Perpetual
| Tabel | Deskripsi | Kunci Unik & Aturan Integritas |
|---|---|---|
| `units` | Satuan berat (`g`,`kg`), volume (`ml`,`l`), hitungan (`pcs`,`paket`) | `UQ(code)` |
| `ingredients` | Master bahan baku & batas minimum | `UQ(sku)`, FK `base_unit_id → units` |
| `ingredient_units` | Faktor konversi satuan beli ke satuan dasar | `UQ(ingredient_id, unit_id)`, `CHECK(factor_to_base > 0)` |
| `menu_categories` | Kategori menu | `UQ(name)` |
| `menu_items` | Master menu, deskripsi sajian (`description`), tautan foto (`image_url`), & harga jual aktif | `UQ(sku)`, `CHECK(sale_price >= 0)` |
| `recipe_versions` | Versi resep berperiode efektif tanpa tumpang tindih | `UQ(menu_item_id, version_no)` |
| `recipe_lines` | Takaran bahan dasar per porsi | `UQ(recipe_version_id, ingredient_id)`, `CHECK(qty_base_per_portion > 0)` |
| `inventory_balances` | Saldo cepat fisik, reservasi, & nilai stok | `UQ(ingredient_id)`, `CHECK(0 <= reserved_qty <= on_hand_qty AND stock_value >= 0)` |
| `stock_reservations` | Reservasi bahan per baris pesanan | `UQ(order_item_id, ingredient_id)`, `CHECK(consumed_qty + released_qty <= original_qty)` |
| `stock_movements` | Kartu stok permanen (single source mutasi persediaan) | `UQ(event_id, line_no)`, Index `(ingredient_id, occurred_at, id)` |
| `stock_adjustments` | Dokumen bahan rusak, selisih opname, pemulihan koreksi | `UQ(document_no)` |
| `stock_adjustment_lines` | Baris penyesuaian bahan & link ke `stock_movements` | `UQ(adjustment_id, ingredient_id)` |
| `stock_counts` | Dokumen stok opname + waktu potong `cutoff_at` | `UQ(document_no)`, `UQ(adjustment_id)` |
| `stock_count_lines` | Perbandingan sistem vs fisik + `balance_version` | `UQ(stock_count_id, ingredient_id)` |

## 3. Pesanan, Dapur, Pembayaran, Pencairan & Refund
| Tabel | Deskripsi | Kunci Unik & Aturan Integritas |
|---|---|---|
| `orders` | Header pesanan makan di tempat / bungkus | `UQ(order_no)`, `UQ(active_table_id)` kolom terhitung (maks 1 pesanan aktif/meja) |
| `order_items` | Salinan snapshot menu, harga, diskon, versi resep | `UQ(order_id, line_no)`, `CHECK(qty_served + qty_cancelled <= qty_ordered)` |
| `kitchen_tickets` | Tiket dapur (membedakan `is_addition` vs `reprint_count`) | `UQ(ticket_no)`, Index `(status, sent_at)` |
| `kitchen_ticket_items` | Rincian porsi per tiket | `UQ(ticket_id, order_item_id)` |
| `fulfillments` | Dokumen penyerahan menu tersaji (sumber omzet & HPP) | `UQ(fulfillment_no)` |
| `fulfillment_items` | Rincian item tersaji, alokasi diskon & HPP aktual | `UQ(fulfillment_id, ticket_item_id)` |
| `ingredient_usages` | Pemakaian bahan aktual & biaya per item tersaji | `UQ(fulfillment_item_id, ingredient_id)` |
| `order_cancellations` | Riwayat pembatalan berizin & link waste adjustment | FK `approval_id`, `waste_adjustment_id` |
| `payments` | Pembayaran tunai & QRIS (`provider_ref` peka huruf) | `UQ(payment_no)`, `UQ(provider, provider_ref)`, `UQ(merchant_ref)` |
| `payment_notifications` | Log & deduplikasi webhook QRIS + antrean rekonsiliasi | `UQ(provider, external_event_id)` |
| `qris_settlements` | Pencairan bruto/biaya/neto dana QRIS ke bank | `UQ(settlement_no)`, `UQ(provider, settlement_ref)` |
| `qris_settlement_items` | Alokasi pencairan multi/parsial per pembayaran QRIS | `UQ(settlement_id, payment_id)` |
| `receipts` | Struk unik & snapshot imutabel per pesanan | `UQ(receipt_no)`, `UQ(order_id)` |
| `refunds` | Pengembalian dana berizin (Kas/Bank/Pengurangan QRIS) | `UQ(refund_no)` |
| `refund_items` | Rincian item refund & flag restock berizin | `UQ(refund_id, fulfillment_item_id)` |

## 4. Pembelian, Beban, Utang, Kas/Bank & Akuntansi
| Tabel | Deskripsi | Kunci Unik & Aturan Integritas |
|---|---|---|
| `suppliers` | Master pemasok & syarat tempo | `UQ(code)` |
| `purchases` | Faktur pembelian & penerimaan barang | `UQ(purchase_no)`, `UQ(supplier_id, supplier_invoice_no)` |
| `purchase_items` | Baris bahan beli, faktor konversi, biaya tambahan & nilai perolehan | `UQ(purchase_id, line_no)` |
| `expenses` | Beban operasional, biaya dibayar di muka, peralatan | `UQ(expense_no)` |
| `payable_payments` | Pelunasan utang teralokasi tepat ke 1 purchase ATAU 1 expense | `UQ(payment_no)`, `CHECK(XOR purchase_id/expense_id)` |
| `treasury_transactions` | Modal, prive, transfer kas-bank, selisih kas | `UQ(document_no)` |
| `bank_statement_lines` | Baris impor mutasi rekening bank | `UQ(bank_account_id, external_ref)` |
| `bank_matches` | Pencocokan mutasi bank dengan baris jurnal | `UQ(statement_line_id, journal_line_id)` |
| `accounts` | Bagan akun 1101–7102 | `UQ(code)` |
| `account_mappings` | Pemetaan semantik akun untuk mesin jurnal | `UQ(business_key)` |
| `accounting_periods` | Periode bulanan (`OPEN` / `CLOSED`) | `UQ(period_code)` |
| `business_events` | Kejadian bisnis tunggal penghubung dokumen ke jurnal & stok | `UQ(event_key)`, `UQ(event_type, source_type, source_id)` |
| `journal_entries` | Header jurnal final imutabel (trigger blokir UPDATE/DELETE) | `UQ(journal_no)`, `UQ(event_id)`, `UQ(reversal_of_id)` |
| `journal_lines` | Baris jurnal berpasangan imutabel + klasifikasi arus kas | `UQ(journal_entry_id, line_no)`, `CHECK((debit>0 AND credit=0) OR (credit>0 AND debit=0))` |
| `manual_adjustments` & `_lines` | Jurnal penyesuaian manual wajib maker-checker | `UQ(document_no)` |

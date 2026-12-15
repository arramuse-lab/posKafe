# DESIGN.md — Omon Omon POS (FlashSEO Liquid Glass Edition)

## 1. Visual Direction & Theme Presets
- **Product**: Omon Omon POS — Aplikasi Point of Sale restoran, persediaan resep perpetual, dapur real-time, manajemen karyawan/pengguna, dan akuntansi pembukuan berpasangan (IDR, Asia/Jakarta).
- **Design System**: Diadaptasi langsung dari sistem desain `FlashSEO-WorpressTheme` dengan dukungan **4 preset tampilan yang dapat diganti secara langsung** di tab **Tampilan & Liquid Glass** (dan pintasan cepat di header):
  1. **Liquid Glass (iOS Clear)** *(Default)*: kanvas `#edf0f5` dengan pencahayaan ambien lembut (`radial-gradient` biru, merah muda, zamrud, dan biru langit), lensa kaca transparan `backdrop-filter: blur(18px) saturate(185%)`, sudut `5px` tanpa garis tepi (*Borderless*), dan tombol aksen biru `#007aff` dengan kilau kaca (*glass sheen*).
  2. **Default (White)**: kanvas putih bersih `#ffffff`, kartu tegas bersudut `12px`, aksen `#0f62fe`, tanpa blur.
  3. **Flat Box**: geometri kotak tajam `0px`, kanvas `#f3f5f8`, permukaan padat `#ffffff`, garis tepi `#cdd5e0`, tanpa blur dan bayangan.
  4. **Midnight Glass**: kanvas gelap obsidian `#0c111d` dengan pencahayaan ambien malam, kaca gelap tembus cahaya dengan kilau tepi halus, aksen `#3b82f6`, teks utama `#f8fafc`.

## 2. Layout & Personalization Controls
- **Sidebar Position**: Mendukung posisi **Sidebar Kiri** dan **Sidebar Kanan** (berlaku pada layar desktop), dengan kartu identitas/profil karyawan yang dapat diklik untuk membuka **Profil & Tugas Saya**.
- **Fine-Tuning**: Slider langsung untuk Sudut Kotak (`0–24px`), Opasitas Kaca (`5–100%`), Blur Latar Kaca (`0–32px`), mode Garis Tepi / Borderless, Cahaya Ambien, serta kustomisasi 7 warna palet (disimpan lokal pada perangkat).

## 3. Typography & Numeric Precision
- **Display / Headings**: `'Manrope', ui-sans-serif, system-ui, sans-serif` — tracking rapat (`-0.025em`), `line-height: 1.2`, `text-wrap: balance`.
- **UI Body**: `'Inter', ui-sans-serif, system-ui, sans-serif` — `15px` dengan keterbacaan tinggi pada tabel operasional dan formulir.
- **Financial & Document Mono**: `'JetBrains Mono', ui-monospace, SFMono-Regular, monospace` — wajib `font-variant-numeric: tabular-nums` dan rata kanan (`text-right`) untuk nominal IDR (`Rp25.000`), kode karyawan (`EMP-001`), kuantitas, nomor dokumen, dan kolom akuntansi.

## 4. Accessibility & Ergonomics
- Target sentuh interaktif `>= 44x44 CSS px` dengan fokus terlihat (`:focus-visible` 2px `var(--accent)`).
- Sakelar aktif/nonaktif akun (`role="switch"`, `aria-checked`) selalu dipasangkan dengan badge teks semantik (**Aktif** / **Nonaktif**).
- Mematuhi `@media (prefers-reduced-motion: reduce)` dan memiliki tampilan cetak termal khusus `58mm` / `80mm`.

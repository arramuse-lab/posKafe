-- Omon Omon POS — Migration 004: Menu Description & Image URL Metadata
-- Menambahkan kolom keterangan ringkas dan path gambar katalog pada menu_items.

SET NAMES utf8mb4;

ALTER TABLE menu_items
  ADD COLUMN description VARCHAR(255) NULL AFTER name,
  ADD COLUMN image_url VARCHAR(255) NULL AFTER image_file_id;

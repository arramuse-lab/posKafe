-- Omon Omon POS — Migration 001: Initial Relational Schema (MySQL 8.4 InnoDB, utf8mb4, strict)
-- Conventions:
--   IDR posted amounts : DECIMAL(19,0)
--   Base quantities    : DECIMAL(20,6)
--   Base unit costs    : DECIMAL(28,10)
--   Conversion factors : DECIMAL(20,8)
--   Timestamps (UTC)   : DATETIME(6)
--   Business dates     : DATE (Asia/Jakarta local date)

SET NAMES utf8mb4;

-- ============================================================================
-- 1. IDENTITAS, AKSES, DAN PENGAWASAN (Section 6.2)
-- ============================================================================

CREATE TABLE users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  full_name VARCHAR(150) NOT NULL,
  username VARCHAR(64) NOT NULL,
  email VARCHAR(191) NULL,
  password_hash VARCHAR(255) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_login_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE roles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(255) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE permissions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(64) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(255) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_permissions_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE user_roles (
  user_id BIGINT UNSIGNED NOT NULL,
  role_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (user_id, role_id),
  KEY idx_user_roles_role (role_id),
  CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_user_roles_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE role_permissions (
  role_id BIGINT UNSIGNED NOT NULL,
  permission_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (role_id, permission_id),
  KEY idx_role_permissions_perm (permission_id),
  CONSTRAINT fk_role_permissions_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE RESTRICT,
  CONSTRAINT fk_role_permissions_perm FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  csrf_token CHAR(64) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  revoked_at DATETIME(6) NULL,
  last_seen_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  client_ip VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_sessions_token_hash (token_hash),
  KEY idx_sessions_user_active (user_id, revoked_at, expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE files (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  storage_key VARCHAR(191) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  byte_size BIGINT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  uploaded_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_files_storage_key (storage_key),
  KEY idx_files_uploaded_by (uploaded_by),
  CONSTRAINT chk_files_byte_size CHECK (byte_size > 0),
  CONSTRAINT fk_files_uploaded_by FOREIGN KEY (uploaded_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE restaurant_settings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(150) NOT NULL,
  address TEXT NOT NULL,
  phone VARCHAR(40) NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Jakarta',
  currency CHAR(3) NOT NULL DEFAULT 'IDR',
  logo_file_id BIGINT UNSIGNED NULL,
  receipt_footer VARCHAR(255) NOT NULL DEFAULT 'Terima kasih telah berkunjung ke Omon Omon.',
  receipt_width_mm SMALLINT UNSIGNED NOT NULL DEFAULT 80,
  tax_enabled TINYINT(1) NOT NULL DEFAULT 0,
  service_enabled TINYINT(1) NOT NULL DEFAULT 0,
  document_format_json JSON NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  CONSTRAINT chk_restaurant_receipt_width CHECK (receipt_width_mm IN (58, 80)),
  CONSTRAINT fk_restaurant_logo FOREIGN KEY (logo_file_id) REFERENCES files (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE approvals (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  action_type VARCHAR(64) NOT NULL,
  entity_type VARCHAR(64) NOT NULL,
  entity_id BIGINT UNSIGNED NOT NULL,
  entity_version INT UNSIGNED NOT NULL DEFAULT 1,
  payload_hash CHAR(64) NOT NULL,
  amount DECIMAL(19,0) NOT NULL DEFAULT 0,
  requested_by BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(500) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  decided_by BIGINT UNSIGNED NULL,
  decided_at DATETIME(6) NULL,
  decision_note VARCHAR(500) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  KEY idx_approvals_entity (entity_type, entity_id, status),
  KEY idx_approvals_status_created (status, created_at),
  CONSTRAINT chk_approvals_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'INVALIDATED', 'USED')),
  CONSTRAINT chk_approvals_amount CHECK (amount >= 0),
  CONSTRAINT chk_approvals_maker_checker CHECK (decided_by IS NULL OR decided_by <> requested_by),
  CONSTRAINT fk_approvals_requested_by FOREIGN KEY (requested_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_approvals_decided_by FOREIGN KEY (decided_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE accounts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(12) NOT NULL,
  name VARCHAR(150) NOT NULL,
  parent_id BIGINT UNSIGNED NULL,
  class VARCHAR(24) NOT NULL,
  normal_side VARCHAR(6) NOT NULL,
  is_postable TINYINT(1) NOT NULL DEFAULT 1,
  is_cash_equivalent TINYINT(1) NOT NULL DEFAULT 0,
  is_control TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_accounts_code (code),
  KEY idx_accounts_parent (parent_id),
  KEY idx_accounts_class (class, is_active),
  CONSTRAINT chk_accounts_class CHECK (class IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'COGS', 'EXPENSE', 'OTHER_INCOME')),
  CONSTRAINT chk_accounts_normal_side CHECK (normal_side IN ('DEBIT', 'CREDIT')),
  CONSTRAINT fk_accounts_parent FOREIGN KEY (parent_id) REFERENCES accounts (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE account_mappings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_key VARCHAR(64) NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  description VARCHAR(255) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_account_mappings_key (business_key),
  KEY idx_account_mappings_account (account_id),
  CONSTRAINT fk_account_mappings_account FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE accounting_periods (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  period_code VARCHAR(16) NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'OPEN',
  closed_by BIGINT UNSIGNED NULL,
  closed_at DATETIME(6) NULL,
  reopening_approval_id BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_accounting_periods_code (period_code),
  KEY idx_accounting_periods_range (starts_on, ends_on, status),
  CONSTRAINT chk_accounting_periods_range CHECK (starts_on <= ends_on),
  CONSTRAINT chk_accounting_periods_status CHECK (status IN ('OPEN', 'CLOSED')),
  CONSTRAINT fk_accounting_periods_closed_by FOREIGN KEY (closed_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_accounting_periods_reopen_approval FOREIGN KEY (reopening_approval_id) REFERENCES approvals (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE registers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(100) NOT NULL,
  cash_account_id BIGINT UNSIGNED NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_registers_code (code),
  KEY idx_registers_cash_account (cash_account_id),
  CONSTRAINT fk_registers_cash_account FOREIGN KEY (cash_account_id) REFERENCES accounts (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE shifts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shift_no VARCHAR(64) NOT NULL,
  register_id BIGINT UNSIGNED NOT NULL,
  cashier_id BIGINT UNSIGNED NOT NULL,
  business_date DATE NOT NULL,
  opened_at DATETIME(6) NOT NULL,
  opening_cash DECIMAL(19,0) NOT NULL DEFAULT 0,
  closed_at DATETIME(6) NULL,
  expected_cash DECIMAL(19,0) NULL,
  counted_cash DECIMAL(19,0) NULL,
  variance DECIMAL(19,0) NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'OPEN',
  checked_by BIGINT UNSIGNED NULL,
  variance_approval_id BIGINT UNSIGNED NULL,
  handover_note TEXT NULL,
  active_register_id BIGINT UNSIGNED GENERATED ALWAYS AS (IF(status IN ('OPEN', 'COUNTED'), register_id, NULL)) STORED,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_shifts_shift_no (shift_no),
  UNIQUE KEY uq_shifts_active_register (active_register_id),
  KEY idx_shifts_register_status (register_id, status),
  KEY idx_shifts_cashier (cashier_id, opened_at),
  KEY idx_shifts_business_date (business_date),
  CONSTRAINT chk_shifts_status CHECK (status IN ('OPEN', 'COUNTED', 'CLOSED')),
  CONSTRAINT chk_shifts_opening_cash CHECK (opening_cash >= 0),
  CONSTRAINT chk_shifts_counted_cash CHECK (counted_cash IS NULL OR counted_cash >= 0),
  CONSTRAINT fk_shifts_register FOREIGN KEY (register_id) REFERENCES registers (id) ON DELETE RESTRICT,
  CONSTRAINT fk_shifts_cashier FOREIGN KEY (cashier_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_shifts_checked_by FOREIGN KEY (checked_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_shifts_variance_approval FOREIGN KEY (variance_approval_id) REFERENCES approvals (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE dining_tables (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  table_no VARCHAR(24) NOT NULL,
  area VARCHAR(64) NOT NULL DEFAULT 'Utama',
  capacity SMALLINT UNSIGNED NOT NULL DEFAULT 4,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dining_tables_table_no (table_no),
  CONSTRAINT chk_dining_tables_capacity CHECK (capacity > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE number_sequences (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  document_type VARCHAR(32) NOT NULL,
  business_date DATE NOT NULL,
  last_number INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_number_sequences_type_date (document_type, business_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_id BIGINT UNSIGNED NULL,
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(64) NOT NULL,
  entity_id BIGINT UNSIGNED NULL,
  request_id VARCHAR(64) NULL,
  before_json JSON NULL,
  after_json JSON NULL,
  occurred_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  client_ip VARCHAR(64) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_audit_logs_entity_time (entity_type, entity_id, occurred_at),
  KEY idx_audit_logs_actor_time (actor_id, occurred_at),
  KEY idx_audit_logs_request (request_id),
  CONSTRAINT fk_audit_logs_actor FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE idempotency_keys (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_scope VARCHAR(128) NOT NULL,
  operation VARCHAR(80) NOT NULL,
  request_key VARCHAR(128) NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'IN_PROGRESS',
  resource_type VARCHAR(64) NULL,
  resource_id BIGINT UNSIGNED NULL,
  response_code SMALLINT UNSIGNED NULL,
  response_json JSON NULL,
  expires_at DATETIME(6) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_idempotency_scope_op_key (actor_scope, operation, request_key),
  KEY idx_idempotency_expires (expires_at),
  CONSTRAINT chk_idempotency_status CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'FAILED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE outbox_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  topic VARCHAR(64) NOT NULL,
  event_key VARCHAR(191) NOT NULL,
  payload_json JSON NOT NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  available_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  delivered_at DATETIME(6) NULL,
  last_error TEXT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_outbox_event_key (event_key),
  KEY idx_outbox_pending (delivered_at, available_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE business_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  event_key VARCHAR(191) NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  source_type VARCHAR(64) NOT NULL,
  source_id BIGINT UNSIGNED NOT NULL,
  business_date DATE NOT NULL,
  occurred_at DATETIME(6) NOT NULL,
  actor_id BIGINT UNSIGNED NOT NULL,
  request_id VARCHAR(64) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_business_events_key (event_key),
  UNIQUE KEY uq_business_events_type_source (event_type, source_type, source_id),
  KEY idx_business_events_source (source_type, source_id),
  KEY idx_business_events_date (business_date),
  CONSTRAINT fk_business_events_actor FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ============================================================================
-- 2. MENU, RESEP, DAN PERSEDIAAN (Section 6.3)
-- ============================================================================

CREATE TABLE units (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(16) NOT NULL,
  name VARCHAR(64) NOT NULL,
  dimension VARCHAR(16) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_units_code (code),
  CONSTRAINT chk_units_dimension CHECK (dimension IN ('WEIGHT', 'VOLUME', 'COUNT'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ingredients (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sku VARCHAR(40) NOT NULL,
  name VARCHAR(150) NOT NULL,
  base_unit_id BIGINT UNSIGNED NOT NULL,
  minimum_qty DECIMAL(20,6) NOT NULL DEFAULT 0.000000,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ingredients_sku (sku),
  KEY idx_ingredients_base_unit (base_unit_id),
  CONSTRAINT chk_ingredients_min_qty CHECK (minimum_qty >= 0),
  CONSTRAINT fk_ingredients_base_unit FOREIGN KEY (base_unit_id) REFERENCES units (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ingredient_units (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ingredient_id BIGINT UNSIGNED NOT NULL,
  unit_id BIGINT UNSIGNED NOT NULL,
  factor_to_base DECIMAL(20,8) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ingredient_units_pair (ingredient_id, unit_id),
  KEY idx_ingredient_units_unit (unit_id),
  CONSTRAINT chk_ingredient_units_factor CHECK (factor_to_base > 0),
  CONSTRAINT fk_ingredient_units_ingredient FOREIGN KEY (ingredient_id) REFERENCES ingredients (id) ON DELETE RESTRICT,
  CONSTRAINT fk_ingredient_units_unit FOREIGN KEY (unit_id) REFERENCES units (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE menu_categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  display_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_menu_categories_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE menu_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sku VARCHAR(40) NOT NULL,
  category_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(150) NOT NULL,
  sale_price DECIMAL(19,0) NOT NULL,
  image_file_id BIGINT UNSIGNED NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_menu_items_sku (sku),
  KEY idx_menu_items_category (category_id, is_active),
  CONSTRAINT chk_menu_items_sale_price CHECK (sale_price >= 0),
  CONSTRAINT fk_menu_items_category FOREIGN KEY (category_id) REFERENCES menu_categories (id) ON DELETE RESTRICT,
  CONSTRAINT fk_menu_items_image FOREIGN KEY (image_file_id) REFERENCES files (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE recipe_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  menu_item_id BIGINT UNSIGNED NOT NULL,
  version_no INT UNSIGNED NOT NULL,
  effective_from DATE NOT NULL,
  effective_until DATE NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  approved_by BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_recipe_versions_menu_ver (menu_item_id, version_no),
  KEY idx_recipe_versions_active (menu_item_id, status, effective_from, effective_until),
  CONSTRAINT chk_recipe_versions_status CHECK (status IN ('DRAFT', 'ACTIVE', 'RETIRED')),
  CONSTRAINT chk_recipe_versions_dates CHECK (effective_until IS NULL OR effective_from <= effective_until),
  CONSTRAINT fk_recipe_versions_menu FOREIGN KEY (menu_item_id) REFERENCES menu_items (id) ON DELETE RESTRICT,
  CONSTRAINT fk_recipe_versions_approved_by FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE recipe_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  recipe_version_id BIGINT UNSIGNED NOT NULL,
  ingredient_id BIGINT UNSIGNED NOT NULL,
  qty_base_per_portion DECIMAL(20,6) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_recipe_lines_ver_ing (recipe_version_id, ingredient_id),
  KEY idx_recipe_lines_ingredient (ingredient_id),
  CONSTRAINT chk_recipe_lines_qty CHECK (qty_base_per_portion > 0),
  CONSTRAINT fk_recipe_lines_version FOREIGN KEY (recipe_version_id) REFERENCES recipe_versions (id) ON DELETE RESTRICT,
  CONSTRAINT fk_recipe_lines_ingredient FOREIGN KEY (ingredient_id) REFERENCES ingredients (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE inventory_balances (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ingredient_id BIGINT UNSIGNED NOT NULL,
  on_hand_qty DECIMAL(20,6) NOT NULL DEFAULT 0.000000,
  reserved_qty DECIMAL(20,6) NOT NULL DEFAULT 0.000000,
  stock_value DECIMAL(19,0) NOT NULL DEFAULT 0,
  last_movement_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_inventory_balances_ingredient (ingredient_id),
  CONSTRAINT chk_inventory_balances_qty CHECK (on_hand_qty >= 0 AND reserved_qty >= 0 AND reserved_qty <= on_hand_qty),
  CONSTRAINT chk_inventory_balances_value CHECK (stock_value >= 0),
  CONSTRAINT fk_inventory_balances_ingredient FOREIGN KEY (ingredient_id) REFERENCES ingredients (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE stock_movements (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  event_id BIGINT UNSIGNED NOT NULL,
  ingredient_id BIGINT UNSIGNED NOT NULL,
  line_no INT UNSIGNED NOT NULL,
  movement_type VARCHAR(32) NOT NULL,
  qty_delta DECIMAL(20,6) NOT NULL,
  value_delta DECIMAL(19,0) NOT NULL,
  unit_cost_snapshot DECIMAL(28,10) NOT NULL,
  qty_after DECIMAL(20,6) NOT NULL,
  value_after DECIMAL(19,0) NOT NULL,
  business_date DATE NOT NULL,
  occurred_at DATETIME(6) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_stock_movements_event_line (event_id, line_no),
  KEY idx_stock_movements_ing_time_id (ingredient_id, occurred_at, id),
  KEY idx_stock_movements_bdate (business_date),
  CONSTRAINT chk_stock_movements_type CHECK (movement_type IN ('PURCHASE_RECEIPT', 'RECIPE_USAGE', 'WASTE', 'STOCK_COUNT_LOSS', 'STOCK_COUNT_GAIN', 'RESTOCK_CORRECTION', 'OPENING_BALANCE')),
  CONSTRAINT chk_stock_movements_after CHECK (qty_after >= 0 AND value_after >= 0 AND unit_cost_snapshot >= 0),
  CONSTRAINT fk_stock_movements_event FOREIGN KEY (event_id) REFERENCES business_events (id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_movements_ingredient FOREIGN KEY (ingredient_id) REFERENCES ingredients (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ============================================================================
-- 3. PESANAN, DAPUR, PEMBAYARAN, DAN PENCAIRAN (Section 6.4)
-- ============================================================================

CREATE TABLE orders (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_no VARCHAR(64) NOT NULL,
  shift_id BIGINT UNSIGNED NOT NULL,
  table_id BIGINT UNSIGNED NULL,
  service_type VARCHAR(16) NOT NULL DEFAULT 'DINE_IN',
  opened_by BIGINT UNSIGNED NOT NULL,
  opened_at DATETIME(6) NOT NULL,
  closed_at DATETIME(6) NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
  payment_status VARCHAR(24) NOT NULL DEFAULT 'UNBILLED',
  business_date DATE NOT NULL,
  notes VARCHAR(500) NULL,
  active_table_id BIGINT UNSIGNED GENERATED ALWAYS AS (IF(service_type = 'DINE_IN' AND status NOT IN ('CLOSED', 'CANCELLED'), table_id, NULL)) STORED,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_orders_order_no (order_no),
  UNIQUE KEY uq_orders_active_table (active_table_id),
  KEY idx_orders_status_opened (status, opened_at),
  KEY idx_orders_shift (shift_id),
  KEY idx_orders_bdate (business_date),
  CONSTRAINT chk_orders_service_type CHECK (service_type IN ('DINE_IN', 'TAKEAWAY')),
  CONSTRAINT chk_orders_status CHECK (status IN ('DRAFT', 'SENT', 'IN_PROGRESS', 'PARTIALLY_SERVED', 'SERVED', 'CLOSED', 'CANCELLED')),
  CONSTRAINT chk_orders_payment_status CHECK (payment_status IN ('UNBILLED', 'UNPAID', 'PARTIALLY_PAID', 'PAID', 'REFUNDED')),
  CONSTRAINT fk_orders_shift FOREIGN KEY (shift_id) REFERENCES shifts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_orders_table FOREIGN KEY (table_id) REFERENCES dining_tables (id) ON DELETE RESTRICT,
  CONSTRAINT fk_orders_opened_by FOREIGN KEY (opened_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE order_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id BIGINT UNSIGNED NOT NULL,
  line_no INT UNSIGNED NOT NULL,
  menu_item_id BIGINT UNSIGNED NOT NULL,
  recipe_version_id BIGINT UNSIGNED NOT NULL,
  name_snapshot VARCHAR(150) NOT NULL,
  unit_price DECIMAL(19,0) NOT NULL,
  qty_ordered INT UNSIGNED NOT NULL,
  qty_cancelled INT UNSIGNED NOT NULL DEFAULT 0,
  qty_served INT UNSIGNED NOT NULL DEFAULT 0,
  discount_amount DECIMAL(19,0) NOT NULL DEFAULT 0,
  approval_id BIGINT UNSIGNED NULL,
  notes VARCHAR(255) NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_order_items_order_line (order_id, line_no),
  KEY idx_order_items_menu (menu_item_id),
  KEY idx_order_items_recipe (recipe_version_id),
  CONSTRAINT chk_order_items_qty CHECK (qty_ordered > 0 AND (qty_served + qty_cancelled) <= qty_ordered),
  CONSTRAINT chk_order_items_money CHECK (unit_price >= 0 AND discount_amount >= 0 AND discount_amount <= (unit_price * qty_ordered)),
  CONSTRAINT chk_order_items_status CHECK (status IN ('DRAFT', 'SENT', 'PARTIALLY_SERVED', 'SERVED', 'CANCELLED')),
  CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_items_menu FOREIGN KEY (menu_item_id) REFERENCES menu_items (id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_items_recipe FOREIGN KEY (recipe_version_id) REFERENCES recipe_versions (id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_items_approval FOREIGN KEY (approval_id) REFERENCES approvals (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE stock_reservations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_item_id BIGINT UNSIGNED NOT NULL,
  ingredient_id BIGINT UNSIGNED NOT NULL,
  original_qty DECIMAL(20,6) NOT NULL,
  consumed_qty DECIMAL(20,6) NOT NULL DEFAULT 0.000000,
  released_qty DECIMAL(20,6) NOT NULL DEFAULT 0.000000,
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_stock_reservations_item_ing (order_item_id, ingredient_id),
  KEY idx_stock_reservations_ing_status (ingredient_id, status),
  CONSTRAINT chk_stock_reservations_qty CHECK (original_qty > 0 AND consumed_qty >= 0 AND released_qty >= 0 AND (consumed_qty + released_qty) <= original_qty),
  CONSTRAINT chk_stock_reservations_status CHECK (status IN ('ACTIVE', 'CONSUMED', 'RELEASED', 'PARTIAL')),
  CONSTRAINT fk_stock_reservations_item FOREIGN KEY (order_item_id) REFERENCES order_items (id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_reservations_ing FOREIGN KEY (ingredient_id) REFERENCES ingredients (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE stock_adjustments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  document_no VARCHAR(64) NOT NULL,
  business_date DATE NOT NULL,
  kind VARCHAR(24) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  approval_id BIGINT UNSIGNED NULL,
  evidence_file_id BIGINT UNSIGNED NULL,
  order_item_id BIGINT UNSIGNED NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  created_by BIGINT UNSIGNED NOT NULL,
  posted_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_stock_adjustments_doc_no (document_no),
  KEY idx_stock_adjustments_bdate (business_date, status),
  CONSTRAINT chk_stock_adjustments_kind CHECK (kind IN ('WASTE', 'SHRINKAGE', 'SURPLUS', 'RESTOCK_CORRECTION')),
  CONSTRAINT chk_stock_adjustments_status CHECK (status IN ('DRAFT', 'POSTED', 'CANCELLED')),
  CONSTRAINT fk_stock_adjustments_approval FOREIGN KEY (approval_id) REFERENCES approvals (id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_adjustments_evidence FOREIGN KEY (evidence_file_id) REFERENCES files (id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_adjustments_order_item FOREIGN KEY (order_item_id) REFERENCES order_items (id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_adjustments_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE stock_adjustment_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  adjustment_id BIGINT UNSIGNED NOT NULL,
  ingredient_id BIGINT UNSIGNED NOT NULL,
  qty_delta DECIMAL(20,6) NOT NULL,
  unit_cost DECIMAL(28,10) NOT NULL,
  value_delta DECIMAL(19,0) NOT NULL,
  stock_movement_id BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_stock_adj_lines_pair (adjustment_id, ingredient_id),
  KEY idx_stock_adj_lines_ing (ingredient_id),
  CONSTRAINT chk_stock_adj_lines_nonzero CHECK (qty_delta <> 0 AND unit_cost >= 0),
  CONSTRAINT fk_stock_adj_lines_adj FOREIGN KEY (adjustment_id) REFERENCES stock_adjustments (id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_adj_lines_ing FOREIGN KEY (ingredient_id) REFERENCES ingredients (id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_adj_lines_move FOREIGN KEY (stock_movement_id) REFERENCES stock_movements (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE stock_counts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  document_no VARCHAR(64) NOT NULL,
  business_date DATE NOT NULL,
  cutoff_at DATETIME(6) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
  counted_by BIGINT UNSIGNED NOT NULL,
  approval_id BIGINT UNSIGNED NULL,
  adjustment_id BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_stock_counts_doc_no (document_no),
  UNIQUE KEY uq_stock_counts_adjustment (adjustment_id),
  KEY idx_stock_counts_status (status, cutoff_at),
  CONSTRAINT chk_stock_counts_status CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'POSTED', 'CANCELLED')),
  CONSTRAINT fk_stock_counts_counted_by FOREIGN KEY (counted_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_counts_approval FOREIGN KEY (approval_id) REFERENCES approvals (id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_counts_adjustment FOREIGN KEY (adjustment_id) REFERENCES stock_adjustments (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE stock_count_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  stock_count_id BIGINT UNSIGNED NOT NULL,
  ingredient_id BIGINT UNSIGNED NOT NULL,
  system_qty DECIMAL(20,6) NOT NULL,
  actual_qty DECIMAL(20,6) NOT NULL,
  unit_cost_snapshot DECIMAL(28,10) NOT NULL,
  balance_version INT UNSIGNED NOT NULL,
  explanation VARCHAR(500) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_stock_count_lines_pair (stock_count_id, ingredient_id),
  KEY idx_stock_count_lines_ing (ingredient_id),
  CONSTRAINT chk_stock_count_lines_qty CHECK (system_qty >= 0 AND actual_qty >= 0 AND unit_cost_snapshot >= 0),
  CONSTRAINT fk_stock_count_lines_count FOREIGN KEY (stock_count_id) REFERENCES stock_counts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_count_lines_ing FOREIGN KEY (ingredient_id) REFERENCES ingredients (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE kitchen_tickets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ticket_no VARCHAR(64) NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  is_addition TINYINT(1) NOT NULL DEFAULT 0,
  reprint_count INT UNSIGNED NOT NULL DEFAULT 0,
  sent_at DATETIME(6) NOT NULL,
  started_at DATETIME(6) NULL,
  ready_at DATETIME(6) NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'QUEUED',
  kitchen_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_kitchen_tickets_no (ticket_no),
  KEY idx_kitchen_tickets_status_sent (status, sent_at),
  KEY idx_kitchen_tickets_order (order_id),
  CONSTRAINT chk_kitchen_tickets_status CHECK (status IN ('QUEUED', 'IN_PROGRESS', 'READY', 'SERVED', 'CANCELLED')),
  CONSTRAINT fk_kitchen_tickets_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
  CONSTRAINT fk_kitchen_tickets_user FOREIGN KEY (kitchen_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE kitchen_ticket_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ticket_id BIGINT UNSIGNED NOT NULL,
  order_item_id BIGINT UNSIGNED NOT NULL,
  qty INT UNSIGNED NOT NULL,
  qty_ready INT UNSIGNED NOT NULL DEFAULT 0,
  qty_served INT UNSIGNED NOT NULL DEFAULT 0,
  qty_cancelled INT UNSIGNED NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'QUEUED',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_kitchen_ticket_items_pair (ticket_id, order_item_id),
  KEY idx_kitchen_ticket_items_oi (order_item_id),
  CONSTRAINT chk_kitchen_ticket_items_qty CHECK (qty > 0 AND qty_ready <= qty AND (qty_served + qty_cancelled) <= qty),
  CONSTRAINT chk_kitchen_ticket_items_status CHECK (status IN ('QUEUED', 'IN_PROGRESS', 'READY', 'PARTIALLY_SERVED', 'SERVED', 'CANCELLED')),
  CONSTRAINT fk_kitchen_ticket_items_ticket FOREIGN KEY (ticket_id) REFERENCES kitchen_tickets (id) ON DELETE RESTRICT,
  CONSTRAINT fk_kitchen_ticket_items_oi FOREIGN KEY (order_item_id) REFERENCES order_items (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE fulfillments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  fulfillment_no VARCHAR(64) NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  served_by BIGINT UNSIGNED NOT NULL,
  served_at DATETIME(6) NOT NULL,
  business_date DATE NOT NULL,
  gross_amount DECIMAL(19,0) NOT NULL,
  discount_amount DECIMAL(19,0) NOT NULL DEFAULT 0,
  net_amount DECIMAL(19,0) NOT NULL,
  total_cogs DECIMAL(19,0) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_fulfillments_no (fulfillment_no),
  KEY idx_fulfillments_order (order_id),
  KEY idx_fulfillments_bdate (business_date),
  CONSTRAINT chk_fulfillments_amounts CHECK (gross_amount >= 0 AND discount_amount >= 0 AND net_amount >= 0 AND net_amount = gross_amount - discount_amount AND total_cogs >= 0),
  CONSTRAINT fk_fulfillments_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
  CONSTRAINT fk_fulfillments_served_by FOREIGN KEY (served_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE fulfillment_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  fulfillment_id BIGINT UNSIGNED NOT NULL,
  order_item_id BIGINT UNSIGNED NOT NULL,
  ticket_item_id BIGINT UNSIGNED NOT NULL,
  qty INT UNSIGNED NOT NULL,
  price_snapshot DECIMAL(19,0) NOT NULL,
  discount_allocated DECIMAL(19,0) NOT NULL DEFAULT 0,
  net_amount DECIMAL(19,0) NOT NULL,
  cogs_amount DECIMAL(19,0) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_fulfillment_items_pair (fulfillment_id, ticket_item_id),
  KEY idx_fulfillment_items_oi (order_item_id),
  CONSTRAINT chk_fulfillment_items_qty CHECK (qty > 0 AND price_snapshot >= 0 AND discount_allocated >= 0 AND net_amount >= 0 AND cogs_amount >= 0),
  CONSTRAINT fk_fulfillment_items_fulfillment FOREIGN KEY (fulfillment_id) REFERENCES fulfillments (id) ON DELETE RESTRICT,
  CONSTRAINT fk_fulfillment_items_oi FOREIGN KEY (order_item_id) REFERENCES order_items (id) ON DELETE RESTRICT,
  CONSTRAINT fk_fulfillment_items_ti FOREIGN KEY (ticket_item_id) REFERENCES kitchen_ticket_items (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ingredient_usages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  fulfillment_item_id BIGINT UNSIGNED NOT NULL,
  ingredient_id BIGINT UNSIGNED NOT NULL,
  qty_base DECIMAL(20,6) NOT NULL,
  unit_cost_snapshot DECIMAL(28,10) NOT NULL,
  cost_amount DECIMAL(19,0) NOT NULL,
  stock_movement_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_ingredient_usages_pair (fulfillment_item_id, ingredient_id),
  KEY idx_ingredient_usages_ing (ingredient_id),
  KEY idx_ingredient_usages_move (stock_movement_id),
  CONSTRAINT chk_ingredient_usages_vals CHECK (qty_base > 0 AND unit_cost_snapshot >= 0 AND cost_amount >= 0),
  CONSTRAINT fk_ingredient_usages_fi FOREIGN KEY (fulfillment_item_id) REFERENCES fulfillment_items (id) ON DELETE RESTRICT,
  CONSTRAINT fk_ingredient_usages_ing FOREIGN KEY (ingredient_id) REFERENCES ingredients (id) ON DELETE RESTRICT,
  CONSTRAINT fk_ingredient_usages_move FOREIGN KEY (stock_movement_id) REFERENCES stock_movements (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE order_cancellations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_item_id BIGINT UNSIGNED NOT NULL,
  qty INT UNSIGNED NOT NULL,
  reason VARCHAR(500) NOT NULL,
  approval_id BIGINT UNSIGNED NOT NULL,
  waste_adjustment_id BIGINT UNSIGNED NULL,
  cancelled_at DATETIME(6) NOT NULL,
  cancelled_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_order_cancellations_oi (order_item_id),
  CONSTRAINT chk_order_cancellations_qty CHECK (qty > 0),
  CONSTRAINT fk_order_cancellations_oi FOREIGN KEY (order_item_id) REFERENCES order_items (id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_cancellations_approval FOREIGN KEY (approval_id) REFERENCES approvals (id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_cancellations_waste FOREIGN KEY (waste_adjustment_id) REFERENCES stock_adjustments (id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_cancellations_by FOREIGN KEY (cancelled_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE payments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_no VARCHAR(64) NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  shift_id BIGINT UNSIGNED NOT NULL,
  method VARCHAR(16) NOT NULL,
  amount_applied DECIMAL(19,0) NOT NULL,
  cash_received DECIMAL(19,0) NULL,
  change_given DECIMAL(19,0) NULL,
  provider VARCHAR(40) NULL,
  merchant_ref VARCHAR(191) COLLATE utf8mb4_0900_as_cs NULL,
  provider_ref VARCHAR(191) COLLATE utf8mb4_0900_as_cs NULL,
  qr_payload TEXT NULL,
  expires_at DATETIME(6) NULL,
  status VARCHAR(24) NOT NULL,
  business_date DATE NOT NULL,
  confirmed_at DATETIME(6) NULL,
  confirmed_by BIGINT UNSIGNED NULL,
  evidence_file_id BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payments_no (payment_no),
  UNIQUE KEY uq_payments_provider_ref (provider, provider_ref),
  UNIQUE KEY uq_payments_merchant_ref (merchant_ref),
  KEY idx_payments_order_status (order_id, status),
  KEY idx_payments_method_status_conf (method, status, confirmed_at),
  KEY idx_payments_shift (shift_id),
  CONSTRAINT chk_payments_method CHECK (method IN ('CASH', 'QRIS')),
  CONSTRAINT chk_payments_status CHECK (status IN ('PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED', 'NEEDS_VERIFICATION')),
  CONSTRAINT chk_payments_amounts CHECK (
    amount_applied > 0
    AND (cash_received IS NULL OR cash_received >= amount_applied)
    AND (change_given IS NULL OR change_given >= 0)
  ),
  CONSTRAINT fk_payments_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
  CONSTRAINT fk_payments_shift FOREIGN KEY (shift_id) REFERENCES shifts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_payments_confirmed_by FOREIGN KEY (confirmed_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_payments_evidence FOREIGN KEY (evidence_file_id) REFERENCES files (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE payment_notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  provider VARCHAR(40) NOT NULL,
  external_event_id VARCHAR(191) COLLATE utf8mb4_0900_as_cs NOT NULL,
  payment_id BIGINT UNSIGNED NULL,
  received_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  payload_hash CHAR(64) NOT NULL,
  raw_payload_json JSON NULL,
  verification_status VARCHAR(24) NOT NULL,
  processing_status VARCHAR(32) NOT NULL,
  processing_note VARCHAR(500) NULL,
  processed_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_payment_notifications_ext (provider, external_event_id),
  KEY idx_payment_notifications_payment (payment_id),
  KEY idx_payment_notifications_proc (processing_status, received_at),
  CONSTRAINT chk_payment_notif_verify CHECK (verification_status IN ('VERIFIED', 'INVALID_SIGNATURE', 'MISMATCH')),
  CONSTRAINT chk_payment_notif_proc CHECK (processing_status IN ('PROCESSED', 'DUPLICATE_IGNORED', 'QUEUED_RECONCILIATION', 'REJECTED')),
  CONSTRAINT fk_payment_notifications_payment FOREIGN KEY (payment_id) REFERENCES payments (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE qris_settlements (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  settlement_no VARCHAR(64) NOT NULL,
  provider VARCHAR(40) NOT NULL,
  settlement_ref VARCHAR(191) COLLATE utf8mb4_0900_as_cs NOT NULL,
  bank_account_id BIGINT UNSIGNED NOT NULL,
  bank_reference VARCHAR(191) NOT NULL,
  settled_at DATETIME(6) NOT NULL,
  business_date DATE NOT NULL,
  gross_amount DECIMAL(19,0) NOT NULL,
  fee_amount DECIMAL(19,0) NOT NULL DEFAULT 0,
  net_amount DECIMAL(19,0) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  verified_by BIGINT UNSIGNED NULL,
  posted_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_qris_settlements_no (settlement_no),
  UNIQUE KEY uq_qris_settlements_prov_ref (provider, settlement_ref),
  KEY idx_qris_settlements_bdate (business_date, status),
  CONSTRAINT chk_qris_settlements_amounts CHECK (gross_amount > 0 AND fee_amount >= 0 AND net_amount >= 0 AND net_amount = gross_amount - fee_amount),
  CONSTRAINT chk_qris_settlements_status CHECK (status IN ('DRAFT', 'POSTED', 'CANCELLED')),
  CONSTRAINT fk_qris_settlements_bank FOREIGN KEY (bank_account_id) REFERENCES accounts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_qris_settlements_verified_by FOREIGN KEY (verified_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE qris_settlement_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  settlement_id BIGINT UNSIGNED NOT NULL,
  payment_id BIGINT UNSIGNED NOT NULL,
  allocated_gross DECIMAL(19,0) NOT NULL,
  allocated_fee DECIMAL(19,0) NOT NULL DEFAULT 0,
  allocated_net DECIMAL(19,0) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_qris_settlement_items_pair (settlement_id, payment_id),
  KEY idx_qris_settlement_items_payment (payment_id),
  CONSTRAINT chk_qris_settlement_items_amt CHECK (allocated_gross > 0 AND allocated_fee >= 0 AND allocated_net >= 0 AND allocated_net = allocated_gross - allocated_fee),
  CONSTRAINT fk_qris_settlement_items_s FOREIGN KEY (settlement_id) REFERENCES qris_settlements (id) ON DELETE RESTRICT,
  CONSTRAINT fk_qris_settlement_items_p FOREIGN KEY (payment_id) REFERENCES payments (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE receipts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  receipt_no VARCHAR(64) NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  issued_at DATETIME(6) NOT NULL,
  issued_by BIGINT UNSIGNED NOT NULL,
  reprint_count INT UNSIGNED NOT NULL DEFAULT 0,
  snapshot_json JSON NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_receipts_no (receipt_no),
  UNIQUE KEY uq_receipts_order (order_id),
  CONSTRAINT fk_receipts_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
  CONSTRAINT fk_receipts_issued_by FOREIGN KEY (issued_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE refunds (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  refund_no VARCHAR(64) NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  payment_id BIGINT UNSIGNED NOT NULL,
  approval_id BIGINT UNSIGNED NOT NULL,
  shift_id BIGINT UNSIGNED NULL,
  payout_method VARCHAR(24) NOT NULL,
  amount DECIMAL(19,0) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'AUTHORIZED',
  reason VARCHAR(500) NOT NULL,
  business_date DATE NOT NULL,
  provider_ref VARCHAR(191) COLLATE utf8mb4_0900_as_cs NULL,
  completed_at DATETIME(6) NULL,
  evidence_file_id BIGINT UNSIGNED NULL,
  requested_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_refunds_no (refund_no),
  KEY idx_refunds_order (order_id, status),
  KEY idx_refunds_payment (payment_id, status),
  KEY idx_refunds_approval (approval_id),
  CONSTRAINT chk_refunds_method CHECK (payout_method IN ('CASH', 'BANK', 'QRIS_RECEIVABLE_REDUCTION')),
  CONSTRAINT chk_refunds_status CHECK (status IN ('AUTHORIZED', 'PENDING_PAYOUT', 'COMPLETED', 'FAILED', 'CANCELLED')),
  CONSTRAINT chk_refunds_amount CHECK (amount > 0),
  CONSTRAINT fk_refunds_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
  CONSTRAINT fk_refunds_payment FOREIGN KEY (payment_id) REFERENCES payments (id) ON DELETE RESTRICT,
  CONSTRAINT fk_refunds_approval FOREIGN KEY (approval_id) REFERENCES approvals (id) ON DELETE RESTRICT,
  CONSTRAINT fk_refunds_shift FOREIGN KEY (shift_id) REFERENCES shifts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_refunds_evidence FOREIGN KEY (evidence_file_id) REFERENCES files (id) ON DELETE RESTRICT,
  CONSTRAINT fk_refunds_requested_by FOREIGN KEY (requested_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE refund_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  refund_id BIGINT UNSIGNED NOT NULL,
  fulfillment_item_id BIGINT UNSIGNED NOT NULL,
  qty INT UNSIGNED NOT NULL,
  amount DECIMAL(19,0) NOT NULL,
  restock_authorized TINYINT(1) NOT NULL DEFAULT 0,
  adjustment_id BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_refund_items_pair (refund_id, fulfillment_item_id),
  KEY idx_refund_items_fi (fulfillment_item_id),
  CONSTRAINT chk_refund_items_vals CHECK (qty > 0 AND amount > 0),
  CONSTRAINT fk_refund_items_refund FOREIGN KEY (refund_id) REFERENCES refunds (id) ON DELETE RESTRICT,
  CONSTRAINT fk_refund_items_fi FOREIGN KEY (fulfillment_item_id) REFERENCES fulfillment_items (id) ON DELETE RESTRICT,
  CONSTRAINT fk_refund_items_adj FOREIGN KEY (adjustment_id) REFERENCES stock_adjustments (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ============================================================================
-- 4. PEMBELIAN, TAGIHAN, BEBAN, DAN PERGERAKAN UANG LAINNYA (Section 6.5)
-- ============================================================================

CREATE TABLE suppliers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(150) NOT NULL,
  contact_name VARCHAR(120) NULL,
  phone VARCHAR(40) NULL,
  address TEXT NULL,
  payment_terms_days SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_suppliers_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE purchases (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  purchase_no VARCHAR(64) NOT NULL,
  supplier_id BIGINT UNSIGNED NOT NULL,
  supplier_invoice_no VARCHAR(64) NOT NULL,
  received_at DATETIME(6) NOT NULL,
  business_date DATE NOT NULL,
  due_date DATE NOT NULL,
  subtotal DECIMAL(19,0) NOT NULL,
  discount_amount DECIMAL(19,0) NOT NULL DEFAULT 0,
  additional_cost DECIMAL(19,0) NOT NULL DEFAULT 0,
  total_amount DECIMAL(19,0) NOT NULL,
  paid_at_posting DECIMAL(19,0) NOT NULL DEFAULT 0,
  payment_account_id BIGINT UNSIGNED NULL,
  shift_id BIGINT UNSIGNED NULL,
  invoice_file_id BIGINT UNSIGNED NULL,
  discrepancy_note VARCHAR(500) NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  created_by BIGINT UNSIGNED NOT NULL,
  approved_by BIGINT UNSIGNED NULL,
  posted_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_purchases_no (purchase_no),
  UNIQUE KEY uq_purchases_supplier_invoice (supplier_id, supplier_invoice_no),
  KEY idx_purchases_status_due (status, due_date),
  KEY idx_purchases_bdate (business_date),
  CONSTRAINT chk_purchases_status CHECK (status IN ('DRAFT', 'POSTED', 'CANCELLED')),
  CONSTRAINT chk_purchases_amounts CHECK (
    subtotal >= 0
    AND discount_amount >= 0
    AND additional_cost >= 0
    AND total_amount > 0
    AND total_amount = subtotal - discount_amount + additional_cost
    AND paid_at_posting >= 0
    AND paid_at_posting <= total_amount
    AND (paid_at_posting = 0 OR payment_account_id IS NOT NULL)
  ),
  CONSTRAINT fk_purchases_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (id) ON DELETE RESTRICT,
  CONSTRAINT fk_purchases_pay_acc FOREIGN KEY (payment_account_id) REFERENCES accounts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_purchases_shift FOREIGN KEY (shift_id) REFERENCES shifts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_purchases_file FOREIGN KEY (invoice_file_id) REFERENCES files (id) ON DELETE RESTRICT,
  CONSTRAINT fk_purchases_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_purchases_approved_by FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE purchase_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  purchase_id BIGINT UNSIGNED NOT NULL,
  line_no INT UNSIGNED NOT NULL,
  ingredient_id BIGINT UNSIGNED NOT NULL,
  unit_id BIGINT UNSIGNED NOT NULL,
  qty_bought DECIMAL(20,6) NOT NULL,
  factor_snapshot DECIMAL(20,8) NOT NULL,
  qty_base DECIMAL(20,6) NOT NULL,
  unit_price DECIMAL(19,0) NOT NULL,
  line_discount DECIMAL(19,0) NOT NULL DEFAULT 0,
  allocated_cost DECIMAL(19,0) NOT NULL DEFAULT 0,
  acquisition_amount DECIMAL(19,0) NOT NULL,
  stock_movement_id BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_purchase_items_line (purchase_id, line_no),
  KEY idx_purchase_items_ing (ingredient_id),
  CONSTRAINT chk_purchase_items_vals CHECK (
    qty_bought > 0 AND factor_snapshot > 0 AND qty_base > 0
    AND unit_price >= 0 AND line_discount >= 0 AND allocated_cost >= 0 AND acquisition_amount >= 0
  ),
  CONSTRAINT fk_purchase_items_purchase FOREIGN KEY (purchase_id) REFERENCES purchases (id) ON DELETE RESTRICT,
  CONSTRAINT fk_purchase_items_ing FOREIGN KEY (ingredient_id) REFERENCES ingredients (id) ON DELETE RESTRICT,
  CONSTRAINT fk_purchase_items_unit FOREIGN KEY (unit_id) REFERENCES units (id) ON DELETE RESTRICT,
  CONSTRAINT fk_purchase_items_move FOREIGN KEY (stock_movement_id) REFERENCES stock_movements (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE expenses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  expense_no VARCHAR(64) NOT NULL,
  expense_account_id BIGINT UNSIGNED NOT NULL,
  payee VARCHAR(150) NOT NULL,
  description VARCHAR(500) NOT NULL,
  business_date DATE NOT NULL,
  benefit_from DATE NOT NULL,
  benefit_until DATE NOT NULL,
  due_date DATE NOT NULL,
  total_amount DECIMAL(19,0) NOT NULL,
  paid_at_posting DECIMAL(19,0) NOT NULL DEFAULT 0,
  payment_account_id BIGINT UNSIGNED NULL,
  shift_id BIGINT UNSIGNED NULL,
  evidence_file_id BIGINT UNSIGNED NULL,
  approval_id BIGINT UNSIGNED NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  created_by BIGINT UNSIGNED NOT NULL,
  posted_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_expenses_no (expense_no),
  KEY idx_expenses_status_due (status, due_date),
  KEY idx_expenses_bdate (business_date),
  CONSTRAINT chk_expenses_status CHECK (status IN ('DRAFT', 'POSTED', 'CANCELLED')),
  CONSTRAINT chk_expenses_benefit CHECK (benefit_from <= benefit_until),
  CONSTRAINT chk_expenses_amounts CHECK (
    total_amount > 0
    AND paid_at_posting >= 0
    AND paid_at_posting <= total_amount
    AND (paid_at_posting = 0 OR payment_account_id IS NOT NULL)
  ),
  CONSTRAINT fk_expenses_account FOREIGN KEY (expense_account_id) REFERENCES accounts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_expenses_pay_acc FOREIGN KEY (payment_account_id) REFERENCES accounts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_expenses_shift FOREIGN KEY (shift_id) REFERENCES shifts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_expenses_evidence FOREIGN KEY (evidence_file_id) REFERENCES files (id) ON DELETE RESTRICT,
  CONSTRAINT fk_expenses_approval FOREIGN KEY (approval_id) REFERENCES approvals (id) ON DELETE RESTRICT,
  CONSTRAINT fk_expenses_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE payable_payments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_no VARCHAR(64) NOT NULL,
  purchase_id BIGINT UNSIGNED NULL,
  expense_id BIGINT UNSIGNED NULL,
  amount DECIMAL(19,0) NOT NULL,
  payment_account_id BIGINT UNSIGNED NOT NULL,
  shift_id BIGINT UNSIGNED NULL,
  business_date DATE NOT NULL,
  paid_at DATETIME(6) NOT NULL,
  evidence_file_id BIGINT UNSIGNED NULL,
  approval_id BIGINT UNSIGNED NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'POSTED',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payable_payments_no (payment_no),
  KEY idx_payable_payments_purchase (purchase_id, status),
  KEY idx_payable_payments_expense (expense_id, status),
  KEY idx_payable_payments_bdate (business_date),
  CONSTRAINT chk_payable_payments_xor CHECK (
    (purchase_id IS NOT NULL AND expense_id IS NULL)
    OR (purchase_id IS NULL AND expense_id IS NOT NULL)
  ),
  CONSTRAINT chk_payable_payments_amt CHECK (amount > 0),
  CONSTRAINT chk_payable_payments_status CHECK (status IN ('POSTED', 'REVERSED')),
  CONSTRAINT fk_payable_payments_purchase FOREIGN KEY (purchase_id) REFERENCES purchases (id) ON DELETE RESTRICT,
  CONSTRAINT fk_payable_payments_expense FOREIGN KEY (expense_id) REFERENCES expenses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_payable_payments_account FOREIGN KEY (payment_account_id) REFERENCES accounts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_payable_payments_shift FOREIGN KEY (shift_id) REFERENCES shifts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_payable_payments_evidence FOREIGN KEY (evidence_file_id) REFERENCES files (id) ON DELETE RESTRICT,
  CONSTRAINT fk_payable_payments_approval FOREIGN KEY (approval_id) REFERENCES approvals (id) ON DELETE RESTRICT,
  CONSTRAINT fk_payable_payments_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE treasury_transactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  document_no VARCHAR(64) NOT NULL,
  kind VARCHAR(32) NOT NULL,
  source_account_id BIGINT UNSIGNED NULL,
  destination_account_id BIGINT UNSIGNED NULL,
  amount DECIMAL(19,0) NOT NULL,
  source_shift_id BIGINT UNSIGNED NULL,
  destination_shift_id BIGINT UNSIGNED NULL,
  business_date DATE NOT NULL,
  reason VARCHAR(500) NOT NULL,
  evidence_file_id BIGINT UNSIGNED NULL,
  approval_id BIGINT UNSIGNED NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  created_by BIGINT UNSIGNED NOT NULL,
  posted_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_treasury_doc_no (document_no),
  KEY idx_treasury_bdate_kind (business_date, kind, status),
  CONSTRAINT chk_treasury_kind CHECK (kind IN ('OPENING_CAPITAL', 'CAPITAL_INJECTION', 'OWNER_DRAW', 'CASH_TO_BANK', 'BANK_TO_CASH', 'CASH_SHORTAGE', 'CASH_SURPLUS')),
  CONSTRAINT chk_treasury_status CHECK (status IN ('DRAFT', 'POSTED', 'CANCELLED')),
  CONSTRAINT chk_treasury_amount CHECK (amount > 0),
  CONSTRAINT fk_treasury_src_acc FOREIGN KEY (source_account_id) REFERENCES accounts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_treasury_dst_acc FOREIGN KEY (destination_account_id) REFERENCES accounts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_treasury_src_shift FOREIGN KEY (source_shift_id) REFERENCES shifts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_treasury_dst_shift FOREIGN KEY (destination_shift_id) REFERENCES shifts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_treasury_evidence FOREIGN KEY (evidence_file_id) REFERENCES files (id) ON DELETE RESTRICT,
  CONSTRAINT fk_treasury_approval FOREIGN KEY (approval_id) REFERENCES approvals (id) ON DELETE RESTRICT,
  CONSTRAINT fk_treasury_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE bank_statement_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  bank_account_id BIGINT UNSIGNED NOT NULL,
  external_ref VARCHAR(191) COLLATE utf8mb4_0900_as_cs NOT NULL,
  value_date DATE NOT NULL,
  amount_signed DECIMAL(19,0) NOT NULL,
  description VARCHAR(500) NOT NULL,
  import_batch VARCHAR(64) NOT NULL,
  matched_status VARCHAR(24) NOT NULL DEFAULT 'UNMATCHED',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bank_stmt_acc_ref (bank_account_id, external_ref),
  KEY idx_bank_stmt_status_date (bank_account_id, matched_status, value_date),
  CONSTRAINT chk_bank_stmt_nonzero CHECK (amount_signed <> 0),
  CONSTRAINT chk_bank_stmt_status CHECK (matched_status IN ('UNMATCHED', 'PARTIALLY_MATCHED', 'MATCHED')),
  CONSTRAINT fk_bank_stmt_account FOREIGN KEY (bank_account_id) REFERENCES accounts (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ============================================================================
-- 5. AKUNTANSI DAN JURNAL (Section 6.6)
-- ============================================================================

CREATE TABLE journal_entries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  journal_no VARCHAR(64) NOT NULL,
  event_id BIGINT UNSIGNED NOT NULL,
  period_id BIGINT UNSIGNED NOT NULL,
  entry_date DATE NOT NULL,
  description VARCHAR(500) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'POSTED',
  posted_at DATETIME(6) NOT NULL,
  posted_by BIGINT UNSIGNED NOT NULL,
  reversal_of_id BIGINT UNSIGNED NULL,
  approval_id BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_journal_entries_no (journal_no),
  UNIQUE KEY uq_journal_entries_event (event_id),
  UNIQUE KEY uq_journal_entries_reversal (reversal_of_id),
  KEY idx_journal_entries_status_date_id (status, entry_date, id),
  KEY idx_journal_entries_period (period_id),
  CONSTRAINT chk_journal_entries_status CHECK (status IN ('POSTED')),
  CONSTRAINT fk_journal_entries_event FOREIGN KEY (event_id) REFERENCES business_events (id) ON DELETE RESTRICT,
  CONSTRAINT fk_journal_entries_period FOREIGN KEY (period_id) REFERENCES accounting_periods (id) ON DELETE RESTRICT,
  CONSTRAINT fk_journal_entries_posted_by FOREIGN KEY (posted_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_journal_entries_reversal FOREIGN KEY (reversal_of_id) REFERENCES journal_entries (id) ON DELETE RESTRICT,
  CONSTRAINT fk_journal_entries_approval FOREIGN KEY (approval_id) REFERENCES approvals (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE journal_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  journal_entry_id BIGINT UNSIGNED NOT NULL,
  line_no INT UNSIGNED NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  debit DECIMAL(19,0) NOT NULL DEFAULT 0,
  credit DECIMAL(19,0) NOT NULL DEFAULT 0,
  memo VARCHAR(255) NULL,
  cash_flow_class VARCHAR(24) NULL,
  shift_id BIGINT UNSIGNED NULL,
  order_id BIGINT UNSIGNED NULL,
  supplier_id BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_journal_lines_entry_line (journal_entry_id, line_no),
  KEY idx_journal_lines_account_entry (account_id, journal_entry_id),
  KEY idx_journal_lines_shift (shift_id),
  KEY idx_journal_lines_order (order_id),
  KEY idx_journal_lines_supplier (supplier_id),
  CONSTRAINT chk_journal_lines_one_side CHECK (
    (debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)
  ),
  CONSTRAINT chk_journal_lines_cf_class CHECK (
    cash_flow_class IS NULL OR cash_flow_class IN ('OPENING', 'OPERATING', 'INVESTING', 'FINANCING', 'INTERNAL_TRANSFER')
  ),
  CONSTRAINT fk_journal_lines_entry FOREIGN KEY (journal_entry_id) REFERENCES journal_entries (id) ON DELETE RESTRICT,
  CONSTRAINT fk_journal_lines_account FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_journal_lines_shift FOREIGN KEY (shift_id) REFERENCES shifts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_journal_lines_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
  CONSTRAINT fk_journal_lines_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE manual_adjustments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  document_no VARCHAR(64) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  business_date DATE NOT NULL,
  evidence_file_id BIGINT UNSIGNED NULL,
  requested_by BIGINT UNSIGNED NOT NULL,
  approval_id BIGINT UNSIGNED NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
  posted_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  row_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_manual_adj_doc_no (document_no),
  KEY idx_manual_adj_bdate (business_date, status),
  CONSTRAINT chk_manual_adj_status CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'POSTED', 'REJECTED', 'CANCELLED')),
  CONSTRAINT fk_manual_adj_evidence FOREIGN KEY (evidence_file_id) REFERENCES files (id) ON DELETE RESTRICT,
  CONSTRAINT fk_manual_adj_requested_by FOREIGN KEY (requested_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_manual_adj_approval FOREIGN KEY (approval_id) REFERENCES approvals (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE manual_adjustment_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  adjustment_id BIGINT UNSIGNED NOT NULL,
  line_no INT UNSIGNED NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  debit DECIMAL(19,0) NOT NULL DEFAULT 0,
  credit DECIMAL(19,0) NOT NULL DEFAULT 0,
  memo VARCHAR(255) NULL,
  cash_flow_class VARCHAR(24) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_manual_adj_lines_pair (adjustment_id, line_no),
  KEY idx_manual_adj_lines_acc (account_id),
  CONSTRAINT chk_manual_adj_lines_one_side CHECK (
    (debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)
  ),
  CONSTRAINT chk_manual_adj_lines_cf CHECK (
    cash_flow_class IS NULL OR cash_flow_class IN ('OPENING', 'OPERATING', 'INVESTING', 'FINANCING', 'INTERNAL_TRANSFER')
  ),
  CONSTRAINT fk_manual_adj_lines_adj FOREIGN KEY (adjustment_id) REFERENCES manual_adjustments (id) ON DELETE RESTRICT,
  CONSTRAINT fk_manual_adj_lines_acc FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE bank_matches (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  statement_line_id BIGINT UNSIGNED NOT NULL,
  journal_line_id BIGINT UNSIGNED NOT NULL,
  matched_amount DECIMAL(19,0) NOT NULL,
  matched_by BIGINT UNSIGNED NOT NULL,
  matched_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_bank_matches_pair (statement_line_id, journal_line_id),
  KEY idx_bank_matches_jl (journal_line_id),
  CONSTRAINT chk_bank_matches_amt CHECK (matched_amount > 0),
  CONSTRAINT fk_bank_matches_stmt FOREIGN KEY (statement_line_id) REFERENCES bank_statement_lines (id) ON DELETE RESTRICT,
  CONSTRAINT fk_bank_matches_jl FOREIGN KEY (journal_line_id) REFERENCES journal_lines (id) ON DELETE RESTRICT,
  CONSTRAINT fk_bank_matches_by FOREIGN KEY (matched_by) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ============================================================================
-- 6. IMUTABILITAS AUDIT LOG & JURNAL FINAL (Triggers)
-- ============================================================================

CREATE TRIGGER trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs bersifat permanen dan tidak boleh diubah';
END;

CREATE TRIGGER trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs bersifat permanen dan tidak boleh dihapus';
END;

CREATE TRIGGER trg_journal_entries_no_update
BEFORE UPDATE ON journal_entries
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'journal_entries yang sudah diposting tidak boleh diubah; gunakan jurnal pembalik';
END;

CREATE TRIGGER trg_journal_entries_no_delete
BEFORE DELETE ON journal_entries
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'journal_entries tidak boleh dihapus';
END;

CREATE TRIGGER trg_journal_lines_no_update
BEFORE UPDATE ON journal_lines
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'journal_lines tidak boleh diubah';
END;

CREATE TRIGGER trg_journal_lines_no_delete
BEFORE DELETE ON journal_lines
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'journal_lines tidak boleh dihapus';
END;

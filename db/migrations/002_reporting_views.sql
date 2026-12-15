-- Omon Omon POS — Migration 002: Reporting & Reconciliation Views
-- Semua laporan berasal dari jurnal berstatus POSTED dan mutasi subbuku (single source of truth)

CREATE OR REPLACE VIEW v_posted_journal_lines AS
SELECT
  je.id AS journal_entry_id,
  je.journal_no,
  je.entry_date,
  je.posted_at,
  je.description AS journal_description,
  je.posted_by,
  je.reversal_of_id,
  je.approval_id,
  be.id AS event_id,
  be.event_type,
  be.source_type,
  be.source_id,
  be.business_date,
  jl.id AS journal_line_id,
  jl.line_no,
  jl.account_id,
  a.code AS account_code,
  a.name AS account_name,
  a.class AS account_class,
  a.normal_side,
  a.is_cash_equivalent,
  a.is_control,
  jl.debit,
  jl.credit,
  jl.memo,
  jl.cash_flow_class,
  jl.shift_id,
  jl.order_id,
  jl.supplier_id
FROM journal_entries je
JOIN business_events be ON be.id = je.event_id
JOIN journal_lines jl ON jl.journal_entry_id = je.id
JOIN accounts a ON a.id = jl.account_id
WHERE je.status = 'POSTED';

CREATE OR REPLACE VIEW v_inventory_card AS
SELECT
  sm.id AS movement_id,
  sm.ingredient_id,
  i.sku,
  i.name AS ingredient_name,
  u.code AS base_unit_code,
  sm.event_id,
  be.event_type,
  be.source_type,
  be.source_id,
  sm.movement_type,
  sm.qty_delta,
  sm.value_delta,
  sm.unit_cost_snapshot,
  sm.qty_after,
  sm.value_after,
  sm.business_date,
  sm.occurred_at
FROM stock_movements sm
JOIN ingredients i ON i.id = sm.ingredient_id
JOIN units u ON u.id = i.base_unit_id
JOIN business_events be ON be.id = sm.event_id;

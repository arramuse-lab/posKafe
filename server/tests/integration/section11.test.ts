process.env.NODE_ENV = "test";
process.env.TARGET_DB = "test";

import { RowDataPacket } from "mysql2/promise";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, getPool, queryRows } from "../../src/config/db.js";
import { env } from "../../src/config/env.js";
import { resetTestDatabase } from "../../src/db/migrate.js";
import { runSection11DemoScenario } from "../../src/db/seedDemo.js";
import { seedMasterData } from "../../src/db/seedMaster.js";
import {
  getBalanceSheetReport,
  getDirectCashFlowReport,
  getInventoryReport,
  getJournalTurnoverReport,
  getProfitLossReport,
  getSubledgerReconciliation,
  getTrialBalanceReport
} from "../../src/modules/reports/reports.service.js";
import { computeShiftReconciliation } from "../../src/modules/shifts/shifts.service.js";

describe("Section 11 — Skenario Penerimaan Wajib Omon Omon POS (Real MySQL 8.4)", () => {
  const businessDate = "2026-12-15";
  let shiftId = "";

  beforeAll(async () => {
    expect(env.dbName).toBe("omon_omon_test");
    await resetTestDatabase("omon_omon_test");
    await seedMasterData("omon_omon_test");
    const res = await runSection11DemoScenario(businessDate);
    shiftId = res.shiftId;
    expect(res.alreadySeeded).toBe(false);
  });

  afterAll(async () => {
    await closePool();
  });

  it("produces exact Section 11.1 remaining stock quantities, values, and 100-portion COGS", async () => {
    const inv = await getInventoryReport(getPool(), businessDate, businessDate);
    const bySku = new Map(inv.items.map((i) => [i.sku, i]));

    // Ayam: 27 kg bought - 15 kg used = 12 kg (12,000 g), value Rp480.000, usage value Rp600.000
    expect(Number(bySku.get("BHN-AYAM")!.ending_qty)).toBe(12000);
    expect(bySku.get("BHN-AYAM")!.ending_value).toBe("480000");
    expect(bySku.get("BHN-AYAM")!.usage_value).toBe("600000");

    // Beras: 18 kg bought - 10 kg used = 8 kg (8,000 g), value Rp120.000, usage value Rp150.000
    expect(Number(bySku.get("BHN-BERAS")!.ending_qty)).toBe(8000);
    expect(bySku.get("BHN-BERAS")!.ending_value).toBe("120000");
    expect(bySku.get("BHN-BERAS")!.usage_value).toBe("150000");

    // Bumbu: 180 pkt bought - 100 pkt used = 80 pkt, value Rp200.000, usage value Rp250.000
    expect(Number(bySku.get("BHN-BUMBU")!.ending_qty)).toBe(80);
    expect(bySku.get("BHN-BUMBU")!.ending_value).toBe("200000");
    expect(bySku.get("BHN-BUMBU")!.usage_value).toBe("250000");

    // Total inventory ending value Rp800.000
    expect(inv.total_ending_value).toBe("800000");
  });

  it("matches every single Section 11.2 Profit & Loss, Balance Sheet, Cash Flow, and Shift metric to the exact rupiah", async () => {
    const pool = getPool();
    const pl = await getProfitLossReport(pool, businessDate, businessDate);
    const bs = await getBalanceSheetReport(pool, businessDate);
    const cf = await getDirectCashFlowReport(pool, businessDate, businessDate);
    const tb = await getTrialBalanceReport(pool, businessDate, businessDate);
    const recon = await getSubledgerReconciliation(pool, businessDate);
    const shiftRecon = await computeShiftReconciliation(pool, shiftId);

    // Profit & Loss
    expect(pl.summary.net_sales).toBe("2500000");
    expect(pl.summary.cogs).toBe("1000000");
    expect(pl.summary.gross_profit).toBe("1500000");
    expect(pl.summary.gross_margin_pct).toBe("60.00");
    expect(pl.summary.operating_expenses).toBe("406000");
    expect(pl.summary.net_profit).toBe("1094000");

    // Balance Sheet accounts
    const accBal = (code: string) =>
      [...bs.assets, ...bs.liabilities, ...bs.equity].find((a) => a.code === code)?.balance ?? "0";

    expect(accBal("1101")).toBe("4500000"); // Kas fisik & buku kas
    expect(accBal("1102")).toBe("1194000"); // Bank
    expect(accBal("1103")).toBe("0"); // Piutang pelanggan
    expect(accBal("1104")).toBe("300000"); // Piutang QRIS
    expect(accBal("1105")).toBe("800000"); // Persediaan bahan
    expect(accBal("2101")).toBe("600000"); // Utang pemasok
    expect(accBal("2102")).toBe("100000"); // Utang listrik
    expect(accBal("3101")).toBe("5000000"); // Modal pemilik

    // Balance Sheet totals
    expect(bs.totals.total_assets).toBe("6794000");
    expect(bs.totals.total_liabilities).toBe("700000");
    expect(bs.totals.total_equity).toBe("6094000");
    expect(bs.totals.total_liabilities_and_equity).toBe("6794000");
    expect(bs.totals.balance_difference).toBe("0");
    expect(bs.totals.is_balanced).toBe(true);

    // Direct Cash Flow
    expect(cf.opening_balance).toBe("5000000");
    expect(cf.net_cash_change).toBe("694000");
    expect(cf.ending_balance).toBe("5694000");
    expect(cf.reconciliation_diff).toBe("0");

    // Shift cash reconciliation
    expect(shiftRecon.shift.status).toBe("CLOSED");
    expect(shiftRecon.cash_drawer.expected_cash).toBe("4500000");
    expect(shiftRecon.cash_drawer.counted_cash).toBe("4500000");
    expect(shiftRecon.cash_drawer.variance).toBe("0");

    // Trial balance & all 6 subledger reconciliations === Rp0 diff
    expect(tb.is_balanced).toBe(true);
    expect(recon.all_subledgers_matched).toBe(true);
    for (const chk of recon.checks) {
      expect(chk.diff).toBe("0");
    }
  });

  it("reconciles detailed journal turnover (Rp14.400.000) vs condensed Page 4 diagram (Rp11.900.000) via 1103 clearing (Rp2.500.000)", async () => {
    const turnover = await getJournalTurnoverReport(getPool(), businessDate, businessDate);
    expect(turnover.is_balanced).toBe(true);
    expect(turnover.detailed_total_debit).toBe("14400000");
    expect(turnover.detailed_total_credit).toBe("14400000");
    expect(turnover.ar_customer_offset_turnover).toBe("2500000");
    expect(turnover.condensed_diagram_debit).toBe("11900000");
    expect(turnover.condensed_diagram_credit).toBe("11900000");

    // Verify all 10 orders have unique immutable receipts
    const receipts = await queryRows<RowDataPacket>(getPool(), `SELECT id, receipt_no FROM receipts`);
    expect(receipts.length).toBe(10);
  });
});

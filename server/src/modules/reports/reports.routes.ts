import { Router } from "express";
import { RowDataPacket } from "mysql2/promise";
import { getPool, queryOne } from "../../config/db.js";
import { authenticateSession, requirePermission } from "../../middleware/auth.js";
import { notFound, unprocessable } from "../../utils/errors.js";
import { businessDateJakarta } from "../../utils/time.js";
import { listOutstandingQrisPayments } from "../qris/qris.service.js";
import {
  buildExportMeta,
  generatePdfBuffer,
  generateXlsxBuffer,
  TabularExport
} from "./reports.export.js";
import {
  getBalanceSheetReport,
  getDirectCashFlowReport,
  getGeneralLedgerReport,
  getInventoryReport,
  getJournalTurnoverReport,
  getOwnerDashboard,
  getPayablesAgingReport,
  getProfitLossReport,
  getSalesAndMarginReport,
  getSubledgerReconciliation,
  getTrialBalanceReport
} from "./reports.service.js";

export const reportsRouter = Router();

function dateRangeParams(query: Record<string, unknown>) {
  const today = businessDateJakarta();
  const from = typeof query.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(query.from) ? query.from : today;
  const to = typeof query.to === "string" && /^\d{4}-\d{2}-\d{2}$/.test(query.to) ? query.to : today;
  const asOf = typeof query.as_of === "string" && /^\d{4}-\d{2}-\d{2}$/.test(query.as_of) ? query.as_of : to;
  return { from, to, asOf };
}

async function computeNamedReport(name: string, query: Record<string, unknown>) {
  const pool = getPool();
  const { from, to, asOf } = dateRangeParams(query);

  switch (name) {
    case "dashboard":
      return { title: "Dashboard Pemilik", data: await getOwnerDashboard(pool, from, to), from, to };
    case "sales":
    case "cogs-margin":
      return {
        title: name === "sales" ? "Laporan Penjualan" : "Laporan HPP dan Margin",
        data: await getSalesAndMarginReport(pool, from, to),
        from,
        to
      };
    case "purchases-payables":
      return {
        title: "Laporan Pembelian & Umur Utang",
        data: await getPayablesAgingReport(pool, asOf),
        asOf
      };
    case "inventory":
      return { title: "Laporan Persediaan Bahan", data: await getInventoryReport(pool, from, to), from, to };
    case "journals-turnover":
      return { title: "Ringkasan Perputaran Jurnal", data: await getJournalTurnoverReport(pool, from, to), from, to };
    case "general-ledger":
      return {
        title: "Buku Besar",
        data: await getGeneralLedgerReport(pool, {
          accountId: typeof query.account_id === "string" ? query.account_id : undefined,
          accountCode: typeof query.account_code === "string" ? query.account_code : undefined,
          from,
          to
        }),
        from,
        to
      };
    case "trial-balance":
      return { title: "Neraca Saldo", data: await getTrialBalanceReport(pool, from, to), from, to };
    case "profit-loss":
      return { title: "Laporan Laba Rugi", data: await getProfitLossReport(pool, from, to), from, to };
    case "balance-sheet":
      return { title: "Neraca (Laporan Posisi Keuangan)", data: await getBalanceSheetReport(pool, asOf), asOf };
    case "cash-flow":
      return { title: "Laporan Arus Kas Langsung", data: await getDirectCashFlowReport(pool, from, to), from, to };
    case "qris-reconciliation":
      return {
        title: "Rekonsiliasi Piutang QRIS",
        data: { as_of: asOf, items: await listOutstandingQrisPayments(pool, asOf) },
        asOf
      };
    case "reconciliation":
      return { title: "Rekonsiliasi Buku Pembantu & Buku Besar", data: await getSubledgerReconciliation(pool, asOf), asOf };
    default:
      throw notFound(`Laporan '${name}' tidak dikenali`);
  }
}

function toTabularExport(name: string, data: any): TabularExport {
  if (name === "profit-loss") {
    const rows = [
      ...data.sections.revenue.map((r: any) => ({ group: "Pendapatan", code: r.code, name: r.name, amount: r.amount })),
      ...data.sections.cogs.map((r: any) => ({ group: "HPP", code: r.code, name: r.name, amount: r.amount })),
      ...data.sections.expenses.map((r: any) => ({ group: "Beban Operasional", code: r.code, name: r.name, amount: r.amount })),
      ...data.sections.other_income.map((r: any) => ({ group: "Pendapatan Lain", code: r.code, name: r.name, amount: r.amount }))
    ];
    return {
      sheetName: "Laba Rugi",
      headers: [
        { key: "group", label: "Kelompok", type: "text" },
        { key: "code", label: "Kode", type: "text" },
        { key: "name", label: "Nama Akun", type: "text" },
        { key: "amount", label: "Jumlah (Rp)", type: "money" }
      ],
      rows,
      summaryRows: [
        { label: "Penjualan Bersih", value: data.summary.net_sales, isMoney: true },
        { label: "HPP Bahan Langsung", value: data.summary.cogs, isMoney: true },
        { label: "Laba Kotor", value: data.summary.gross_profit, isMoney: true },
        { label: "Total Beban Operasional", value: data.summary.operating_expenses, isMoney: true },
        { label: "Laba/(Rugi) Periode", value: data.summary.net_profit, isMoney: true }
      ]
    };
  }

  if (name === "balance-sheet") {
    const rows = [
      ...data.assets.map((r: any) => ({ group: "Aset", code: r.code, name: r.name, balance: r.balance })),
      ...data.liabilities.map((r: any) => ({ group: "Liabilitas", code: r.code, name: r.name, balance: r.balance })),
      ...data.equity.map((r: any) => ({ group: "Ekuitas", code: r.code, name: r.name, balance: r.balance }))
    ];
    return {
      sheetName: "Neraca",
      headers: [
        { key: "group", label: "Kelompok", type: "text" },
        { key: "code", label: "Kode", type: "text" },
        { key: "name", label: "Akun", type: "text" },
        { key: "balance", label: "Saldo (Rp)", type: "money" }
      ],
      rows,
      summaryRows: [
        { label: "Total Aset", value: data.totals.total_assets, isMoney: true },
        { label: "Total Liabilitas", value: data.totals.total_liabilities, isMoney: true },
        { label: "Total Ekuitas", value: data.totals.total_equity, isMoney: true },
        { label: "Total Liabilitas & Ekuitas", value: data.totals.total_liabilities_and_equity, isMoney: true },
        { label: "Selisih Neraca", value: data.totals.balance_difference, isMoney: true }
      ]
    };
  }

  if (name === "trial-balance") {
    return {
      sheetName: "Neraca Saldo",
      headers: [
        { key: "code", label: "Kode", type: "text" },
        { key: "name", label: "Nama Akun", type: "text" },
        { key: "opening_debit", label: "Awal (D)", type: "money" },
        { key: "opening_credit", label: "Awal (K)", type: "money" },
        { key: "mutation_debit", label: "Mutasi (D)", type: "money" },
        { key: "mutation_credit", label: "Mutasi (K)", type: "money" },
        { key: "ending_debit", label: "Akhir (D)", type: "money" },
        { key: "ending_credit", label: "Akhir (K)", type: "money" }
      ],
      rows: data.accounts,
      summaryRows: [
        { label: "Total Saldo Akhir Debit", value: data.totals.ending_debit, isMoney: true },
        { label: "Total Saldo Akhir Kredit", value: data.totals.ending_credit, isMoney: true },
        { label: "Selisih", value: data.totals.ending_diff, isMoney: true }
      ]
    };
  }

  if (name === "cash-flow") {
    const rows = [
      ...data.operating.items.map((i: any) => ({ cat: "Operasi", ...i })),
      ...data.investing.items.map((i: any) => ({ cat: "Investasi", ...i })),
      ...data.financing.items.map((i: any) => ({ cat: "Pendanaan", ...i }))
    ];
    return {
      sheetName: "Arus Kas",
      headers: [
        { key: "cat", label: "Aktivitas", type: "text" },
        { key: "event_type", label: "Jenis Transaksi", type: "text" },
        { key: "inflow", label: "Masuk (Rp)", type: "money" },
        { key: "outflow", label: "Keluar (Rp)", type: "money" },
        { key: "net", label: "Neto (Rp)", type: "money" }
      ],
      rows,
      summaryRows: [
        { label: "Saldo Kas & Bank Awal", value: data.opening_balance, isMoney: true },
        { label: "Kenaikan/(Penurunan) Bersih", value: data.net_cash_change, isMoney: true },
        { label: "Saldo Kas & Bank Akhir", value: data.ending_balance, isMoney: true }
      ]
    };
  }

  if (name === "inventory") {
    return {
      sheetName: "Persediaan",
      headers: [
        { key: "sku", label: "SKU", type: "text" },
        { key: "name", label: "Nama Bahan", type: "text" },
        { key: "unit_code", label: "Satuan", type: "text" },
        { key: "opening_qty", label: "Qty Awal", type: "number" },
        { key: "purchase_qty", label: "Masuk Beli", type: "number" },
        { key: "usage_qty", label: "Pakai Resep", type: "number" },
        { key: "ending_qty", label: "Qty Akhir", type: "number" },
        { key: "ending_value", label: "Nilai Akhir (Rp)", type: "money" }
      ],
      rows: data.items,
      summaryRows: [{ label: "Total Nilai Persediaan", value: data.total_ending_value, isMoney: true }]
    };
  }

  if (name === "sales" || name === "cogs-margin") {
    return {
      sheetName: "Penjualan & Margin",
      headers: [
        { key: "menu_name", label: "Menu", type: "text" },
        { key: "category_name", label: "Kategori", type: "text" },
        { key: "qty_served", label: "Porsi", type: "number" },
        { key: "net_sales", label: "Penjualan Bersih", type: "money" },
        { key: "cogs", label: "HPP", type: "money" },
        { key: "gross_profit", label: "Laba Kotor", type: "money" },
        { key: "margin_pct", label: "Margin (%)", type: "text" }
      ],
      rows: data.by_menu,
      summaryRows: [
        { label: "Total Penjualan Bersih", value: data.summary.net_sales, isMoney: true },
        { label: "Total HPP", value: data.summary.cogs, isMoney: true },
        { label: "Total Laba Kotor", value: data.summary.gross_profit, isMoney: true }
      ]
    };
  }

  if (name === "general-ledger") {
    return {
      sheetName: "Buku Besar",
      headers: [
        { key: "entry_date", label: "Tanggal", type: "text" },
        { key: "journal_no", label: "No. Jurnal", type: "text" },
        { key: "description", label: "Uraian", type: "text" },
        { key: "debit", label: "Debit (Rp)", type: "money" },
        { key: "credit", label: "Kredit (Rp)", type: "money" },
        { key: "running_balance", label: "Saldo Berjalan", type: "money" }
      ],
      rows: data.entries,
      summaryRows: [
        { label: "Saldo Awal", value: data.opening_balance, isMoney: true },
        { label: "Saldo Akhir", value: data.ending_balance, isMoney: true }
      ]
    };
  }

  if (name === "purchases-payables") {
    const rows = [...data.supplier_payables, ...data.expense_payables];
    return {
      sheetName: "Pembelian & Utang",
      headers: [
        { key: "doc_no", label: "No. Dokumen", type: "text" },
        { key: "counterparty", label: "Pemasok / Penerima", type: "text" },
        { key: "due_date", label: "Jatuh Tempo", type: "text" },
        { key: "total_amount", label: "Total (Rp)", type: "money" },
        { key: "paid_as_of", label: "Dibayar (Rp)", type: "money" },
        { key: "remaining_as_of", label: "Sisa Utang (Rp)", type: "money" },
        { key: "aging_bucket", label: "Umur Utang", type: "text" }
      ],
      rows,
      summaryRows: [
        { label: "Total Utang Pemasok", value: data.totals.supplier_payable_total, isMoney: true },
        { label: "Total Utang Beban", value: data.totals.expense_payable_total, isMoney: true },
        { label: "Total Utang Keseluruhan", value: data.totals.grand_payable_total, isMoney: true }
      ]
    };
  }

  // Fallback for qris-reconciliation / reconciliation
  const list = data.items || data.checks || [];
  return {
    sheetName: "Rekonsiliasi",
    headers: Object.keys(list[0] || { info: "" }).map((k) => ({
      key: k,
      label: k,
      type: k.includes("amount") || k.includes("balance") || k.includes("diff") || k.includes("gross") || k.includes("net") || k.includes("fee")
        ? "money"
        : "text"
    })),
    rows: list
  };
}

reportsRouter.get(
  "/reports/:name",
  authenticateSession,
  requirePermission("reports.view"),
  async (req, res, next) => {
    try {
      const result = await computeNamedReport(req.params.name, req.query as Record<string, unknown>);
      res.json({ data: result.data });
    } catch (err) {
      next(err);
    }
  }
);

reportsRouter.get(
  "/reports/:name/export",
  authenticateSession,
  requirePermission("reports.export"),
  async (req, res, next) => {
    try {
      const format = String(req.query.format || "xlsx").toLowerCase();
      if (format !== "pdf" && format !== "xlsx") {
        throw unprocessable("Format ekspor harus 'pdf' atau 'xlsx'", "INVALID_EXPORT_FORMAT");
      }

      const result = await computeNamedReport(req.params.name, req.query as Record<string, unknown>);
      const settings = await queryOne<RowDataPacket>(
        getPool(),
        `SELECT name, address FROM restaurant_settings ORDER BY id ASC LIMIT 1`
      );
      const meta = buildExportMeta(
        result.title,
        settings ? { name: String(settings.name), address: String(settings.address) } : null,
        result.from,
        result.to,
        result.asOf,
        req.user!.fullName
      );
      const tabular = toTabularExport(req.params.name, result.data);

      const safeFilename = `omon-omon-${req.params.name}-${result.asOf || result.to || "report"}`;
      if (format === "pdf") {
        const buf = await generatePdfBuffer(meta, tabular);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${safeFilename}.pdf"`);
        res.send(buf);
      } else {
        const buf = await generateXlsxBuffer(meta, tabular);
        res.setHeader(
          "Content-Type",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        res.setHeader("Content-Disposition", `attachment; filename="${safeFilename}.xlsx"`);
        res.send(buf);
      }
    } catch (err) {
      next(err);
    }
  }
);

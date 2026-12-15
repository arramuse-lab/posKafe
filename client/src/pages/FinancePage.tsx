import React, { useCallback, useEffect, useState } from "react";
import { ArrowRight, Download, FileSpreadsheet, Lock, Plus, RefreshCw } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch, generateIdempotencyKey, IS_STATIC_DEMO } from "../lib/api";
import { formatDateId, formatDateTimeWib, formatRupiah } from "../lib/format";
import {
  EmptyState,
  ErrorBanner,
  LoadingState,
  Modal,
  StatusBadge,
  SuccessBanner
} from "../components/UiPrimitives";

export type FinanceTab =
  | "purchases"
  | "payables"
  | "expenses"
  | "treasury"
  | "qris"
  | "journals"
  | "general-ledger"
  | "trial-balance"
  | "profit-loss"
  | "balance-sheet"
  | "cash-flow"
  | "reconciliation";

const TABS: Array<{ id: FinanceTab; label: string }> = [
  { id: "balance-sheet", label: "Neraca" },
  { id: "profit-loss", label: "Laba Rugi" },
  { id: "cash-flow", label: "Arus Kas" },
  { id: "trial-balance", label: "Neraca Saldo" },
  { id: "general-ledger", label: "Buku Besar" },
  { id: "journals", label: "Jurnal Umum" },
  { id: "reconciliation", label: "Rekonsiliasi & Periode" },
  { id: "purchases", label: "Pembelian" },
  { id: "payables", label: "Utang & Umur" },
  { id: "expenses", label: "Beban" },
  { id: "qris", label: "QRIS & Pencairan" },
  { id: "treasury", label: "Kas, Bank & Modal" }
];

export const FinancePage: React.FC<{
  initialTab?: string;
  onDrilldownInventory?: () => void;
}> = ({ initialTab, onDrilldownInventory }) => {
  const { can } = useAuth();
  const [tab, setTab] = useState<FinanceTab>(
    TABS.some((t) => t.id === initialTab) ? (initialTab as FinanceTab) : "balance-sheet"
  );
  const [from, setFrom] = useState("2026-12-15");
  const [to, setTo] = useState("2026-12-15");
  const [selectedAccCode, setSelectedAccCode] = useState("1101");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Reference data
  const [accounts, setAccounts] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [ingredients, setIngredients] = useState<any[]>([]);
  const [currentShift, setCurrentShift] = useState<any>(null);

  // Tab payloads
  const [tabData, setTabData] = useState<any>(null);
  const [turnoverData, setTurnoverData] = useState<any>(null);
  const [periods, setPeriods] = useState<any[]>([]);

  // Create modals
  const [purchaseModal, setPurchaseModal] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState("");
  const [poInvoiceNo, setPoInvoiceNo] = useState("");
  const [poIngId, setPoIngId] = useState("");
  const [poUnitId, setPoUnitId] = useState("");
  const [poQty, setPoQty] = useState("10");
  const [poPrice, setPoPrice] = useState("40000");
  const [poPaid, setPoPaid] = useState("0");
  const [poPayAccId, setPoPayAccId] = useState("");
  const [poBDate, setPoBDate] = useState("2026-12-15");

  const [expenseModal, setExpenseModal] = useState(false);
  const [expAccId, setExpAccId] = useState("");
  const [expPayee, setExpPayee] = useState("");
  const [expDesc, setExpDesc] = useState("");
  const [expTotal, setExpTotal] = useState("100000");
  const [expPaid, setExpPaid] = useState("0");
  const [expPayAccId, setExpPayAccId] = useState("");
  const [expBDate, setExpBDate] = useState("2026-12-15");

  const [payPayableTarget, setPayPayableTarget] = useState<any>(null);
  const [ppAmount, setPpAmount] = useState("");
  const [ppAccId, setPpAccId] = useState("");

  const [treasuryModal, setTreasuryModal] = useState(false);
  const [trKind, setTrKind] = useState("CASH_TO_BANK");
  const [trAmount, setTrAmount] = useState("500000");
  const [trReason, setTrReason] = useState("Setoran kas laci ke rekening bank");

  const loadRefs = useCallback(async () => {
    try {
      const [aRes, sRes, iRes, shRes] = await Promise.all([
        apiFetch<{ data: any[] }>("/accounts"),
        apiFetch<{ data: any[] }>("/suppliers"),
        apiFetch<{ data: any[] }>("/ingredients"),
        apiFetch<{ data: any }>("/shifts/current").catch(() => ({ data: null }))
      ]);
      setAccounts(aRes.data);
      setSuppliers(sRes.data);
      setIngredients(iRes.data);
      setCurrentShift(shRes.data);

      const bankAcc = aRes.data.find((a) => a.code === "1102");
      const salaryAcc = aRes.data.find((a) => a.code === "6101");
      if (bankAcc) {
        setPoPayAccId((prev) => prev || bankAcc.id);
        setExpPayAccId((prev) => prev || bankAcc.id);
        setPpAccId((prev) => prev || bankAcc.id);
      }
      if (salaryAcc) setExpAccId((prev) => prev || salaryAcc.id);
      if (sRes.data.length > 0) setPoSupplierId((prev) => prev || sRes.data[0].id);
      if (iRes.data.length > 0) {
        setPoIngId((prev) => prev || iRes.data[0].id);
        if (iRes.data[0].units?.length > 0) {
          setPoUnitId((prev) => prev || iRes.data[0].units[0].unit_id);
        }
      }
    } catch {
      // non-fatal for limited roles
    }
  }, []);

  useEffect(() => {
    loadRefs();
  }, [loadRefs]);

  const loadTab = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (tab === "balance-sheet") {
        const res = await apiFetch<{ data: any }>(`/reports/balance-sheet?as_of=${to}`);
        setTabData(res.data);
      } else if (tab === "profit-loss") {
        const res = await apiFetch<{ data: any }>(`/reports/profit-loss?from=${from}&to=${to}`);
        setTabData(res.data);
      } else if (tab === "cash-flow") {
        const res = await apiFetch<{ data: any }>(`/reports/cash-flow?from=${from}&to=${to}`);
        setTabData(res.data);
      } else if (tab === "trial-balance") {
        const res = await apiFetch<{ data: any }>(`/reports/trial-balance?from=${from}&to=${to}`);
        setTabData(res.data);
      } else if (tab === "general-ledger") {
        const res = await apiFetch<{ data: any }>(
          `/reports/general-ledger?account_code=${selectedAccCode}&from=${from}&to=${to}`
        );
        setTabData(res.data);
      } else if (tab === "journals") {
        const [jRes, tRes] = await Promise.all([
          apiFetch<{ data: any[] }>(`/journals?from=${from}&to=${to}`),
          apiFetch<{ data: any }>(`/reports/journals-turnover?from=${from}&to=${to}`)
        ]);
        setTabData(jRes.data);
        setTurnoverData(tRes.data);
      } else if (tab === "reconciliation") {
        const [rRes, pRes] = await Promise.all([
          apiFetch<{ data: any }>(`/reports/reconciliation?as_of=${to}`),
          apiFetch<{ data: any[] }>("/periods")
        ]);
        setTabData(rRes.data);
        setPeriods(pRes.data);
      } else if (tab === "purchases") {
        const res = await apiFetch<{ data: any[] }>("/purchases");
        setTabData(res.data);
      } else if (tab === "payables") {
        const res = await apiFetch<{ data: any }>(`/reports/purchases-payables?as_of=${to}`);
        setTabData(res.data);
      } else if (tab === "expenses") {
        const res = await apiFetch<{ data: any[] }>("/expenses");
        setTabData(res.data);
      } else if (tab === "qris") {
        const [oRes, sRes, nRes] = await Promise.all([
          apiFetch<{ data: any[] }>(`/qris/outstanding?as_of=${to}&include_settled=true`),
          apiFetch<{ data: any[] }>("/qris/settlements"),
          apiFetch<{ data: any[] }>("/payment-notifications")
        ]);
        setTabData({ outstanding: oRes.data, settlements: sRes.data, notifications: nRes.data });
      } else if (tab === "treasury") {
        const res = await apiFetch<{ data: any[] }>("/treasury-transactions");
        setTabData(res.data);
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [tab, from, to, selectedAccCode]);

  useEffect(() => {
    loadTab();
  }, [loadTab]);

  const exportUrl = (reportName: string, format: "pdf" | "xlsx") => {
    const qs =
      reportName === "balance-sheet" || reportName === "purchases-payables" || reportName === "reconciliation"
        ? `as_of=${to}&format=${format}`
        : `from=${from}&to=${to}&account_code=${selectedAccCode}&format=${format}`;
    return `/api/v1/reports/${reportName}/export?${qs}`;
  };

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const cashDrawerAcc = accounts.find((a) => a.code === "1101");
      const usesCashDrawer = Number(poPaid) > 0 && poPayAccId === cashDrawerAcc?.id;
      await apiFetch("/purchases", {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("po-create"),
        body: {
          supplier_id: poSupplierId,
          supplier_invoice_no: poInvoiceNo,
          business_date: poBDate,
          due_date: poBDate,
          paid_at_posting: poPaid,
          payment_account_id: Number(poPaid) > 0 ? poPayAccId : null,
          shift_id: usesCashDrawer ? currentShift?.shift?.id || null : null,
          post_immediately: true,
          items: [
            {
              ingredient_id: poIngId,
              unit_id: poUnitId,
              qty_bought: poQty,
              unit_price: poPrice
            }
          ]
        }
      });
      setPurchaseModal(false);
      setPoInvoiceNo("");
      setNotice("Faktur pembelian berhasil diposting ke persediaan (WAC) dan jurnal akuntansi.");
      await loadTab();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const cashDrawerAcc = accounts.find((a) => a.code === "1101");
      const usesCashDrawer = Number(expPaid) > 0 && expPayAccId === cashDrawerAcc?.id;
      await apiFetch("/expenses", {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("exp-create"),
        body: {
          expense_account_id: expAccId,
          payee: expPayee,
          description: expDesc,
          business_date: expBDate,
          due_date: expBDate,
          total_amount: expTotal,
          paid_at_posting: expPaid,
          payment_account_id: Number(expPaid) > 0 ? expPayAccId : null,
          shift_id: usesCashDrawer ? currentShift?.shift?.id || null : null,
          post_immediately: true
        }
      });
      setExpenseModal(false);
      setExpPayee("");
      setExpDesc("");
      setNotice("Beban berhasil diakui dan diposting ke buku besar.");
      await loadTab();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const handlePayPayable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payPayableTarget) return;
    setBusy(true);
    setError(null);
    try {
      const cashDrawerAcc = accounts.find((a) => a.code === "1101");
      const usesCashDrawer = ppAccId === cashDrawerAcc?.id;
      await apiFetch("/payable-payments", {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("pp-pay"),
        body: {
          purchase_id: payPayableTarget.type === "PURCHASE" ? payPayableTarget.id : null,
          expense_id: payPayableTarget.type === "EXPENSE" ? payPayableTarget.id : null,
          amount: ppAmount,
          payment_account_id: ppAccId,
          shift_id: usesCashDrawer ? currentShift?.shift?.id || null : null,
          business_date: to
        }
      });
      setPayPayableTarget(null);
      setNotice("Pelunasan utang berhasil diposting. Beban awal tidak tercatat ganda.");
      await loadTab();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTreasury = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/treasury-transactions", {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("treasury"),
        body: {
          kind: trKind,
          amount: trAmount,
          business_date: to,
          source_shift_id: trKind === "CASH_TO_BANK" ? currentShift?.shift?.id || null : null,
          destination_shift_id: trKind === "BANK_TO_CASH" ? currentShift?.shift?.id || null : null,
          reason: trReason
        }
      });
      setTreasuryModal(false);
      setNotice("Transaksi kas/bank/modal berhasil diposting.");
      await loadTab();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleClosePeriod = async (periodId: string) => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/periods/${periodId}/close`, { method: "POST" });
      setNotice("Periode akuntansi berhasil dikunci setelah verifikasi neraca saldo.");
      await loadTab();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const drillToLedger = (accountCode: string) => {
    if (accountCode === "1105" && onDrilldownInventory) {
      onDrilldownInventory();
      return;
    }
    setSelectedAccCode(accountCode);
    setTab("general-ledger");
  };

  const selectedIngredientObj = ingredients.find((i) => i.id === poIngId);
  const cashBankAccounts = accounts.filter((a) => a.is_cash_equivalent);
  const expenseAccounts = accounts.filter((a) => a.class === "EXPENSE" || a.code === "1106" || a.code === "1201");

  const exportableReportMap: Partial<Record<FinanceTab, string>> = {
    "balance-sheet": "balance-sheet",
    "profit-loss": "profit-loss",
    "cash-flow": "cash-flow",
    "trial-balance": "trial-balance",
    "general-ledger": "general-ledger",
    payables: "purchases-payables"
  };

  const activeExportKey = exportableReportMap[tab];

  return (
    <div className="space-y-4">
      {/* Header & Period Filters */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold m-0">Keuangan &amp; Laporan Akuntansi</h1>
          <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
            Seluruh laporan dihasilkan dari jurnal berstatus POSTED dan dapat ditelusuri sampai ke bukti transaksi.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor="fin-from" className="field-label">Dari Tanggal</label>
            <input id="fin-from" type="date" className="field-input" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label htmlFor="fin-to" className="field-label">Sampai / Per Tanggal</label>
            <input id="fin-to" type="date" className="field-input" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <button type="button" className="btn btn-primary" onClick={loadTab}>
            <RefreshCw size={14} aria-hidden="true" /> Muat
          </button>
          {activeExportKey && can("reports.export") && (
            IS_STATIC_DEMO ? (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => window.print()}
                >
                  <Download size={14} aria-hidden="true" /> Cetak / PDF
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={!tabData}
                  onClick={async () => {
                    if (!tabData) return;
                    const { exportStaticReportCsv } = await import("../lib/staticDemoApi");
                    exportStaticReportCsv(activeExportKey, tabData);
                  }}
                >
                  <FileSpreadsheet size={14} aria-hidden="true" /> Ekspor CSV
                </button>
              </>
            ) : (
              <>
                <a
                  href={exportUrl(activeExportKey, "pdf")}
                  className="btn btn-secondary"
                  download
                >
                  <Download size={14} aria-hidden="true" /> PDF A4
                </a>
                <a
                  href={exportUrl(activeExportKey, "xlsx")}
                  className="btn btn-secondary"
                  download
                >
                  <FileSpreadsheet size={14} aria-hidden="true" /> Excel
                </a>
              </>
            )
          )}
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Modul keuangan dan laporan">
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`fin-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`btn btn-sm ${tab === t.id ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={notice} onDismiss={() => setNotice(null)} />

      {loading ? (
        <LoadingState label="Menyusun data akuntansi dari jurnal..." />
      ) : !tabData ? (
        <EmptyState title="Data tidak tersedia" />
      ) : tab === "balance-sheet" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="sheet overflow-hidden">
              <div className="px-4 py-3 font-bold text-sm" style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}>
                ASET — Per {formatDateId(tabData.as_of)} (Klik baris untuk menelusuri)
              </div>
              <div className="table-wrap">
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>Kode</th>
                      <th>Nama Akun</th>
                      <th className="money">Saldo (Rp)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tabData.assets.map((a: any) => (
                      <tr key={a.code}>
                        <td className="mono font-semibold">{a.code}</td>
                        <td>
                          <button
                            type="button"
                            className="underline text-left font-medium"
                            style={{ color: "var(--accent)", background: "none", border: "none", padding: 0, cursor: "pointer" }}
                            onClick={() => drillToLedger(a.code)}
                          >
                            {a.name} {a.code === "1105" ? "→ Kartu Stok" : "→ Buku Besar"}
                          </button>
                        </td>
                        <td className="money font-bold">{formatRupiah(a.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{ backgroundColor: "var(--bg-subtle)" }}>
                      <td colSpan={2} className="font-extrabold">TOTAL ASET</td>
                      <td className="money font-extrabold">{formatRupiah(tabData.totals.total_assets)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>

            <section className="sheet overflow-hidden">
              <div className="px-4 py-3 font-bold text-sm" style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}>
                LIABILITAS &amp; EKUITAS — Per {formatDateId(tabData.as_of)}
              </div>
              <div className="table-wrap">
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>Kode</th>
                      <th>Nama Akun</th>
                      <th className="money">Saldo (Rp)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tabData.liabilities.map((l: any) => (
                      <tr key={l.code}>
                        <td className="mono font-semibold">{l.code}</td>
                        <td>
                          <button
                            type="button"
                            className="underline text-left font-medium"
                            style={{ color: "var(--accent)", background: "none", border: "none", padding: 0, cursor: "pointer" }}
                            onClick={() => drillToLedger(l.code)}
                          >
                            {l.name}
                          </button>
                        </td>
                        <td className="money font-bold">{formatRupiah(l.balance)}</td>
                      </tr>
                    ))}
                    <tr style={{ backgroundColor: "var(--bg-subtle)" }}>
                      <td colSpan={2} className="font-bold">Subtotal Liabilitas</td>
                      <td className="money font-bold">{formatRupiah(tabData.totals.total_liabilities)}</td>
                    </tr>
                    {tabData.equity.map((eq: any) => (
                      <tr key={eq.code}>
                        <td className="mono font-semibold">{eq.code}</td>
                        <td>{eq.name}</td>
                        <td className="money font-bold">{formatRupiah(eq.balance)}</td>
                      </tr>
                    ))}
                    <tr style={{ backgroundColor: "var(--bg-subtle)" }}>
                      <td colSpan={2} className="font-bold">Subtotal Ekuitas</td>
                      <td className="money font-bold">{formatRupiah(tabData.totals.total_equity)}</td>
                    </tr>
                  </tbody>
                  <tfoot>
                    <tr style={{ backgroundColor: "var(--accent-soft)" }}>
                      <td colSpan={2} className="font-extrabold">TOTAL LIABILITAS &amp; EKUITAS</td>
                      <td className="money font-extrabold">{formatRupiah(tabData.totals.total_liabilities_and_equity)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          </div>

          <div className="sheet px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              Selisih Persamaan Neraca (Aset − Liabilitas − Ekuitas):{" "}
              <strong className="mono">{formatRupiah(tabData.totals.balance_difference)}</strong>
            </span>
            <StatusBadge
              status={tabData.totals.is_balanced ? "APPROVED" : "REJECTED"}
              customLabel={tabData.totals.is_balanced ? "Neraca Seimbang" : "Tidak Seimbang"}
            />
          </div>
        </div>
      ) : tab === "profit-loss" ? (
        <section className="sheet overflow-hidden">
          <div className="px-4 py-3 font-bold text-sm" style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}>
            Laporan Laba Rugi — {formatDateId(tabData.from)} s.d. {formatDateId(tabData.to)}
          </div>
          <div className="table-wrap">
            <table className="ledger-table">
              <tbody>
                <tr><td colSpan={2} className="font-bold" style={{ backgroundColor: "var(--bg-subtle)" }}>PENDAPATAN</td></tr>
                <tr><td>Penjualan Bruto (4101)</td><td className="money">{formatRupiah(tabData.summary.gross_sales)}</td></tr>
                <tr><td>Diskon Penjualan (4102)</td><td className="money">-{formatRupiah(tabData.summary.sales_discounts)}</td></tr>
                <tr><td>Retur &amp; Koreksi Penjualan (4103)</td><td className="money">-{formatRupiah(tabData.summary.sales_returns)}</td></tr>
                <tr className="font-bold"><td>Penjualan Bersih</td><td className="money">{formatRupiah(tabData.summary.net_sales)}</td></tr>
                <tr><td>Harga Pokok Penjualan — Bahan Langsung (5101)</td><td className="money">-{formatRupiah(tabData.summary.cogs)}</td></tr>
                <tr className="font-extrabold" style={{ backgroundColor: "var(--accent-soft)" }}>
                  <td>LABA KOTOR (Margin {tabData.summary.gross_margin_pct ?? "-"}%)</td>
                  <td className="money">{formatRupiah(tabData.summary.gross_profit)}</td>
                </tr>
                <tr><td colSpan={2} className="font-bold" style={{ backgroundColor: "var(--bg-subtle)" }}>BEBAN OPERASIONAL</td></tr>
                {tabData.sections.expenses.map((ex: any) => (
                  <tr key={ex.code}>
                    <td>{ex.code} — {ex.name}</td>
                    <td className="money">-{formatRupiah(ex.amount)}</td>
                  </tr>
                ))}
                <tr className="font-bold"><td>Total Beban Operasional</td><td className="money">-{formatRupiah(tabData.summary.operating_expenses)}</td></tr>
                {tabData.sections.other_income.length > 0 && (
                  <>
                    <tr><td colSpan={2} className="font-bold" style={{ backgroundColor: "var(--bg-subtle)" }}>PENDAPATAN LAIN</td></tr>
                    {tabData.sections.other_income.map((oi: any) => (
                      <tr key={oi.code}>
                        <td>{oi.code} — {oi.name}</td>
                        <td className="money">{formatRupiah(oi.amount)}</td>
                      </tr>
                    ))}
                  </>
                )}
                <tr className="font-extrabold text-base" style={{ backgroundColor: "var(--success-soft)" }}>
                  <td>LABA / (RUGI) PERIODE</td>
                  <td className="money">{formatRupiah(tabData.summary.net_profit)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      ) : tab === "cash-flow" ? (
        <section className="sheet overflow-hidden">
          <div className="px-4 py-3 font-bold text-sm" style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}>
            Arus Kas Langsung (Kas Laci &amp; Bank) — {formatDateId(tabData.from)} s.d. {formatDateId(tabData.to)}
          </div>
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Aktivitas / Jenis Transaksi</th>
                  <th className="money">Kas Masuk</th>
                  <th className="money">Kas Keluar</th>
                  <th className="money">Arus Neto</th>
                </tr>
              </thead>
              <tbody>
                <tr className="font-bold">
                  <td colSpan={3}>Saldo Kas &amp; Bank Awal</td>
                  <td className="money">{formatRupiah(tabData.opening_balance)}</td>
                </tr>
                <tr><td colSpan={4} className="font-bold" style={{ backgroundColor: "var(--bg-subtle)" }}>Aktivitas Operasi</td></tr>
                {tabData.operating.items.map((it: any, idx: number) => (
                  <tr key={idx}>
                    <td>{it.event_type}</td>
                    <td className="money">{formatRupiah(it.inflow)}</td>
                    <td className="money">{formatRupiah(it.outflow)}</td>
                    <td className="money font-semibold">{formatRupiah(it.net)}</td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td colSpan={3}>Arus Kas Neto Operasi</td>
                  <td className="money">{formatRupiah(tabData.operating.net)}</td>
                </tr>
                <tr className="font-bold">
                  <td colSpan={3}>Arus Kas Neto Investasi</td>
                  <td className="money">{formatRupiah(tabData.investing.net)}</td>
                </tr>
                <tr className="font-bold">
                  <td colSpan={3}>Arus Kas Neto Pendanaan</td>
                  <td className="money">{formatRupiah(tabData.financing.net)}</td>
                </tr>
                <tr className="font-extrabold" style={{ backgroundColor: "var(--accent-soft)" }}>
                  <td colSpan={3}>Kenaikan / (Penurunan) Bersih Kas &amp; Bank</td>
                  <td className="money">{formatRupiah(tabData.net_cash_change)}</td>
                </tr>
                <tr className="font-extrabold text-base" style={{ backgroundColor: "var(--success-soft)" }}>
                  <td colSpan={3}>Saldo Kas &amp; Bank Akhir (Selisih Rekonsiliasi: {formatRupiah(tabData.reconciliation_diff)})</td>
                  <td className="money">{formatRupiah(tabData.ending_balance)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      ) : tab === "trial-balance" ? (
        <section className="sheet overflow-hidden">
          <div className="px-4 py-3 font-bold text-sm flex justify-between items-center" style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}>
            <span>Neraca Saldo — {formatDateId(tabData.from)} s.d. {formatDateId(tabData.to)}</span>
            <StatusBadge status={tabData.is_balanced ? "APPROVED" : "REJECTED"} customLabel={tabData.is_balanced ? "Seimbang" : "Selisih"} />
          </div>
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Kode</th>
                  <th>Akun</th>
                  <th className="money">Awal (D)</th>
                  <th className="money">Awal (K)</th>
                  <th className="money">Mutasi (D)</th>
                  <th className="money">Mutasi (K)</th>
                  <th className="money">Akhir (D)</th>
                  <th className="money">Akhir (K)</th>
                </tr>
              </thead>
              <tbody>
                {tabData.accounts.map((a: any) => (
                  <tr key={a.code}>
                    <td className="mono font-semibold">{a.code}</td>
                    <td>{a.name}</td>
                    <td className="money">{formatRupiah(a.opening_debit)}</td>
                    <td className="money">{formatRupiah(a.opening_credit)}</td>
                    <td className="money">{formatRupiah(a.mutation_debit)}</td>
                    <td className="money">{formatRupiah(a.mutation_credit)}</td>
                    <td className="money font-bold">{formatRupiah(a.ending_debit)}</td>
                    <td className="money font-bold">{formatRupiah(a.ending_credit)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-extrabold" style={{ backgroundColor: "var(--bg-subtle)" }}>
                  <td colSpan={2}>TOTAL</td>
                  <td className="money">{formatRupiah(tabData.totals.opening_debit)}</td>
                  <td className="money">{formatRupiah(tabData.totals.opening_credit)}</td>
                  <td className="money">{formatRupiah(tabData.totals.mutation_debit)}</td>
                  <td className="money">{formatRupiah(tabData.totals.mutation_credit)}</td>
                  <td className="money">{formatRupiah(tabData.totals.ending_debit)}</td>
                  <td className="money">{formatRupiah(tabData.totals.ending_credit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      ) : tab === "general-ledger" ? (
        <section className="sheet overflow-hidden">
          <div className="p-3.5 flex flex-wrap items-end justify-between gap-3" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
            <div className="w-full sm:w-80">
              <label htmlFor="gl-account" className="field-label">Pilih Akun Buku Besar</label>
              <select
                id="gl-account"
                className="field-input"
                value={selectedAccCode}
                onChange={(e) => setSelectedAccCode(e.target.value)}
              >
                {accounts.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-4 text-sm">
              <div>
                <div className="text-xs" style={{ color: "var(--fg-muted)" }}>Saldo Awal</div>
                <div className="money font-bold">{formatRupiah(tabData.opening_balance)}</div>
              </div>
              <div>
                <div className="text-xs" style={{ color: "var(--fg-muted)" }}>Saldo Akhir</div>
                <div className="money font-extrabold" style={{ color: "var(--accent)" }}>
                  {formatRupiah(tabData.ending_balance)}
                </div>
              </div>
            </div>
          </div>
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>No. Jurnal</th>
                  <th>Sumber</th>
                  <th>Uraian</th>
                  <th className="money">Debit</th>
                  <th className="money">Kredit</th>
                  <th className="money">Saldo Berjalan</th>
                </tr>
              </thead>
              <tbody>
                {(tabData.entries || []).map((e: any) => (
                  <tr key={e.journal_line_id}>
                    <td className="text-xs">{formatDateId(e.entry_date)}</td>
                    <td className="mono text-xs font-semibold">{e.journal_no}</td>
                    <td className="mono text-xs">{e.source_type} #{e.source_id}</td>
                    <td className="text-sm">{e.memo || e.description}</td>
                    <td className="money">{Number(e.debit) > 0 ? formatRupiah(e.debit) : "-"}</td>
                    <td className="money">{Number(e.credit) > 0 ? formatRupiah(e.credit) : "-"}</td>
                    <td className="money font-bold">{formatRupiah(e.running_balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : tab === "journals" ? (
        <div className="space-y-4">
          {turnoverData && (
            <div className="sheet p-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
              <div>
                <div className="text-xs font-bold uppercase" style={{ color: "var(--fg-muted)" }}>
                  Total Perputaran Jurnal Rinci ({turnoverData.entry_count} jurnal)
                </div>
                <div className="text-lg font-extrabold mono mt-1">
                  D {formatRupiah(turnoverData.detailed_total_debit)} · K {formatRupiah(turnoverData.detailed_total_credit)}
                </div>
              </div>
              <div>
                <div className="text-xs font-bold uppercase" style={{ color: "var(--fg-muted)" }}>
                  Saling Tutup Piutang Pelanggan (1103)
                </div>
                <div className="text-lg font-bold mono mt-1">{formatRupiah(turnoverData.ar_customer_offset_turnover)}</div>
              </div>
              <div>
                <div className="text-xs font-bold uppercase" style={{ color: "var(--fg-muted)" }}>
                  Padanan Ringkas Halaman 4 Diagram
                </div>
                <div className="text-lg font-extrabold mono mt-1" style={{ color: "var(--accent)" }}>
                  {formatRupiah(turnoverData.condensed_diagram_debit)} / sisi
                </div>
              </div>
            </div>
          )}

          <div className="space-y-3">
            {(Array.isArray(tabData) ? tabData : []).map((je: any) => (
              <article key={je.id} className="sheet overflow-hidden">
                <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs" style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}>
                  <div>
                    <span className="mono font-bold text-sm">{je.journal_no}</span> ·{" "}
                    <span>{formatDateId(je.entry_date)}</span> ·{" "}
                    <span className="mono">{je.source_type} #{je.source_id}</span>
                  </div>
                  <div>
                    Oleh {je.posted_by_name} · {formatDateTimeWib(je.posted_at)}
                  </div>
                </div>
                <div className="px-4 py-2 text-sm font-semibold">{je.description}</div>
                <div className="table-wrap">
                  <table className="ledger-table">
                    <thead>
                      <tr>
                        <th>Akun</th>
                        <th>Keterangan</th>
                        <th className="money">Debit</th>
                        <th className="money">Kredit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {je.lines.map((l: any) => (
                        <tr key={l.id}>
                          <td className="mono text-xs font-semibold">{l.account_code} — {l.account_name}</td>
                          <td className="text-xs">{l.memo || "-"}</td>
                          <td className="money">{Number(l.debit) > 0 ? formatRupiah(l.debit) : ""}</td>
                          <td className="money">{Number(l.credit) > 0 ? formatRupiah(l.credit) : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>
            ))}
          </div>
        </div>
      ) : tab === "reconciliation" ? (
        <div className="space-y-4">
          <section className="sheet overflow-hidden">
            <div className="px-4 py-3 font-bold text-sm flex justify-between items-center" style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}>
              <span>Rekonsiliasi Otomatis Buku Pembantu vs Buku Besar (Per {formatDateId(tabData.as_of)})</span>
              <StatusBadge
                status={tabData.all_subledgers_matched ? "APPROVED" : "REJECTED"}
                customLabel={tabData.all_subledgers_matched ? "Semua Cocok Rp0" : "Perlu Pemeriksaan"}
              />
            </div>
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Akun Kontrol</th>
                    <th>Buku Pembantu</th>
                    <th className="money">Saldo Buku Besar</th>
                    <th className="money">Saldo Subbuku</th>
                    <th className="money">Selisih</th>
                  </tr>
                </thead>
                <tbody>
                  {(tabData.checks || []).map((c: any) => (
                    <tr key={c.key}>
                      <td className="mono font-bold">{c.account_code}</td>
                      <td className="font-semibold">{c.label}</td>
                      <td className="money">{formatRupiah(c.gl_balance)}</td>
                      <td className="money">{formatRupiah(c.subledger_balance)}</td>
                      <td className="money font-extrabold" style={{ color: c.diff === "0" ? "var(--success)" : "var(--danger)" }}>
                        {formatRupiah(c.diff)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="sheet overflow-hidden">
            <div className="px-4 py-3 font-bold text-sm" style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}>
              Penguncian Periode Akuntansi
            </div>
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Periode</th>
                    <th>Rentang Tanggal</th>
                    <th>Status</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {periods.slice(0, 12).map((p) => (
                    <tr key={p.id}>
                      <td className="mono font-bold">{p.period_code}</td>
                      <td className="text-xs">{formatDateId(p.starts_on)} s.d. {formatDateId(p.ends_on)}</td>
                      <td><StatusBadge status={p.status} /></td>
                      <td>
                        {p.status === "OPEN" && can("periods.close") && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={busy}
                            onClick={() => handleClosePeriod(p.id)}
                          >
                            <Lock size={13} aria-hidden="true" /> Kunci Periode
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : tab === "purchases" ? (
        <section className="sheet overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
            <span className="font-bold text-sm">Daftar Pembelian Bahan &amp; Penerimaan Barang</span>
            {can("purchases.create") && (
              <button id="btn-new-purchase" type="button" className="btn btn-primary btn-sm" onClick={() => setPurchaseModal(true)}>
                <Plus size={14} aria-hidden="true" /> Catat Pembelian
              </button>
            )}
          </div>
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>No. PO</th>
                  <th>No. Faktur Pemasok</th>
                  <th>Pemasok</th>
                  <th>Tanggal</th>
                  <th>Status</th>
                  <th className="money">Total</th>
                  <th className="money">Dibayar</th>
                  <th className="money">Sisa Utang</th>
                </tr>
              </thead>
              <tbody>
                {(Array.isArray(tabData) ? tabData : []).map((p: any) => (
                  <tr key={p.id}>
                    <td className="mono font-semibold">{p.purchase_no}</td>
                    <td className="mono text-xs">{p.supplier_invoice_no}</td>
                    <td>{p.supplier_name}</td>
                    <td className="text-xs">{formatDateId(p.business_date)}</td>
                    <td><StatusBadge status={p.status} /></td>
                    <td className="money font-bold">{formatRupiah(p.total_amount)}</td>
                    <td className="money">{formatRupiah(p.total_paid)}</td>
                    <td className="money font-bold" style={{ color: Number(p.remaining_payable) > 0 ? "var(--warm)" : "var(--success)" }}>
                      {formatRupiah(p.remaining_payable)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : tab === "payables" ? (
        <section className="sheet overflow-hidden">
          <div className="px-4 py-3 font-bold text-sm flex flex-wrap justify-between gap-2" style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}>
            <span>Daftar Utang &amp; Umur Utang (Per {formatDateId(tabData.as_of)})</span>
            <span className="mono">Total Utang: {formatRupiah(tabData.totals?.grand_payable_total)}</span>
          </div>
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Dokumen</th>
                  <th>Jenis</th>
                  <th>Pemasok / Penerima</th>
                  <th>Jatuh Tempo</th>
                  <th>Umur</th>
                  <th className="money">Total</th>
                  <th className="money">Sisa Utang</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {[...(tabData.supplier_payables || []), ...(tabData.expense_payables || [])].map((row: any) => (
                  <tr key={`${row.type}-${row.id}`}>
                    <td className="mono font-semibold">{row.doc_no}</td>
                    <td>{row.type === "PURCHASE" ? "Utang Pemasok" : "Utang Beban"}</td>
                    <td>{row.counterparty}</td>
                    <td className="text-xs">{formatDateId(row.due_date)}</td>
                    <td className="text-xs">{row.aging_bucket}</td>
                    <td className="money">{formatRupiah(row.total_amount)}</td>
                    <td className="money font-bold">{formatRupiah(row.remaining_as_of)}</td>
                    <td>
                      {Number(row.remaining_as_of) > 0 && can("payables.pay") && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setPayPayableTarget(row);
                            setPpAmount(row.remaining_as_of);
                          }}
                        >
                          Bayar <ArrowRight size={13} aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : tab === "expenses" ? (
        <section className="sheet overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
            <span className="font-bold text-sm">Catatan Beban Operasional &amp; Aset</span>
            {can("expenses.create") && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setExpenseModal(true)}>
                <Plus size={14} aria-hidden="true" /> Catat Beban
              </button>
            )}
          </div>
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>No. Dok</th>
                  <th>Akun</th>
                  <th>Penerima</th>
                  <th>Keterangan</th>
                  <th>Tanggal</th>
                  <th className="money">Total</th>
                  <th className="money">Sisa Utang</th>
                </tr>
              </thead>
              <tbody>
                {(Array.isArray(tabData) ? tabData : []).map((ex: any) => (
                  <tr key={ex.id}>
                    <td className="mono font-semibold">{ex.expense_no}</td>
                    <td className="text-xs">{ex.account_code} {ex.account_name}</td>
                    <td>{ex.payee}</td>
                    <td className="text-sm">{ex.description}</td>
                    <td className="text-xs">{formatDateId(ex.business_date)}</td>
                    <td className="money font-bold">{formatRupiah(ex.total_amount)}</td>
                    <td className="money">{formatRupiah(ex.remaining_payable)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : tab === "qris" ? (
        <div className="space-y-4">
          <section className="sheet overflow-hidden">
            <div className="px-4 py-3 font-bold text-sm" style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}>
              Piutang QRIS &amp; Status Pencairan
            </div>
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>No. Pembayaran</th>
                    <th>Pesanan</th>
                    <th>Ref Penyedia</th>
                    <th className="money">Bruto</th>
                    <th className="money">Sudah Cair</th>
                    <th className="money">Biaya</th>
                    <th className="money">Belum Cair</th>
                  </tr>
                </thead>
                <tbody>
                  {(tabData.outstanding || []).map((q: any) => (
                    <tr key={q.payment_id}>
                      <td className="mono font-semibold">{q.payment_no}</td>
                      <td className="mono text-xs">{q.order_no}</td>
                      <td className="mono text-xs">{q.provider_ref || "-"}</td>
                      <td className="money">{formatRupiah(q.amount_applied)}</td>
                      <td className="money">{formatRupiah(q.settled_gross)}</td>
                      <td className="money">{formatRupiah(q.settled_fee)}</td>
                      <td className="money font-bold" style={{ color: Number(q.outstanding_amount) > 0 ? "var(--warm)" : "var(--success)" }}>
                        {formatRupiah(q.outstanding_amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="sheet overflow-hidden">
            <div className="px-4 py-3 font-bold text-sm" style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}>
              Riwayat Pencairan QRIS ke Bank ({(tabData.settlements || []).length})
            </div>
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>No. Pencairan</th>
                    <th>Ref Pencairan</th>
                    <th>Ref Bank</th>
                    <th>Tanggal</th>
                    <th className="money">Bruto</th>
                    <th className="money">Biaya QRIS</th>
                    <th className="money">Neto ke Bank</th>
                  </tr>
                </thead>
                <tbody>
                  {(tabData.settlements || []).map((s: any) => (
                    <tr key={s.id}>
                      <td className="mono font-semibold">{s.settlement_no}</td>
                      <td className="mono text-xs">{s.settlement_ref}</td>
                      <td className="mono text-xs">{s.bank_reference}</td>
                      <td className="text-xs">{formatDateId(s.business_date)}</td>
                      <td className="money">{formatRupiah(s.gross_amount)}</td>
                      <td className="money">{formatRupiah(s.fee_amount)}</td>
                      <td className="money font-bold">{formatRupiah(s.net_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        <section className="sheet overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
            <span className="font-bold text-sm">Transaksi Kas, Bank, Modal &amp; Penarikan Pemilik</span>
            {can("treasury.post") && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setTreasuryModal(true)}>
                <Plus size={14} aria-hidden="true" /> Transaksi Kas/Bank
              </button>
            )}
          </div>
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>No. Dokumen</th>
                  <th>Jenis</th>
                  <th>Tanggal</th>
                  <th>Keterangan</th>
                  <th className="money">Nominal</th>
                </tr>
              </thead>
              <tbody>
                {(Array.isArray(tabData) ? tabData : []).map((t: any) => (
                  <tr key={t.id}>
                    <td className="mono font-semibold">{t.document_no}</td>
                    <td><StatusBadge status={t.kind} customLabel={t.kind} /></td>
                    <td className="text-xs">{formatDateId(t.business_date)}</td>
                    <td>{t.reason}</td>
                    <td className="money font-bold">{formatRupiah(t.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modal: Create Purchase */}
      <Modal open={purchaseModal} title="Catat Pembelian & Penerimaan Bahan" onClose={() => setPurchaseModal(false)}>
        <form onSubmit={handleCreatePurchase} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="po-supplier" className="field-label">Pemasok</label>
              <select id="po-supplier" className="field-input" value={poSupplierId} onChange={(e) => setPoSupplierId(e.target.value)}>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="po-inv" className="field-label">No. Faktur Pemasok (Unik)</label>
              <input id="po-inv" type="text" required className="field-input" value={poInvoiceNo} onChange={(e) => setPoInvoiceNo(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="po-ing" className="field-label">Bahan</label>
              <select
                id="po-ing"
                className="field-input"
                value={poIngId}
                onChange={(e) => {
                  setPoIngId(e.target.value);
                  const found = ingredients.find((i) => i.id === e.target.value);
                  if (found?.units?.[0]) setPoUnitId(found.units[0].unit_id);
                }}
              >
                {ingredients.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="po-unit" className="field-label">Satuan Beli</label>
              <select id="po-unit" className="field-input" value={poUnitId} onChange={(e) => setPoUnitId(e.target.value)}>
                {(selectedIngredientObj?.units || []).map((u: any) => (
                  <option key={u.unit_id} value={u.unit_id}>{u.name} (x{Number(u.factor_to_base)})</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="po-qty" className="field-label">Jumlah Beli</label>
              <input id="po-qty" type="number" step="0.01" min="0.01" required className="field-input mono" value={poQty} onChange={(e) => setPoQty(e.target.value)} />
            </div>
            <div>
              <label htmlFor="po-price" className="field-label">Harga per Satuan (Rp)</label>
              <input id="po-price" type="number" min="0" required className="field-input mono" value={poPrice} onChange={(e) => setPoPrice(e.target.value)} />
            </div>
            <div>
              <label htmlFor="po-date" className="field-label">Tanggal Buku</label>
              <input id="po-date" type="date" required className="field-input" value={poBDate} onChange={(e) => setPoBDate(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="po-paid" className="field-label">Dibayar Langsung (Rp, 0 = Tempo)</label>
              <input id="po-paid" type="number" min="0" className="field-input mono" value={poPaid} onChange={(e) => setPoPaid(e.target.value)} />
            </div>
            <div>
              <label htmlFor="po-acc" className="field-label">Sumber Kas/Bank</label>
              <select id="po-acc" className="field-input" value={poPayAccId} onChange={(e) => setPoPayAccId(e.target.value)}>
                {cashBankAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn btn-secondary" onClick={() => setPurchaseModal(false)}>Batal</button>
            <button id="btn-submit-purchase" type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Memposting..." : "Simpan & Posting Pembelian"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Create Expense */}
      <Modal open={expenseModal} title="Catat Beban Operasional / Aset" onClose={() => setExpenseModal(false)}>
        <form onSubmit={handleCreateExpense} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="exp-acc" className="field-label">Akun Beban / Aset</label>
              <select id="exp-acc" className="field-input" value={expAccId} onChange={(e) => setExpAccId(e.target.value)}>
                {expenseAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="exp-date" className="field-label">Tanggal Buku</label>
              <input id="exp-date" type="date" required className="field-input" value={expBDate} onChange={(e) => setExpBDate(e.target.value)} />
            </div>
          </div>
          <div>
            <label htmlFor="exp-payee" className="field-label">Penerima</label>
            <input id="exp-payee" type="text" required className="field-input" value={expPayee} onChange={(e) => setExpPayee(e.target.value)} />
          </div>
          <div>
            <label htmlFor="exp-desc" className="field-label">Uraian Beban</label>
            <input id="exp-desc" type="text" required className="field-input" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="exp-total" className="field-label">Total (Rp)</label>
              <input id="exp-total" type="number" min="1" required className="field-input mono" value={expTotal} onChange={(e) => setExpTotal(e.target.value)} />
            </div>
            <div>
              <label htmlFor="exp-paid" className="field-label">Dibayar Langsung (Rp)</label>
              <input id="exp-paid" type="number" min="0" className="field-input mono" value={expPaid} onChange={(e) => setExpPaid(e.target.value)} />
            </div>
            <div>
              <label htmlFor="exp-pay-acc" className="field-label">Sumber Kas/Bank</label>
              <select id="exp-pay-acc" className="field-input" value={expPayAccId} onChange={(e) => setExpPayAccId(e.target.value)}>
                {cashBankAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn btn-secondary" onClick={() => setExpenseModal(false)}>Batal</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Menyimpan..." : "Simpan & Posting Beban"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Pay Payable */}
      <Modal open={Boolean(payPayableTarget)} title="Pelunasan Utang" onClose={() => setPayPayableTarget(null)} maxWidth="460px">
        {payPayableTarget && (
          <form onSubmit={handlePayPayable} className="space-y-3">
            <div className="text-sm">
              Dokumen: <strong className="mono">{payPayableTarget.doc_no}</strong> ({payPayableTarget.counterparty})<br />
              Sisa Utang: <strong className="mono">{formatRupiah(payPayableTarget.remaining_as_of)}</strong>
            </div>
            <div>
              <label htmlFor="pp-amt" className="field-label">Nominal Pelunasan (Rp)</label>
              <input id="pp-amt" type="number" min="1" max={payPayableTarget.remaining_as_of} required className="field-input mono" value={ppAmount} onChange={(e) => setPpAmount(e.target.value)} />
            </div>
            <div>
              <label htmlFor="pp-acc" className="field-label">Sumber Kas / Bank</label>
              <select id="pp-acc" className="field-input" value={ppAccId} onChange={(e) => setPpAccId(e.target.value)}>
                {cashBankAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-secondary" onClick={() => setPayPayableTarget(null)}>Batal</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>Bayar &amp; Posting</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Treasury */}
      <Modal open={treasuryModal} title="Transaksi Kas, Bank & Modal" onClose={() => setTreasuryModal(false)} maxWidth="480px">
        <form onSubmit={handleCreateTreasury} className="space-y-3">
          <div>
            <label htmlFor="tr-kind" className="field-label">Jenis Transaksi</label>
            <select id="tr-kind" className="field-input" value={trKind} onChange={(e) => setTrKind(e.target.value)}>
              <option value="CASH_TO_BANK">Setoran Kas Laci ke Bank (Transfer Internal)</option>
              <option value="BANK_TO_CASH">Tarik Bank ke Kas Laci (Transfer Internal)</option>
              <option value="CAPITAL_INJECTION">Setoran Modal Pemilik</option>
              <option value="OWNER_DRAW">Penarikan Pemilik (Prive)</option>
            </select>
          </div>
          <div>
            <label htmlFor="tr-amt" className="field-label">Nominal (Rp)</label>
            <input id="tr-amt" type="number" min="1" required className="field-input mono" value={trAmount} onChange={(e) => setTrAmount(e.target.value)} />
          </div>
          <div>
            <label htmlFor="tr-reason" className="field-label">Keterangan / Bukti</label>
            <input id="tr-reason" type="text" required className="field-input" value={trReason} onChange={(e) => setTrReason(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setTreasuryModal(false)}>Batal</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>Posting Transaksi</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

import React, { useCallback, useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, AlertTriangle, RefreshCw } from "lucide-react";
import { apiFetch } from "../lib/api";
import { formatDateId, formatQty, formatRupiah, todayJakartaIso } from "../lib/format";
import { EmptyState, ErrorBanner, LoadingState } from "../components/UiPrimitives";
import { AppRoute } from "../components/AppShell";

export const DashboardPage: React.FC<{
  onNavigate: (route: AppRoute, subContext?: string) => void;
}> = ({ onNavigate }) => {
  const [from, setFrom] = useState("2026-12-15");
  const [to, setTo] = useState("2026-12-15");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: any }>(`/reports/dashboard?from=${from}&to=${to}`);
      setData(res.data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const setPreset = (preset: "today" | "month" | "demo") => {
    const today = todayJakartaIso();
    if (preset === "demo") {
      setFrom("2026-12-15");
      setTo("2026-12-15");
    } else if (preset === "today") {
      setFrom(today);
      setTo(today);
    } else {
      setFrom(`${today.slice(0, 7)}-01`);
      setTo(today);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Date Filter */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="aurora-kicker">RINGKASAN EKSEKUTIF · AKRUAL &amp; KAS</div>
          <h1 className="text-2xl sm:text-3xl font-bold m-0 mt-1">
            Dashboard <span className="aurora-highlight">Pemilik</span>
          </h1>
          <p className="text-sm mt-1.5 mb-0" style={{ color: "var(--fg-secondary)" }}>
            Ringkasan omzet akrual, penerimaan uang nyata, posisi kas/bank, persediaan, dan rekonsiliasi buku besar.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor="dash-from" className="field-label">Dari Tanggal</label>
            <input
              id="dash-from"
              type="date"
              className="field-input"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="dash-to" className="field-label">Sampai Tanggal</label>
            <input
              id="dash-to"
              type="date"
              className="field-input"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <button type="button" className="btn btn-secondary" onClick={() => setPreset("demo")}>
            Data Demo (15/12)
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setPreset("today")}>
            Hari Ini
          </button>
          <button type="button" className="btn btn-primary" onClick={load}>
            <RefreshCw size={15} aria-hidden="true" /> Perbarui
          </button>
        </div>
      </div>

      <ErrorBanner error={error} onRetry={load} />

      {loading ? (
        <LoadingState label="Menghitung laporan dari jurnal final..." />
      ) : !data ? (
        <EmptyState title="Belum ada data" />
      ) : (
        <>
          {/* Reconciliation Status Banner (Mint-Teal highlight card when balanced) */}
          <div
            className={`${data.reconciliation_ok ? "aurora-mint-card" : "sheet"} px-4 py-3.5 flex flex-wrap items-center justify-between gap-3`}
            style={
              data.reconciliation_ok
                ? undefined
                : {
                    backgroundColor: "var(--danger-soft)",
                    borderColor: "var(--danger)"
                  }
            }
          >
            <div className="flex items-center gap-2.5 text-sm font-bold">
              {data.reconciliation_ok ? (
                <CheckCircle2 size={19} style={{ color: "#17734b" }} aria-hidden="true" />
              ) : (
                <AlertTriangle size={19} style={{ color: "var(--danger)" }} aria-hidden="true" />
              )}
              <span>
                {data.reconciliation_ok
                  ? `Neraca, neraca saldo, dan seluruh buku pembantu per ${formatDateId(to)} seimbang (selisih Rp0).`
                  : "Ditemukan selisih rekonsiliasi buku pembantu — periksa tab Rekonsiliasi."}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onNavigate("finance", "reconciliation")}
            >
              Periksa Rekonsiliasi <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>

          {/* Primary KPI Matrix (shared hairline grid, escapes card prison) */}
          <section className="sheet overflow-hidden" aria-label="Indikator kinerja utama">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-hairline)]">
              <div className="p-4" style={{ backgroundColor: "var(--bg-subtle)" }}>
                <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--fg-muted)" }}>
                  Penjualan Bersih (Omzet)
                </div>
                <div className="text-2xl font-extrabold money text-left mt-1" style={{ color: "var(--accent)", textAlign: "left" }}>
                  {formatRupiah(data.kpis.net_sales)}
                </div>
                <div className="text-xs mt-1.5" style={{ color: "var(--fg-secondary)" }}>
                  {data.kpis.transaction_count} transaksi · Rata-rata {formatRupiah(data.kpis.avg_transaction_value)}
                </div>
              </div>

              <div className="p-4">
                <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--fg-muted)" }}>
                  Uang Diterima Periode Ini
                </div>
                <div className="text-2xl font-extrabold money mt-1" style={{ color: "var(--fg-primary)", textAlign: "left" }}>
                  {formatRupiah(data.kpis.cash_received_period)}
                </div>
                <div className="text-xs mt-1.5" style={{ color: "var(--fg-secondary)" }}>
                  Tunai masuk + QRIS cair neto (berbeda dari omzet akrual)
                </div>
              </div>

              <div className="p-4">
                <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--fg-muted)" }}>
                  HPP &amp; Laba Kotor
                </div>
                <div className="text-2xl font-extrabold money mt-1" style={{ color: "var(--fg-primary)", textAlign: "left" }}>
                  {formatRupiah(data.kpis.gross_profit)}
                </div>
                <div className="text-xs mt-1.5" style={{ color: "var(--fg-secondary)" }}>
                  HPP {formatRupiah(data.kpis.cogs)} · Margin {data.kpis.gross_margin_pct ?? "-"}%
                </div>
              </div>

              <div className="p-4">
                <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--fg-muted)" }}>
                  Laba Periode
                </div>
                <div
                  className="text-2xl font-extrabold money mt-1"
                  style={{
                    color: BigInt(data.kpis.net_profit) >= 0n ? "var(--success)" : "var(--danger)",
                    textAlign: "left"
                  }}
                >
                  {formatRupiah(data.kpis.net_profit)}
                </div>
                <div className="text-xs mt-1.5" style={{ color: "var(--fg-secondary)" }}>
                  Total beban operasi: {formatRupiah(data.kpis.operating_expenses)}
                </div>
              </div>
            </div>

            <div
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-x divide-[var(--border-hairline)]"
              style={{ borderTop: "1px solid var(--border-hairline)", backgroundColor: "var(--bg-subtle)" }}
            >
              {[
                { label: "Kas Laci (1101)", val: formatRupiah(data.kpis.cash_drawer), target: "finance" as AppRoute, sub: "general-ledger" },
                { label: "Bank (1102)", val: formatRupiah(data.kpis.bank_balance), target: "finance" as AppRoute, sub: "general-ledger" },
                { label: "Piutang QRIS (1104)", val: formatRupiah(data.kpis.ar_qris), target: "finance" as AppRoute, sub: "qris" },
                { label: "Persediaan (1105)", val: formatRupiah(data.kpis.inventory_value), target: "inventory" as AppRoute },
                { label: "Total Utang", val: formatRupiah(data.kpis.payables_total), target: "finance" as AppRoute, sub: "payables" },
                { label: "Stok Di Bawah Min", val: `${data.kpis.low_stock_count} bahan`, target: "inventory" as AppRoute }
              ].map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onNavigate(item.target, item.sub)}
                  className="p-3.5 text-left hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <div className="text-[11px] font-bold uppercase" style={{ color: "var(--fg-muted)" }}>
                    {item.label}
                  </div>
                  <div className="text-base font-bold mono mt-0.5">{item.val}</div>
                </button>
              ))}
            </div>
          </section>

          {/* Bottom Split: Top Menus + Margin & Low Stock */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-7 sheet overflow-hidden">
              <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
                <h2 className="text-base font-bold m-0">Menu Terlaris &amp; Margin Kotor</h2>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onNavigate("finance", "profit-loss")}
                >
                  Lihat Laba Rugi
                </button>
              </div>
              {data.top_menus.length === 0 ? (
                <div className="p-6 text-sm text-center" style={{ color: "var(--fg-secondary)" }}>
                  Belum ada penjualan tersaji pada rentang tanggal ini.
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="ledger-table">
                    <thead>
                      <tr>
                        <th>Menu</th>
                        <th className="num">Porsi</th>
                        <th className="money">Penjualan</th>
                        <th className="money">HPP</th>
                        <th className="money">Laba Kotor</th>
                        <th className="num">Margin</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.top_menus.map((m: any) => (
                        <tr key={m.menu_item_id}>
                          <td>
                            <div className="font-semibold">{m.menu_name}</div>
                            <div className="text-xs" style={{ color: "var(--fg-muted)" }}>{m.category_name}</div>
                          </td>
                          <td className="num">{m.qty_served}</td>
                          <td className="money">{formatRupiah(m.net_sales)}</td>
                          <td className="money">{formatRupiah(m.cogs)}</td>
                          <td className="money font-semibold">{formatRupiah(m.gross_profit)}</td>
                          <td className="num">{m.margin_pct !== null ? `${m.margin_pct}%` : "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="lg:col-span-5 sheet overflow-hidden">
              <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
                <h2 className="text-base font-bold m-0">Bahan Di Bawah Batas Minimum</h2>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onNavigate("inventory")}
                >
                  Buka Gudang
                </button>
              </div>
              {data.low_stock_items.length === 0 ? (
                <div className="p-6 text-sm text-center" style={{ color: "var(--fg-secondary)" }}>
                  Seluruh bahan berada di atas batas minimum stok.
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="ledger-table">
                    <thead>
                      <tr>
                        <th>Bahan</th>
                        <th className="num">Saldo</th>
                        <th className="num">Minimum</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.low_stock_items.map((b: any) => (
                        <tr key={b.ingredient_id}>
                          <td className="font-semibold">{b.name}</td>
                          <td className="num" style={{ color: "var(--danger)" }}>
                            {formatQty(b.ending_qty, b.unit_code)}
                          </td>
                          <td className="num">{formatQty(b.minimum_qty, b.unit_code)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};

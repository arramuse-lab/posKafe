import React, { useCallback, useEffect, useState } from "react";
import { ClipboardList, History, Package, RefreshCw } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch, generateIdempotencyKey } from "../lib/api";
import { formatDateId, formatDateTimeWib, formatQty, formatRupiah } from "../lib/format";
import {
  EmptyState,
  ErrorBanner,
  LoadingState,
  Modal,
  StatusBadge,
  SuccessBanner
} from "../components/UiPrimitives";

export const InventoryPage: React.FC<{ initialTab?: string; onDrilldownJournal?: (journalId: string) => void }> = ({
  initialTab,
  onDrilldownJournal
}) => {
  const { can } = useAuth();
  const [tab, setTab] = useState<"balances" | "movements" | "counts">(
    initialTab === "movements" ? "movements" : initialTab === "counts" ? "counts" : "balances"
  );
  const [search, setSearch] = useState("");
  const [ingFilter, setIngFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [balances, setBalances] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [counts, setCounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Stock count modal
  const [countModalOpen, setCountModalOpen] = useState(false);
  const [countInputs, setCountInputs] = useState<Record<string, string>>({});
  const [countReason, setCountReason] = useState("Stok opname berkala gudang");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const bRes = await apiFetch<{ data: any[] }>(
        `/inventory/balances${search.trim() ? `?search=${encodeURIComponent(search.trim())}` : ""}`
      );
      setBalances(bRes.data);

      const mParams = new URLSearchParams();
      if (ingFilter) mParams.set("ingredient_id", ingFilter);
      if (fromDate) mParams.set("from", fromDate);
      if (toDate) mParams.set("to", toDate);
      const mRes = await apiFetch<{ data: any[] }>(`/inventory/movements?${mParams.toString()}`);
      setMovements(mRes.data);

      const cRes = await apiFetch<{ data: any[] }>("/stock-counts");
      setCounts(cRes.data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [search, ingFilter, fromDate, toDate]);

  useEffect(() => {
    load();
  }, [load]);

  const totalStockValue = balances.reduce((acc, b) => acc + Number(b.stock_value || 0), 0);

  const openStockCountModal = () => {
    const map: Record<string, string> = {};
    for (const b of balances) {
      map[b.ingredient_id] = String(Number(b.on_hand_qty));
    }
    setCountInputs(map);
    setCountModalOpen(true);
  };

  const handleCreateStockCount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const lines = balances.map((b) => ({
        ingredient_id: b.ingredient_id,
        actual_qty: countInputs[b.ingredient_id] ?? String(b.on_hand_qty),
        explanation: countReason
      }));
      await apiFetch("/stock-counts", {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("stock-count"),
        body: { reason: countReason, lines }
      });
      setCountModalOpen(false);
      setNotice("Draf stok opname berhasil disimpan dan diajukan ke antrean persetujuan (maker-checker).");
      setTab("counts");
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostStockCount = async (countId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/stock-counts/${countId}/post`, {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("stock-count-post"),
        body: {}
      });
      setNotice("Stok opname berhasil diposting ke kartu stok dan jurnal akuntansi.");
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold m-0">Gudang &amp; Persediaan Bahan</h1>
          <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
            Persediaan perpetual dengan harga rata-rata tertimbang bergerak (WAC). Tersedia = Fisik − Reservasi Dapur.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can("stock_counts.create") && (
            <button type="button" className="btn btn-primary btn-sm" onClick={openStockCountModal}>
              <ClipboardList size={15} aria-hidden="true" /> Buat Stok Opname
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
            <RefreshCw size={14} aria-hidden="true" /> Segarkan
          </button>
        </div>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={notice} onDismiss={() => setNotice(null)} />

      {/* Tabs */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Tab gudang">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "balances"}
          className={`btn btn-sm ${tab === "balances" ? "btn-primary" : "btn-secondary"}`}
          onClick={() => setTab("balances")}
        >
          <Package size={15} aria-hidden="true" /> Saldo Bahan ({balances.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "movements"}
          className={`btn btn-sm ${tab === "movements" ? "btn-primary" : "btn-secondary"}`}
          onClick={() => setTab("movements")}
        >
          <History size={15} aria-hidden="true" /> Kartu Stok / Mutasi
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "counts"}
          className={`btn btn-sm ${tab === "counts" ? "btn-primary" : "btn-secondary"}`}
          onClick={() => setTab("counts")}
        >
          <ClipboardList size={15} aria-hidden="true" /> Stok Opname ({counts.length})
        </button>
      </div>

      {loading ? (
        <LoadingState />
      ) : tab === "balances" ? (
        <section className="sheet overflow-hidden">
          <div className="p-3.5 flex flex-wrap items-end justify-between gap-3" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
            <div className="w-full sm:w-72">
              <label htmlFor="inv-search" className="field-label">Cari Bahan / SKU</label>
              <input
                id="inv-search"
                type="search"
                className="field-input"
                placeholder="Ayam, Beras, Bumbu..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {can("inventory.cost_view") && (
              <div className="text-right">
                <div className="text-xs font-bold uppercase" style={{ color: "var(--fg-muted)" }}>
                  Total Nilai Persediaan (Cocok Akun 1105)
                </div>
                <div className="text-xl font-extrabold money" style={{ color: "var(--accent)" }}>
                  {formatRupiah(totalStockValue)}
                </div>
              </div>
            )}
          </div>

          {balances.length === 0 ? (
            <EmptyState title="Belum ada data bahan" />
          ) : (
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Nama Bahan</th>
                    <th className="num">Saldo Fisik</th>
                    <th className="num">Reservasi Dapur</th>
                    <th className="num">Stok Tersedia</th>
                    <th className="num">Batas Min</th>
                    {can("inventory.cost_view") && (
                      <>
                        <th className="money">Harga Rata-rata</th>
                        <th className="money">Nilai Stok</th>
                      </>
                    )}
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {balances.map((b) => (
                    <tr key={b.ingredient_id}>
                      <td className="mono text-xs">{b.sku}</td>
                      <td>
                        <div className="font-semibold">{b.name}</div>
                        {b.below_minimum && <span className="badge badge-danger mt-1">Di Bawah Minimum</span>}
                      </td>
                      <td className="num font-semibold">{formatQty(b.on_hand_qty, b.base_unit_code)}</td>
                      <td className="num">{formatQty(b.reserved_qty, b.base_unit_code)}</td>
                      <td className="num font-bold" style={{ color: "var(--accent)" }}>
                        {formatQty(b.available_qty, b.base_unit_code)}
                      </td>
                      <td className="num">{formatQty(b.minimum_qty, b.base_unit_code)}</td>
                      {can("inventory.cost_view") && (
                        <>
                          <td className="money">Rp{Number(b.avg_unit_cost).toLocaleString("id-ID")}/{b.base_unit_code}</td>
                          <td className="money font-bold">{formatRupiah(b.stock_value)}</td>
                        </>
                      )}
                      <td>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setIngFilter(b.ingredient_id);
                            setTab("movements");
                          }}
                        >
                          Kartu Stok
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : tab === "movements" ? (
        <section className="sheet overflow-hidden">
          <div className="p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-3" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
            <div>
              <label htmlFor="mov-ing" className="field-label">Filter Bahan</label>
              <select id="mov-ing" className="field-input" value={ingFilter} onChange={(e) => setIngFilter(e.target.value)}>
                <option value="">Semua Bahan</option>
                {balances.map((b) => (
                  <option key={b.ingredient_id} value={b.ingredient_id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="mov-from" className="field-label">Dari Tanggal</label>
              <input id="mov-from" type="date" className="field-input" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            </div>
            <div>
              <label htmlFor="mov-to" className="field-label">Sampai Tanggal</label>
              <input id="mov-to" type="date" className="field-input" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </div>
            <div className="flex items-end">
              <button type="button" className="btn btn-primary w-full" onClick={load}>
                Terapkan Filter
              </button>
            </div>
          </div>

          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Tanggal / Waktu WIB</th>
                  <th>Bahan</th>
                  <th>Jenis Mutasi</th>
                  <th>Dokumen Sumber</th>
                  <th className="num">Perubahan Qty</th>
                  <th className="num">Saldo Qty</th>
                  {can("inventory.cost_view") && (
                    <>
                      <th className="money">Perubahan Nilai</th>
                      <th className="money">Saldo Nilai</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="text-xs">
                      <div className="font-semibold">{formatDateId(m.business_date)}</div>
                      <div style={{ color: "var(--fg-muted)" }}>{formatDateTimeWib(m.occurred_at)}</div>
                    </td>
                    <td className="font-semibold">{m.ingredient_name}</td>
                    <td><StatusBadge status={m.movement_type} customLabel={m.movement_type} /></td>
                    <td className="text-xs mono">
                      <div>{m.source_type} #{m.source_id}</div>
                      {m.journal_no && onDrilldownJournal && (
                        <button
                          type="button"
                          className="underline text-left font-semibold mt-0.5"
                          style={{ color: "var(--accent)", background: "none", border: "none", padding: 0, cursor: "pointer" }}
                          onClick={() => onDrilldownJournal(m.journal_entry_id)}
                        >
                          Jurnal {m.journal_no}
                        </button>
                      )}
                    </td>
                    <td
                      className="num font-bold"
                      style={{ color: Number(m.qty_delta) >= 0 ? "var(--success)" : "var(--danger)" }}
                    >
                      {Number(m.qty_delta) >= 0 ? "+" : ""}
                      {formatQty(m.qty_delta, m.base_unit_code)}
                    </td>
                    <td className="num">{formatQty(m.qty_after, m.base_unit_code)}</td>
                    {can("inventory.cost_view") && (
                      <>
                        <td className="money">{formatRupiah(m.value_delta)}</td>
                        <td className="money font-bold">{formatRupiah(m.value_after)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="sheet overflow-hidden">
          {counts.length === 0 ? (
            <EmptyState title="Belum ada dokumen stok opname" description="Buat draf stok opname untuk mencocokkan fisik gudang dengan sistem." />
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {counts.map((c) => (
                <div key={c.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="mono font-bold">{c.document_no}</span>{" "}
                      <StatusBadge status={c.status} />
                      <div className="text-xs mt-0.5" style={{ color: "var(--fg-secondary)" }}>
                        Waktu potong: {formatDateTimeWib(c.cutoff_at)} · Dihitung oleh {c.counted_by_name}
                      </div>
                    </div>
                    {c.status === "PENDING_APPROVAL" && can("stock_counts.post") && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={submitting}
                        onClick={() => handlePostStockCount(c.id)}
                      >
                        Posting Opname (Setelah Disetujui)
                      </button>
                    )}
                  </div>
                  <div className="table-wrap">
                    <table className="ledger-table">
                      <thead>
                        <tr>
                          <th>Bahan</th>
                          <th className="num">Sistem</th>
                          <th className="num">Fisik</th>
                          <th className="num">Selisih</th>
                          <th>Penjelasan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {c.lines.map((l: any) => (
                          <tr key={l.id}>
                            <td className="font-semibold">{l.ingredient_name}</td>
                            <td className="num">{formatQty(l.system_qty, l.unit_code)}</td>
                            <td className="num">{formatQty(l.actual_qty, l.unit_code)}</td>
                            <td className="num font-bold" style={{ color: Number(l.variance_qty) < 0 ? "var(--danger)" : "var(--success)" }}>
                              {formatQty(l.variance_qty, l.unit_code)}
                            </td>
                            <td className="text-xs">{l.explanation || "-"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Modal: Create Stock Count */}
      <Modal open={countModalOpen} title="Buat Draf Stok Opname" onClose={() => setCountModalOpen(false)}>
        <form onSubmit={handleCreateStockCount} className="space-y-4">
          <div>
            <label htmlFor="opname-reason" className="field-label">Alasan / Keterangan Opname</label>
            <input
              id="opname-reason"
              type="text"
              required
              className="field-input"
              value={countReason}
              onChange={(e) => setCountReason(e.target.value)}
            />
          </div>
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {balances.map((b) => (
              <div key={b.ingredient_id} className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-6 text-sm">
                  <label htmlFor={`opn-${b.ingredient_id}`} className="font-semibold block">
                    {b.name}
                  </label>
                  <span className="text-xs" style={{ color: "var(--fg-muted)" }}>
                    Sistem: {formatQty(b.on_hand_qty, b.base_unit_code)}
                  </span>
                </div>
                <div className="col-span-6">
                  <input
                    id={`opn-${b.ingredient_id}`}
                    type="number"
                    step="0.001"
                    min="0"
                    className="field-input mono"
                    value={countInputs[b.ingredient_id] ?? ""}
                    onChange={(e) => setCountInputs((prev) => ({ ...prev, [b.ingredient_id]: e.target.value }))}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setCountModalOpen(false)}>
              Batal
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Menyimpan..." : "Simpan & Ajukan Persetujuan"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

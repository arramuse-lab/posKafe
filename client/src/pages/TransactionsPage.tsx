import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  XCircle
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch, generateIdempotencyKey } from "../lib/api";
import {
  formatDateId,
  formatDateTimeWib,
  formatRupiah,
  todayJakartaIso
} from "../lib/format";
import {
  EmptyState,
  ErrorBanner,
  LoadingState,
  Modal,
  StatusBadge,
  SuccessBanner,
  ThermalReceiptView
} from "../components/UiPrimitives";

const PAGE_SIZE = 10;

interface TxRow {
  id: string;
  order_no: string;
  shift_id: string;
  table_no: string | null;
  service_type: string;
  opened_by_name: string;
  opened_at: string;
  closed_at: string | null;
  status: string;
  payment_status: string;
  business_date: string;
  total_portions?: number;
  billed_total: string;
  paid_total: string;
  remaining_bill: string;
  payment_methods?: string | null;
  refunded_total?: string;
  reversed_journal_count?: number;
  has_reversal?: boolean;
  receipt_id: string | null;
  receipt_no?: string | null;
  reprint_count?: number;
}

interface PageMeta {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

function shiftIsoDate(baseIso: string, daysDelta: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + daysDelta));
  return dt.toISOString().slice(0, 10);
}

export const TransactionsPage: React.FC<{ onOpenOrderInPos: (orderId: string) => void }> = ({
  onOpenOrderInPos
}) => {
  const { user, can } = useAuth();
  const today = useMemo(() => todayJakartaIso(), []);

  // Filter pertanggal (default hari yang sama) & pagination (10 transaksi/halaman)
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState<TxRow[]>([]);
  const [meta, setMeta] = useState<PageMeta>({ page: 1, limit: PAGE_SIZE, total: 0, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Struk thermal modal
  const [receiptModal, setReceiptModal] = useState<any | null>(null);

  // Reversal / Koreksi modal
  const [corrOrderId, setCorrOrderId] = useState<string | null>(null);
  const [corrDetail, setCorrDetail] = useState<any | null>(null);
  const [corrApprovals, setCorrApprovals] = useState<any[]>([]);
  const [corrLoading, setCorrLoading] = useState(false);
  const [corrError, setCorrError] = useState<unknown>(null);
  const [corrSuccess, setCorrSuccess] = useState<string | null>(null);
  const [corrTab, setCorrTab] = useState<"refund" | "reversal">("refund");
  const [corrBusy, setCorrBusy] = useState(false);

  // Refund request fields
  const [refundPaymentId, setRefundPaymentId] = useState("");
  const [refundPayoutMethod, setRefundPayoutMethod] = useState<"CASH" | "BANK" | "QRIS_RECEIVABLE_REDUCTION">("CASH");
  const [refundItemId, setRefundItemId] = useState("");
  const [refundQty, setRefundQty] = useState("1");
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");

  // Journal reversal request fields
  const [revJournalId, setRevJournalId] = useState("");
  const [revReason, setRevReason] = useState("");

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set("page", String(page));
      qs.set("limit", String(PAGE_SIZE));
      if (fromDate) qs.set("from", fromDate);
      if (toDate) qs.set("to", toDate);
      if (statusFilter && statusFilter !== "ALL") qs.set("status", statusFilter);
      if (searchQuery) qs.set("search", searchQuery);

      const res = await apiFetch<{ data: TxRow[]; meta?: PageMeta }>(`/orders?${qs.toString()}`);
      setRows(res.data);
      setMeta(
        res.meta ?? {
          page,
          limit: PAGE_SIZE,
          total: res.data.length,
          total_pages: Math.max(1, Math.ceil(res.data.length / PAGE_SIZE))
        }
      );
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [page, fromDate, toDate, statusFilter, searchQuery]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const applyDatePreset = (preset: "today" | "7d" | "month" | "all") => {
    setPage(1);
    if (preset === "today") {
      setFromDate(today);
      setToDate(today);
    } else if (preset === "7d") {
      setFromDate(shiftIsoDate(today, -6));
      setToDate(today);
    } else if (preset === "month") {
      setFromDate(`${today.slice(0, 7)}-01`);
      setToDate(today);
    } else {
      setFromDate("");
      setToDate("");
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setSearchQuery(searchInput.trim());
  };

  // --- Cetak Ulang Struk ---
  const handleOpenReprint = async (row: TxRow) => {
    if (!row.receipt_id) return;
    setBusyId(`reprint:${row.id}`);
    setError(null);
    try {
      if (can("orders.close")) {
        const res = await apiFetch<{ data: any }>(`/receipts/${row.receipt_id}/reprint`, { method: "POST" });
        setReceiptModal(res.data);
        setSuccess(`Struk ${res.data.receipt_no} dibuka sebagai SALINAN (cetak ulang ke-${res.data.reprint_count}).`);
        loadList();
      } else {
        const res = await apiFetch<{ data: any }>(`/receipts/${row.receipt_id}`);
        setReceiptModal(res.data);
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleReprintInsideModal = async () => {
    if (!receiptModal?.id) return;
    setBusyId("reprint-modal");
    try {
      const res = await apiFetch<{ data: any }>(`/receipts/${receiptModal.id}/reprint`, { method: "POST" });
      setReceiptModal(res.data);
      setSuccess(`Salinan struk ${res.data.receipt_no} dicatat (ke-${res.data.reprint_count}).`);
      loadList();
    } catch (err) {
      setError(err);
    } finally {
      setBusyId(null);
    }
  };

  // --- Reversal / Koreksi Modal ---
  const loadCorrectionContext = useCallback(async (orderId: string) => {
    setCorrLoading(true);
    setCorrError(null);
    try {
      const detailRes = await apiFetch<{ data: any }>(`/orders/${orderId}`);
      const detail = detailRes.data;
      setCorrDetail(detail);

      const succeededPayments = (detail.payments || []).filter((p: any) => p.status === "SUCCEEDED");
      if (succeededPayments.length > 0) {
        setRefundPaymentId((cur) => cur || succeededPayments[0].id);
        setRefundPayoutMethod(succeededPayments[0].method === "QRIS" ? "QRIS_RECEIVABLE_REDUCTION" : "CASH");
      } else {
        setRefundPaymentId("");
      }

      const allFulItems = (detail.fulfillments || []).flatMap((f: any) => f.items || []);
      if (allFulItems.length > 0) {
        setRefundItemId((cur) => cur || allFulItems[0].id);
        setRefundQty((cur) => cur || String(allFulItems[0].qty));
        setRefundAmount((cur) => cur || String(allFulItems[0].net_amount));
      } else {
        setRefundItemId("");
        setRefundAmount("");
      }

      const reversibleJournals = (detail.journals || []).filter(
        (j: any) => !j.reversal_of_id && !j.reversed_by_id
      );
      if (reversibleJournals.length > 0) {
        setRevJournalId((cur) => cur || reversibleJournals[0].id);
      } else {
        setRevJournalId("");
      }

      if (can("approvals.view")) {
        const apprRes = await apiFetch<{ data: any[] }>("/approvals");
        const jIds = new Set((detail.journals || []).map((j: any) => String(j.id)));
        const matching = (apprRes.data || []).filter(
          (a) =>
            (a.entity_type === "orders" && String(a.entity_id) === String(orderId)) ||
            (a.entity_type === "journal_entries" && jIds.has(String(a.entity_id)))
        );
        setCorrApprovals(matching);
      } else {
        setCorrApprovals([]);
      }
    } catch (err) {
      setCorrError(err);
    } finally {
      setCorrLoading(false);
    }
  }, [can]);

  const openCorrectionModal = (orderId: string) => {
    setCorrOrderId(orderId);
    setCorrDetail(null);
    setCorrApprovals([]);
    setCorrError(null);
    setCorrSuccess(null);
    setCorrTab("refund");
    setRefundPaymentId("");
    setRefundItemId("");
    setRefundQty("");
    setRefundAmount("");
    setRefundReason("");
    setRevJournalId("");
    setRevReason("");
    loadCorrectionContext(orderId);
  };

  const handleRequestRefundApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!corrDetail || corrBusy) return;
    setCorrError(null);
    setCorrSuccess(null);
    const amt = Math.round(Number(refundAmount));
    if (!refundPaymentId) {
      setCorrError(new Error("Pilih pembayaran yang akan dikoreksi/direfund."));
      return;
    }
    if (!refundItemId) {
      setCorrError(new Error("Pilih item tersaji yang akan direfund."));
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setCorrError(new Error("Nominal refund harus lebih dari Rp0."));
      return;
    }
    if (refundReason.trim().length < 3) {
      setCorrError(new Error("Alasan koreksi/refund wajib diisi (minimal 3 karakter)."));
      return;
    }

    setCorrBusy(true);
    try {
      await apiFetch("/approvals", {
        method: "POST",
        body: {
          action_type: "REFUND",
          entity_type: "orders",
          entity_id: corrDetail.id,
          entity_version: Number(corrDetail.row_version || 1),
          payload: {
            orderId: corrDetail.id,
            paymentId: refundPaymentId,
            payoutMethod: refundPayoutMethod,
            amount: String(amt)
          },
          amount: String(amt),
          reason: refundReason.trim()
        }
      });
      setCorrSuccess(
        "Pengajuan persetujuan refund berhasil dibuat. Pemeriksa berbeda (Pemilik/Manajer/Keuangan) dapat menyetujui lalu mengeksekusinya."
      );
      setRefundReason("");
      await loadCorrectionContext(corrDetail.id);
    } catch (err) {
      setCorrError(err);
    } finally {
      setCorrBusy(false);
    }
  };

  const handleRequestJournalReversal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!corrDetail || corrBusy) return;
    setCorrError(null);
    setCorrSuccess(null);
    if (!revJournalId) {
      setCorrError(new Error("Pilih jurnal transaksi yang akan dibalik."));
      return;
    }
    if (revReason.trim().length < 3) {
      setCorrError(new Error("Alasan reversal jurnal wajib diisi (minimal 3 karakter)."));
      return;
    }
    const targetJournal = (corrDetail.journals || []).find((j: any) => j.id === revJournalId);
    setCorrBusy(true);
    try {
      await apiFetch("/approvals", {
        method: "POST",
        body: {
          action_type: "JOURNAL_REVERSAL",
          entity_type: "journal_entries",
          entity_id: revJournalId,
          entity_version: 1,
          payload: { journalId: revJournalId },
          amount: targetJournal?.total_debit || "0",
          reason: revReason.trim()
        }
      });
      setCorrSuccess(
        "Pengajuan persetujuan reversal jurnal berhasil dibuat. Pemeriksa berbeda dapat menyetujui lalu memposting jurnal pembaliknya."
      );
      setRevReason("");
      await loadCorrectionContext(corrDetail.id);
    } catch (err) {
      setCorrError(err);
    } finally {
      setCorrBusy(false);
    }
  };

  const handleDecideApproval = async (approvalId: string, decision: "approve" | "reject") => {
    if (!corrOrderId || corrBusy) return;
    setCorrBusy(true);
    setCorrError(null);
    setCorrSuccess(null);
    try {
      await apiFetch(`/approvals/${approvalId}/${decision}`, {
        method: "POST",
        body: { decision_note: decision === "approve" ? "Disetujui dari Daftar Transaksi" : "Ditolak dari Daftar Transaksi" }
      });
      setCorrSuccess(decision === "approve" ? "Persetujuan disahkan. Lanjutkan eksekusi koreksi." : "Pengajuan ditolak.");
      await loadCorrectionContext(corrOrderId);
    } catch (err) {
      setCorrError(err);
    } finally {
      setCorrBusy(false);
    }
  };

  const handleExecuteRefund = async (approval: any) => {
    if (!corrDetail || corrBusy) return;
    setCorrBusy(true);
    setCorrError(null);
    setCorrSuccess(null);
    try {
      const payment = (corrDetail.payments || []).find((p: any) => p.id === refundPaymentId) ||
        (corrDetail.payments || []).find((p: any) => p.status === "SUCCEEDED");
      const fulItems = (corrDetail.fulfillments || []).flatMap((f: any) => f.items || []);
      const targetFi = fulItems.find((fi: any) => fi.id === refundItemId) || fulItems[0];
      if (!payment || !targetFi) {
        throw new Error("Pembayaran atau item tersaji tidak ditemukan untuk dieksekusi.");
      }
      const amt = String(Math.round(Number(approval.amount || refundAmount || targetFi.net_amount)));
      const qty = Math.max(1, Math.min(Number(targetFi.qty), Number.parseInt(refundQty, 10) || 1));

      const res = await apiFetch<{ data: any }>("/refunds", {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("rfd"),
        body: {
          order_id: corrDetail.id,
          payment_id: payment.id,
          approval_id: approval.id,
          shift_id: corrDetail.shift_id,
          payout_method: refundPayoutMethod,
          reason: approval.reason || "Koreksi transaksi",
          payout_confirmed: true,
          business_date: today,
          items: [{ fulfillment_item_id: targetFi.id, qty, amount: amt, restock_authorized: false }]
        }
      });
      setCorrSuccess(`Refund ${res.data.refund_no || ""} berhasil dibukukan sebesar ${formatRupiah(amt)}.`);
      await loadCorrectionContext(corrDetail.id);
      await loadList();
    } catch (err) {
      setCorrError(err);
    } finally {
      setCorrBusy(false);
    }
  };

  const handleExecuteJournalReversal = async (approval: any) => {
    if (!corrDetail || corrBusy) return;
    setCorrBusy(true);
    setCorrError(null);
    setCorrSuccess(null);
    try {
      const res = await apiFetch<{ data: any }>(`/journals/${approval.entity_id}/reverse`, {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("rev"),
        body: {
          approval_id: approval.id,
          business_date: today,
          reason: approval.reason || "Reversal jurnal transaksi"
        }
      });
      setCorrSuccess(`Jurnal pembalik ${res.data.journalNo || ""} berhasil diposting.`);
      await loadCorrectionContext(corrDetail.id);
      await loadList();
    } catch (err) {
      setCorrError(err);
    } finally {
      setCorrBusy(false);
    }
  };

  const pageSummary = useMemo(() => {
    let billed = 0;
    let paid = 0;
    let refunded = 0;
    for (const r of rows) {
      billed += Number(r.billed_total || 0);
      paid += Number(r.paid_total || 0);
      refunded += Number(r.refunded_total || 0);
    }
    return { billed, paid, refunded };
  }, [rows]);

  const pageNumbers = useMemo(() => {
    const total = meta.total_pages;
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const set = new Set<number>([1, total, page, page - 1, page + 1].filter((n) => n >= 1 && n <= total));
    return Array.from(set).sort((a, b) => a - b);
  }, [meta.total_pages, page]);

  const startIdx = meta.total === 0 ? 0 : (meta.page - 1) * meta.limit + 1;
  const endIdx = Math.min(meta.total, meta.page * meta.limit);

  const allFulItems = (corrDetail?.fulfillments || []).flatMap((f: any) => f.items || []);
  const succeededPayments = (corrDetail?.payments || []).filter((p: any) => p.status === "SUCCEEDED");
  const reversibleJournals = (corrDetail?.journals || []).filter((j: any) => !j.reversal_of_id && !j.reversed_by_id);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold m-0">Daftar Transaksi</h1>
          <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
            Riwayat pesanan &amp; pembayaran pertanggal (10 transaksi per halaman), cetak ulang struk, serta reversal atau koreksi berizin.
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={loadList}>
          <RefreshCw size={15} aria-hidden="true" /> Segarkan
        </button>
      </div>

      <ErrorBanner error={error} onRetry={loadList} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Filter Bar */}
      <section className="sheet p-4 space-y-3" aria-label="Filter daftar transaksi">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wider mr-1" style={{ color: "var(--fg-muted)" }}>
            Rentang Cepat:
          </span>
          <button
            id="btn-tx-preset-today"
            type="button"
            className={`btn btn-sm ${fromDate === today && toDate === today ? "btn-primary" : "btn-secondary"}`}
            onClick={() => applyDatePreset("today")}
          >
            Hari Ini ({formatDateId(today)})
          </button>
          <button
            type="button"
            className={`btn btn-sm ${fromDate === shiftIsoDate(today, -6) && toDate === today ? "btn-primary" : "btn-secondary"}`}
            onClick={() => applyDatePreset("7d")}
          >
            7 Hari
          </button>
          <button
            type="button"
            className={`btn btn-sm ${fromDate === `${today.slice(0, 7)}-01` && toDate === today ? "btn-primary" : "btn-secondary"}`}
            onClick={() => applyDatePreset("month")}
          >
            Bulan Ini
          </button>
          <button
            id="btn-tx-preset-all"
            type="button"
            className={`btn btn-sm ${!fromDate && !toDate ? "btn-primary" : "btn-secondary"}`}
            onClick={() => applyDatePreset("all")}
          >
            Semua Tanggal
          </button>
        </div>

        <form onSubmit={handleSearchSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label htmlFor="tx-from-date" className="field-label">Dari Tanggal</label>
            <input
              id="tx-from-date"
              type="date"
              className="field-input"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div>
            <label htmlFor="tx-to-date" className="field-label">Sampai Tanggal</label>
            <input
              id="tx-to-date"
              type="date"
              className="field-input"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div>
            <label htmlFor="tx-status-filter" className="field-label">Status Pesanan</label>
            <select
              id="tx-status-filter"
              className="field-input"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="ALL">Semua Status</option>
              <option value="CLOSED">Selesai (CLOSED)</option>
              <option value="OPEN">Terbuka (OPEN)</option>
              <option value="CANCELLED">Dibatalkan (CANCELLED)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="tx-search" className="field-label">Cari No. Pesanan / Struk / Meja / Kasir</label>
            <div className="flex gap-2">
              <input
                id="tx-search"
                className="field-input"
                placeholder="Contoh: ORD-, STR-, M01, Sari..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
              <button type="submit" className="btn btn-primary shrink-0">
                <Search size={15} aria-hidden="true" /> Cari
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="sheet p-3.5">
          <div className="text-xs font-semibold" style={{ color: "var(--fg-muted)" }}>Total Transaksi (Filter)</div>
          <div className="text-xl font-extrabold mt-1 mono">{meta.total}</div>
        </div>
        <div className="sheet p-3.5">
          <div className="text-xs font-semibold" style={{ color: "var(--fg-muted)" }}>Tagihan (Halaman Ini)</div>
          <div className="text-xl font-extrabold mt-1 money">{formatRupiah(pageSummary.billed)}</div>
        </div>
        <div className="sheet p-3.5">
          <div className="text-xs font-semibold" style={{ color: "var(--fg-muted)" }}>Dibayar (Halaman Ini)</div>
          <div className="text-xl font-extrabold mt-1 money" style={{ color: "var(--success)" }}>
            {formatRupiah(pageSummary.paid)}
          </div>
        </div>
        <div className="sheet p-3.5">
          <div className="text-xs font-semibold" style={{ color: "var(--fg-muted)" }}>Koreksi / Refund (Halaman Ini)</div>
          <div className="text-xl font-extrabold mt-1 money" style={{ color: "var(--warm)" }}>
            {formatRupiah(pageSummary.refunded)}
          </div>
        </div>
      </div>

      {/* Transaction Table */}
      {loading ? (
        <LoadingState label="Memuat daftar transaksi..." />
      ) : rows.length === 0 ? (
        <EmptyState
          title="Belum ada transaksi pada rentang tanggal ini"
          description={`Tidak ditemukan transaksi untuk periode ${fromDate ? formatDateId(fromDate) : "awal"} s.d. ${toDate ? formatDateId(toDate) : "akhir"}. Coba ubah filter tanggal atau klik "Semua Tanggal".`}
          action={
            <button type="button" className="btn btn-secondary" onClick={() => applyDatePreset("all")}>
              Tampilkan Semua Tanggal
            </button>
          }
        />
      ) : (
        <section className="sheet overflow-hidden">
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>No. Pesanan &amp; Struk</th>
                  <th>Tanggal / Waktu WIB</th>
                  <th>Meja &amp; Kasir</th>
                  <th>Metode &amp; Status</th>
                  <th className="money">Tagihan</th>
                  <th className="money">Dibayar</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div className="mono font-bold text-sm">{r.order_no}</div>
                      {r.receipt_no ? (
                        <div className="text-xs mono" style={{ color: "var(--fg-muted)" }}>
                          {r.receipt_no}
                          {Number(r.reprint_count || 0) > 0 && ` · Salinan ${r.reprint_count}x`}
                        </div>
                      ) : (
                        <div className="text-xs" style={{ color: "var(--fg-muted)" }}>Belum ada struk</div>
                      )}
                    </td>
                    <td>
                      <div className="text-sm font-medium">{formatDateId(r.business_date)}</div>
                      <div className="text-xs mono" style={{ color: "var(--fg-muted)" }}>
                        {formatDateTimeWib(r.opened_at)}
                      </div>
                    </td>
                    <td>
                      <div className="text-sm font-semibold">
                        {r.table_no ? `Meja ${r.table_no}` : "Bungkus"}
                        {r.total_portions ? ` · ${r.total_portions} porsi` : ""}
                      </div>
                      <div className="text-xs" style={{ color: "var(--fg-muted)" }}>{r.opened_by_name}</div>
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={r.status} />
                        {r.payment_methods && (
                          <span className="badge badge-neutral">{r.payment_methods}</span>
                        )}
                        {r.has_reversal && (
                          <span className="badge badge-warm">Terkoreksi</span>
                        )}
                      </div>
                    </td>
                    <td className="money font-semibold">{formatRupiah(r.billed_total)}</td>
                    <td className="money font-semibold">
                      <div>{formatRupiah(r.paid_total)}</div>
                      {Number(r.refunded_total || 0) > 0 && (
                        <div className="text-xs" style={{ color: "var(--danger)" }}>
                          Refund: -{formatRupiah(r.refunded_total)}
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {r.receipt_id && (
                          <button
                            id={`btn-tx-reprint-${r.id}`}
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={busyId === `reprint:${r.id}`}
                            onClick={() => handleOpenReprint(r)}
                          >
                            <Printer size={13} aria-hidden="true" /> Cetak Ulang
                          </button>
                        )}
                        <button
                          id={`btn-tx-correct-${r.id}`}
                          type="button"
                          className="btn btn-warm btn-sm"
                          onClick={() => openCorrectionModal(r.id)}
                        >
                          <RotateCcw size={13} aria-hidden="true" /> Reversal / Koreksi
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination Nav List */}
          <div
            className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
            style={{ borderTop: "1px solid var(--border-hairline)", backgroundColor: "var(--bg-subtle)" }}
          >
            <div style={{ color: "var(--fg-secondary)" }}>
              Menampilkan <strong className="mono">{startIdx}–{endIdx}</strong> dari{" "}
              <strong className="mono">{meta.total}</strong> transaksi (maks. {PAGE_SIZE}/halaman)
            </div>
            <nav aria-label="Navigasi halaman transaksi" className="flex items-center gap-1.5">
              <button
                id="btn-tx-prev-page"
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={meta.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={14} aria-hidden="true" /> Sebelumnya
              </button>
              {pageNumbers.map((num, idx) => {
                const prev = pageNumbers[idx - 1];
                const gap = prev !== undefined && num - prev > 1;
                return (
                  <React.Fragment key={num}>
                    {gap && <span className="px-1" aria-hidden="true">…</span>}
                    <button
                      type="button"
                      className={`btn btn-sm ${num === meta.page ? "btn-primary" : "btn-secondary"}`}
                      aria-current={num === meta.page ? "page" : undefined}
                      onClick={() => setPage(num)}
                    >
                      {num}
                    </button>
                  </React.Fragment>
                );
              })}
              <button
                id="btn-tx-next-page"
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={meta.page >= meta.total_pages}
                onClick={() => setPage((p) => Math.min(meta.total_pages, p + 1))}
              >
                Berikutnya <ChevronRight size={14} aria-hidden="true" />
              </button>
            </nav>
          </div>
        </section>
      )}

      {/* Modal: Cetak Ulang Struk */}
      <Modal
        open={Boolean(receiptModal)}
        title="Cetak Ulang Struk (SALINAN)"
        onClose={() => setReceiptModal(null)}
        maxWidth="460px"
      >
        {receiptModal && (
          <ThermalReceiptView
            receipt={receiptModal}
            onReprint={can("orders.close") ? handleReprintInsideModal : undefined}
            reprinting={busyId === "reprint-modal"}
          />
        )}
      </Modal>

      {/* Modal: Reversal / Koreksi Transaksi */}
      <Modal
        open={Boolean(corrOrderId)}
        title={corrDetail ? `Reversal & Koreksi — ${corrDetail.order_no}` : "Reversal & Koreksi Transaksi"}
        onClose={() => !corrBusy && setCorrOrderId(null)}
        maxWidth="760px"
      >
        <div className="space-y-4">
          <ErrorBanner error={corrError} onDismiss={() => setCorrError(null)} />
          <SuccessBanner message={corrSuccess} onDismiss={() => setCorrSuccess(null)} />

          {corrLoading || !corrDetail ? (
            <LoadingState label="Memuat rincian transaksi & jurnal..." />
          ) : (
            <>
              {/* Ringkasan Transaksi */}
              <div className="sheet-subtle p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div style={{ color: "var(--fg-muted)" }}>No. Pesanan</div>
                  <div className="mono font-bold text-sm">{corrDetail.order_no}</div>
                </div>
                <div>
                  <div style={{ color: "var(--fg-muted)" }}>Meja / Layanan</div>
                  <div className="font-semibold text-sm">
                    {corrDetail.table_no ? `Meja ${corrDetail.table_no}` : "Bungkus"}
                  </div>
                </div>
                <div>
                  <div style={{ color: "var(--fg-muted)" }}>Tagihan Bersih</div>
                  <div className="money font-bold text-sm">{formatRupiah(corrDetail.summary?.billed_total)}</div>
                </div>
                <div>
                  <div style={{ color: "var(--fg-muted)" }}>Sudah Dibayar</div>
                  <div className="money font-bold text-sm" style={{ color: "var(--success)" }}>
                    {formatRupiah(corrDetail.summary?.paid_total)}
                  </div>
                </div>
              </div>

              {corrDetail.status !== "CLOSED" && corrDetail.status !== "CANCELLED" && (
                <div className="sheet p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>Pesanan ini masih berstatus terbuka ({corrDetail.status}). Anda dapat melanjutkannya di Kasir.</span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      const oid = corrDetail.id;
                      setCorrOrderId(null);
                      onOpenOrderInPos(oid);
                    }}
                  >
                    Buka di Kasir <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </div>
              )}

              {/* Tabs: Koreksi Refund vs Reversal Jurnal */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={`btn btn-sm ${corrTab === "refund" ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setCorrTab("refund")}
                >
                  Koreksi / Refund (Retur 4103)
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${corrTab === "reversal" ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setCorrTab("reversal")}
                >
                  Reversal Jurnal ({reversibleJournals.length} tersedia)
                </button>
              </div>

              {corrTab === "refund" ? (
                <form onSubmit={handleRequestRefundApproval} className="sheet p-4 space-y-3" noValidate>
                  <div className="text-sm font-bold">Ajukan Koreksi / Pengembalian Dana (Maker-Checker)</div>
                  <p className="text-xs m-0" style={{ color: "var(--fg-secondary)" }}>
                    Mencatat retur penjualan (akun 4103) dan pengembalian dana sesuai jalur aktual. Memerlukan persetujuan pemeriksa berbeda.
                  </p>
                  {succeededPayments.length === 0 || allFulItems.length === 0 ? (
                    <div className="text-xs" style={{ color: "var(--fg-muted)" }}>
                      Belum ada pembayaran berhasil atau item tersaji yang dapat direfund pada transaksi ini.
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="corr-payment" className="field-label">Pembayaran Asli</label>
                          <select
                            id="corr-payment"
                            className="field-input"
                            value={refundPaymentId}
                            onChange={(e) => setRefundPaymentId(e.target.value)}
                          >
                            {succeededPayments.map((p: any) => (
                              <option key={p.id} value={p.id}>
                                {p.payment_no} · {p.method} · {formatRupiah(p.amount_applied)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="corr-payout-method" className="field-label">Jalur Pengembalian</label>
                          <select
                            id="corr-payout-method"
                            className="field-input"
                            value={refundPayoutMethod}
                            onChange={(e) => setRefundPayoutMethod(e.target.value as any)}
                          >
                            <option value="CASH">Kas Laci (1101)</option>
                            <option value="BANK">Transfer Bank (1102)</option>
                            <option value="QRIS_RECEIVABLE_REDUCTION">Pengurangan Piutang QRIS (1104)</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor="corr-ful-item" className="field-label">Item Tersaji</label>
                          <select
                            id="corr-ful-item"
                            className="field-input"
                            value={refundItemId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setRefundItemId(nextId);
                              const found = allFulItems.find((fi: any) => fi.id === nextId);
                              if (found) {
                                setRefundQty(String(found.qty));
                                setRefundAmount(String(found.net_amount));
                              }
                            }}
                          >
                            {allFulItems.map((fi: any) => (
                              <option key={fi.id} value={fi.id}>
                                {fi.name_snapshot} ({fi.qty} porsi · {formatRupiah(fi.net_amount)})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label htmlFor="corr-qty" className="field-label">Qty Retur</label>
                            <input
                              id="corr-qty"
                              type="number"
                              min={1}
                              className="field-input"
                              value={refundQty}
                              onChange={(e) => setRefundQty(e.target.value)}
                            />
                          </div>
                          <div>
                            <label htmlFor="corr-amount" className="field-label">Nominal (Rp)</label>
                            <input
                              id="corr-amount"
                              type="number"
                              min={1}
                              className="field-input"
                              value={refundAmount}
                              onChange={(e) => setRefundAmount(e.target.value)}
                            />
                          </div>
                        </div>
                      </div>
                      <div>
                        <label htmlFor="corr-refund-reason" className="field-label">Alasan Koreksi / Refund</label>
                        <input
                          id="corr-refund-reason"
                          className="field-input"
                          placeholder="Contoh: Kesalahan input porsi / keluhan kualitas menu"
                          value={refundReason}
                          onChange={(e) => setRefundReason(e.target.value)}
                          required
                        />
                      </div>
                      <div className="flex justify-end">
                        <button id="btn-submit-refund-approval" type="submit" className="btn btn-primary btn-sm" disabled={corrBusy}>
                          Ajukan Persetujuan Refund
                        </button>
                      </div>
                    </>
                  )}
                </form>
              ) : (
                <form onSubmit={handleRequestJournalReversal} className="sheet p-4 space-y-3" noValidate>
                  <div className="text-sm font-bold">Ajukan Jurnal Pembalik (Reversal)</div>
                  <p className="text-xs m-0" style={{ color: "var(--fg-secondary)" }}>
                    Membuat jurnal pembalik resmi untuk membatalkan dampak jurnal asli tanpa menghapus jejak audit.
                  </p>
                  {reversibleJournals.length === 0 ? (
                    <div className="text-xs" style={{ color: "var(--fg-muted)" }}>
                      Tidak ada jurnal transaksi yang belum dibalik pada pesanan ini.
                    </div>
                  ) : (
                    <>
                      <div>
                        <label htmlFor="corr-journal-select" className="field-label">Pilih Jurnal Transaksi</label>
                        <select
                          id="corr-journal-select"
                          className="field-input"
                          value={revJournalId}
                          onChange={(e) => setRevJournalId(e.target.value)}
                        >
                          {reversibleJournals.map((j: any) => (
                            <option key={j.id} value={j.id}>
                              {j.journal_no} · {formatDateId(j.entry_date)} · {formatRupiah(j.total_debit)} — {j.description}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="corr-rev-reason" className="field-label">Alasan Reversal Jurnal</label>
                        <input
                          id="corr-rev-reason"
                          className="field-input"
                          placeholder="Contoh: Salah pencatatan transaksi / koreksi pembukuan"
                          value={revReason}
                          onChange={(e) => setRevReason(e.target.value)}
                          required
                        />
                      </div>
                      <div className="flex justify-end">
                        <button id="btn-submit-reversal-approval" type="submit" className="btn btn-warm btn-sm" disabled={corrBusy}>
                          Ajukan Persetujuan Reversal
                        </button>
                      </div>
                    </>
                  )}
                </form>
              )}

              {/* Daftar Persetujuan & Eksekusi untuk Transaksi Ini */}
              <div className="sheet p-4 space-y-2.5">
                <div className="text-sm font-bold">Persetujuan &amp; Eksekusi Koreksi Transaksi Ini</div>
                {corrApprovals.length === 0 ? (
                  <div className="text-xs" style={{ color: "var(--fg-muted)" }}>
                    Belum ada pengajuan koreksi atau reversal untuk transaksi ini.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {corrApprovals.map((a) => {
                      const isSelf = String(a.requested_by) === String(user?.id);
                      const canDecide = a.status === "PENDING" && can("approvals.decide") && !isSelf;
                      const canExecRefund = a.status === "APPROVED" && a.action_type === "REFUND" && can("refunds.approve");
                      const canExecRev = a.status === "APPROVED" && a.action_type === "JOURNAL_REVERSAL" && can("journals.reverse");
                      return (
                        <div
                          key={a.id}
                          className="sheet-subtle p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold">{a.action_type}</span>
                              <StatusBadge status={a.status} />
                              <span className="money font-semibold">{formatRupiah(a.amount)}</span>
                            </div>
                            <div>Alasan: {a.reason}</div>
                            <div style={{ color: "var(--fg-muted)" }}>
                              Pemohon: {a.requested_by_name}
                              {a.decided_by_name ? ` · Pemeriksa: ${a.decided_by_name}` : ""}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {canDecide && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  disabled={corrBusy}
                                  onClick={() => handleDecideApproval(a.id, "approve")}
                                >
                                  <CheckCircle2 size={13} aria-hidden="true" /> Setujui
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  disabled={corrBusy}
                                  onClick={() => handleDecideApproval(a.id, "reject")}
                                >
                                  <XCircle size={13} aria-hidden="true" /> Tolak
                                </button>
                              </>
                            )}
                            {a.status === "PENDING" && isSelf && (
                              <span className="badge badge-warm">Menunggu pemeriksa berbeda</span>
                            )}
                            {canExecRefund && (
                              <button
                                type="button"
                                className="btn btn-warm btn-sm"
                                disabled={corrBusy}
                                onClick={() => handleExecuteRefund(a)}
                              >
                                Eksekusi Refund
                              </button>
                            )}
                            {canExecRev && (
                              <button
                                type="button"
                                className="btn btn-warm btn-sm"
                                disabled={corrBusy}
                                onClick={() => handleExecuteJournalReversal(a)}
                              >
                                Posting Jurnal Pembalik
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Riwayat Refund & Jurnal Terkait */}
              {((corrDetail.refunds || []).length > 0 || (corrDetail.journals || []).length > 0) && (
                <div className="sheet p-4 space-y-2 text-xs">
                  <div className="text-sm font-bold">Riwayat Refund &amp; Jurnal Terkait</div>
                  {(corrDetail.refunds || []).map((rf: any) => (
                    <div key={rf.id} className="flex flex-wrap justify-between gap-2 py-1" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
                      <span>
                        <strong className="mono">{rf.refund_no}</strong> ({rf.payout_method}) — {rf.reason}
                      </span>
                      <span className="money font-bold" style={{ color: "var(--danger)" }}>
                        -{formatRupiah(rf.amount)}
                      </span>
                    </div>
                  ))}
                  {(corrDetail.journals || []).map((j: any) => (
                    <div key={j.id} className="flex flex-wrap justify-between gap-2 py-1" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
                      <span>
                        <strong className="mono">{j.journal_no}</strong> ({formatDateId(j.entry_date)}) — {j.description}
                        {j.reversed_by_no && (
                          <span className="badge badge-warm ml-1.5">Dibalik oleh {j.reversed_by_no}</span>
                        )}
                      </span>
                      <span className="money font-semibold">{formatRupiah(j.total_debit)}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </Modal>
    </div>
  );
};

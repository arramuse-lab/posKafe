import React, { useEffect, useRef } from "react";
import { AlertTriangle, CheckCircle2, Info, Printer, RefreshCw, WifiOff, X } from "lucide-react";
import { ApiError } from "../lib/api";
import { formatRupiah } from "../lib/format";

const STATUS_META: Record<string, { label: string; tone: "neutral" | "green" | "warm" | "danger" }> = {
  OPEN: { label: "Aktif", tone: "green" },
  COUNTED: { label: "Terhitung", tone: "warm" },
  CLOSED: { label: "Selesai", tone: "neutral" },
  DRAFT: { label: "Draf", tone: "neutral" },
  SENT: { label: "Dikirim Dapur", tone: "warm" },
  QUEUED: { label: "Antre", tone: "warm" },
  IN_PROGRESS: { label: "Diproses", tone: "warm" },
  READY: { label: "Siap Saji", tone: "green" },
  PARTIALLY_SERVED: { label: "Sebagian Tersaji", tone: "warm" },
  SERVED: { label: "Tersaji", tone: "green" },
  CANCELLED: { label: "Batal", tone: "danger" },
  UNBILLED: { label: "Belum Ditagih", tone: "neutral" },
  UNPAID: { label: "Belum Lunas", tone: "danger" },
  PARTIALLY_PAID: { label: "Sebagian Lunas", tone: "warm" },
  PAID: { label: "Lunas", tone: "green" },
  PENDING: { label: "Menunggu", tone: "warm" },
  SUCCEEDED: { label: "Berhasil", tone: "green" },
  FAILED: { label: "Gagal", tone: "danger" },
  EXPIRED: { label: "Kedaluwarsa", tone: "danger" },
  NEEDS_VERIFICATION: { label: "Perlu Verifikasi", tone: "danger" },
  POSTED: { label: "Diposting", tone: "green" },
  PENDING_APPROVAL: { label: "Menunggu Persetujuan", tone: "warm" },
  APPROVED: { label: "Disetujui", tone: "green" },
  REJECTED: { label: "Ditolak", tone: "danger" },
  USED: { label: "Terpakai", tone: "neutral" },
  ACTIVE: { label: "Aktif", tone: "green" },
  RETIRED: { label: "Nonaktif", tone: "neutral" },
  UNMATCHED: { label: "Belum Cocok", tone: "warm" },
  MATCHED: { label: "Cocok", tone: "green" },
  AUTHORIZED: { label: "Disahkan", tone: "warm" },
  COMPLETED: { label: "Selesai", tone: "green" }
};

export const StatusBadge: React.FC<{ status: string; customLabel?: string }> = ({
  status,
  customLabel
}) => {
  const meta = STATUS_META[status] ?? { label: status, tone: "neutral" };
  const cls =
    meta.tone === "green"
      ? "badge badge-green"
      : meta.tone === "warm"
        ? "badge badge-warm"
        : meta.tone === "danger"
          ? "badge badge-danger"
          : "badge badge-neutral";
  return <span className={cls}>{customLabel ?? meta.label}</span>;
};

export const ErrorBanner: React.FC<{
  error: unknown;
  onDismiss?: () => void;
  onRetry?: () => void;
}> = ({ error, onDismiss, onRetry }) => {
  if (!error) return null;
  const isApi = error instanceof ApiError;
  const message = isApi
    ? error.message
    : error instanceof Error
      ? error.message
      : String(error);
  const code = isApi ? error.code : undefined;
  const shortages =
    isApi && error.details && typeof error.details === "object" && "shortages" in error.details
      ? ((error.details as { shortages?: any[] }).shortages ?? [])
      : [];

  return (
    <div
      role="alert"
      className="sheet p-3.5 flex items-start justify-between gap-3"
      style={{
        backgroundColor: isApi && error.uncertainOutcome ? "var(--warm-soft)" : "var(--danger-soft)",
        borderColor: isApi && error.uncertainOutcome ? "var(--warm)" : "var(--danger)",
        color: isApi && error.uncertainOutcome ? "var(--warm)" : "var(--danger)"
      }}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        {isApi && error.uncertainOutcome ? (
          <WifiOff size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
        ) : (
          <AlertTriangle size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
        )}
        <div className="min-w-0">
          <div className="font-semibold text-sm">
            {code === "USER_INACTIVE"
              ? "Akun Dinonaktifkan"
              : code === "FORBIDDEN"
                ? "Akses Ditolak"
                : code === "VERSION_CONFLICT"
                  ? "Data Berubah oleh Petugas Lain"
                  : code === "STOCK_INSUFFICIENT"
                    ? "Stok Bahan Tidak Mencukupi"
                    : isApi && error.uncertainOutcome
                      ? "Status Simpan Belum Pasti"
                      : "Gagal Memproses Permintaan"}
          </div>
          <p className="text-sm mt-0.5 mb-0">{message}</p>
          {shortages.length > 0 && (
            <ul className="mt-2 mb-0 pl-4 text-xs space-y-1">
              {shortages.map((s: any, idx: number) => (
                <li key={idx}>
                  <strong>{s.ingredient_name}</strong>: butuh {Number(s.required_qty)} {s.unit}, tersedia{" "}
                  {Number(s.available_qty)} {s.unit}
                </li>
              ))}
            </ul>
          )}
          {isApi && error.requestId && (
            <div className="text-xs opacity-80 mt-1 mono">ID Permintaan: {error.requestId}</div>
          )}
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {onRetry && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
            <RefreshCw size={14} aria-hidden="true" /> Muat Ulang
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-label="Tutup pesan kesalahan"
            onClick={onDismiss}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};

export const SuccessBanner: React.FC<{ message: string | null; onDismiss?: () => void }> = ({
  message,
  onDismiss
}) => {
  if (!message) return null;
  return (
    <div
      role="status"
      className="sheet p-3 flex items-center justify-between gap-3"
      style={{
        backgroundColor: "var(--success-soft)",
        borderColor: "var(--success)",
        color: "var(--success)"
      }}
    >
      <div className="flex items-center gap-2 text-sm font-medium">
        <CheckCircle2 size={18} aria-hidden="true" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onDismiss} aria-label="Tutup notifikasi">
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
};

export const LoadingState: React.FC<{ label?: string }> = ({ label = "Memuat data..." }) => (
  <div className="sheet p-8 text-center" style={{ color: "var(--fg-secondary)" }}>
    <div className="inline-flex items-center gap-2 text-sm font-medium">
      <RefreshCw size={16} className="animate-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  </div>
);

export const EmptyState: React.FC<{ title: string; description?: string; action?: React.ReactNode }> = ({
  title,
  description,
  action
}) => (
  <div className="sheet p-8 text-center">
    <Info size={20} className="mx-auto mb-2" style={{ color: "var(--fg-muted)" }} aria-hidden="true" />
    <h3 className="text-base font-bold m-0">{title}</h3>
    {description && (
      <p className="text-sm mt-1 mb-0 mx-auto max-w-md" style={{ color: "var(--fg-secondary)" }}>
        {description}
      </p>
    )}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const Modal: React.FC<{
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}> = ({ open, title, onClose, children, maxWidth = "640px" }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    if (!dialogRef.current?.contains(document.activeElement)) {
      closeBtnRef.current?.focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        backgroundColor: "rgba(15, 23, 42, 0.48)",
        backdropFilter: "blur(6px)",
        WebkitBackdropFilter: "blur(6px)"
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        ref={dialogRef}
        className="sheet-modal w-full max-h-[90dvh] flex flex-col overflow-hidden"
        style={{ maxWidth }}
      >
        <div
          className="flex items-center justify-between gap-3 px-5 py-3.5"
          style={{ borderBottom: "1px solid var(--border-hairline)", backgroundColor: "var(--bg-subtle)" }}
        >
          <h2 className="text-base font-bold m-0">{title}</h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onCloseRef.current()}
            aria-label="Tutup dialog"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};

export const ThermalReceiptView: React.FC<{
  receipt: {
    id: string;
    receipt_no: string;
    reprint_count: number;
    is_copy?: boolean;
    snapshot: any;
  };
  onReprint?: () => void;
  reprinting?: boolean;
}> = ({ receipt, onReprint, reprinting }) => {
  const snap = receipt.snapshot;
  const widthMm = snap?.restaurant?.width_mm === 58 ? 58 : 80;
  const isCopy = receipt.is_copy || receipt.reprint_count > 0;

  return (
    <div className="space-y-4">
      <div className={`thermal-receipt print-area ${widthMm === 58 ? "w-58" : "w-80"}`}>
        <div className="text-center">
          <div className="font-bold text-sm">{snap.restaurant?.name || "Restoran Omon Omon"}</div>
          <div className="text-xs">{snap.restaurant?.address}</div>
          <div className="text-xs">Telp: {snap.restaurant?.phone}</div>
          {isCopy && (
            <div className="mt-1.5 py-0.5 font-bold border-y border-black tracking-widest">
              *** SALINAN (CETAK ULANG #{receipt.reprint_count}) ***
            </div>
          )}
        </div>

        <hr className="my-2 border-dashed border-black" />
        <div className="text-xs space-y-0.5">
          <div className="flex justify-between">
            <span>No. Struk</span>
            <span>{snap.receipt_no}</span>
          </div>
          <div className="flex justify-between">
            <span>No. Pesanan</span>
            <span>{snap.order_no}</span>
          </div>
          <div className="flex justify-between">
            <span>Waktu</span>
            <span>{snap.issued_at_wib}</span>
          </div>
          <div className="flex justify-between">
            <span>Kasir</span>
            <span>{snap.cashier_name}</span>
          </div>
          <div className="flex justify-between">
            <span>Layanan</span>
            <span>{snap.service_type === "DINE_IN" ? `Meja ${snap.table_no || "-"}` : "Bungkus"}</span>
          </div>
        </div>

        <hr className="my-2 border-dashed border-black" />
        <div className="space-y-1 text-xs">
          {(snap.items || []).map((it: any, i: number) => (
            <div key={i}>
              <div className="font-semibold">{it.name}</div>
              <div className="flex justify-between">
                <span>
                  {it.qty} x {formatRupiah(it.unit_price)}
                </span>
                <span>{formatRupiah(it.subtotal)}</span>
              </div>
              {Number(it.discount) > 0 && (
                <div className="flex justify-between text-[11px]">
                  <span>  Diskon</span>
                  <span>-{formatRupiah(it.discount)}</span>
                </div>
              )}
            </div>
          ))}
        </div>

        <hr className="my-2 border-dashed border-black" />
        <div className="text-xs space-y-0.5">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatRupiah(snap.gross_total)}</span>
          </div>
          {Number(snap.discount_total) > 0 && (
            <div className="flex justify-between">
              <span>Diskon</span>
              <span>-{formatRupiah(snap.discount_total)}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-sm pt-1">
            <span>TOTAL</span>
            <span>{formatRupiah(snap.net_total)}</span>
          </div>
        </div>

        <hr className="my-2 border-dashed border-black" />
        <div className="text-xs space-y-1">
          {(snap.payments || []).map((p: any, idx: number) => (
            <div key={idx}>
              <div className="flex justify-between">
                <span>Bayar ({p.method === "CASH" ? "Tunai" : "QRIS"})</span>
                <span>{formatRupiah(p.amount_applied)}</span>
              </div>
              {p.method === "CASH" && p.cash_received && (
                <>
                  <div className="flex justify-between">
                    <span>  Uang Diterima</span>
                    <span>{formatRupiah(p.cash_received)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>  Kembalian</span>
                    <span>{formatRupiah(p.change_given)}</span>
                  </div>
                </>
              )}
              {p.provider_ref && <div className="text-[11px]">  Ref: {p.provider_ref}</div>}
            </div>
          ))}
        </div>

        <hr className="my-2 border-dashed border-black" />
        <div className="text-center text-xs">{snap.restaurant?.footer}</div>
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        {onReprint && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onReprint}
            disabled={reprinting}
          >
            <RefreshCw size={15} aria-hidden="true" />
            {reprinting ? "Mencatat Salinan..." : "Cetak Ulang (Tanda SALINAN)"}
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>
          <Printer size={15} aria-hidden="true" /> Cetak Struk ({widthMm}mm)
        </button>
      </div>
    </div>
  );
};

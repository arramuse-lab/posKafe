import React, { useCallback, useEffect, useState } from "react";
import { ArrowRight, Clock, RefreshCw, Users } from "lucide-react";
import { apiFetch } from "../lib/api";
import { elapsedMinutes, formatRupiah } from "../lib/format";
import { ErrorBanner, LoadingState, StatusBadge } from "../components/UiPrimitives";

export const TablesPage: React.FC<{ onOpenOrderInPos: (orderId: string) => void }> = ({
  onOpenOrderInPos
}) => {
  const [tables, setTables] = useState<any[]>([]);
  const [recentClosed, setRecentClosed] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, cRes] = await Promise.all([
        apiFetch<{ data: any[] }>("/tables"),
        apiFetch<{ data: any[] }>("/orders?status=CLOSED")
      ]);
      setTables(tRes.data);
      setRecentClosed(cRes.data.slice(0, 15));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const tableStatusBadge = (t: any) => {
    const ao = t.active_order;
    if (!ao) return <StatusBadge status="ACTIVE" customLabel="Kosong" />;
    if (ao.status === "SENT") return <StatusBadge status="SENT" customLabel="Dipesan" />;
    if (ao.status === "IN_PROGRESS") return <StatusBadge status="IN_PROGRESS" customLabel="Sedang Disiapkan" />;
    if (ao.status === "SERVED" && Number(ao.remaining_bill) > 0) {
      return <StatusBadge status="UNPAID" customLabel="Tersaji · Belum Lunas" />;
    }
    if (ao.status === "SERVED") return <StatusBadge status="SERVED" customLabel="Tersaji" />;
    return <StatusBadge status={ao.status} />;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold m-0">Meja &amp; Tagihan Terbuka</h1>
          <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
            Satu meja makan di tempat hanya dapat memiliki satu pesanan aktif agar tidak terjadi tagihan ganda.
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={load}>
          <RefreshCw size={15} aria-hidden="true" /> Segarkan
        </button>
      </div>

      <ErrorBanner error={error} onRetry={load} />

      {loading ? (
        <LoadingState label="Memuat status meja..." />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {tables.map((t) => {
              const ao = t.active_order;
              return (
                <div
                  key={t.id}
                  className="sheet p-4 flex flex-col justify-between gap-3"
                  style={{
                    borderLeft: ao ? "4px solid var(--warm)" : "4px solid var(--accent)"
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-lg font-extrabold">Meja {t.table_no}</div>
                      <div className="text-xs flex items-center gap-1.5 mt-0.5" style={{ color: "var(--fg-muted)" }}>
                        <span>{t.area}</span> · <Users size={12} aria-hidden="true" /> {t.capacity}
                      </div>
                    </div>
                    {tableStatusBadge(t)}
                  </div>

                  {ao ? (
                    <div className="space-y-1.5 text-xs pt-2" style={{ borderTop: "1px solid var(--border-hairline)" }}>
                      <div className="flex justify-between">
                        <span>No. Pesanan</span>
                        <span className="mono font-bold">{ao.order_no}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Petugas</span>
                        <span>{ao.opened_by_name}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={12} aria-hidden="true" /> Lama Tunggu
                        </span>
                        <span className="mono">{elapsedMinutes(ao.opened_at)} menit</span>
                      </div>
                      <div className="flex justify-between font-bold text-sm pt-1">
                        <span>Sisa Tagihan</span>
                        <span className="money" style={{ color: "var(--warm)" }}>
                          {formatRupiah(ao.remaining_bill)}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm w-full mt-2"
                        onClick={() => onOpenOrderInPos(ao.id)}
                      >
                        Buka di Kasir <ArrowRight size={14} aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <div className="text-xs pt-2" style={{ color: "var(--fg-muted)", borderTop: "1px solid var(--border-hairline)" }}>
                      Siap menerima tamu baru
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <section className="sheet overflow-hidden">
            <div className="px-4 py-3 font-bold text-sm" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
              Pesanan Selesai Terbaru
            </div>
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>No. Pesanan</th>
                    <th>Meja / Layanan</th>
                    <th>Petugas</th>
                    <th>Status</th>
                    <th className="money">Total Tagihan</th>
                    <th className="money">Dibayar</th>
                  </tr>
                </thead>
                <tbody>
                  {recentClosed.map((o) => (
                    <tr key={o.id}>
                      <td className="mono font-semibold">{o.order_no}</td>
                      <td>{o.table_no ? `Meja ${o.table_no}` : "Bungkus"}</td>
                      <td>{o.opened_by_name}</td>
                      <td><StatusBadge status={o.status} /></td>
                      <td className="money">{formatRupiah(o.billed_total)}</td>
                      <td className="money">{formatRupiah(o.paid_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
};

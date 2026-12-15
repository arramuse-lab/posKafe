import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock, Flame, Printer, Radio, RefreshCw } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch, generateIdempotencyKey, IS_STATIC_DEMO } from "../lib/api";
import { elapsedMinutes, formatDateTimeWib } from "../lib/format";
import {
  EmptyState,
  ErrorBanner,
  LoadingState,
  StatusBadge,
  SuccessBanner
} from "../components/UiPrimitives";

export const KitchenPage: React.FC = () => {
  const { can } = useAuth();
  const [tickets, setTickets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    try {
      const res = await apiFetch<{ data: any[] }>("/kitchen/tickets");
      setTickets(res.data);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTickets();

    // Real-time Server-Sent Events + 4-second polling fallback & reconnect resync (Section 2)
    let es: EventSource | null = null;
    if (!IS_STATIC_DEMO) {
      try {
        es = new EventSource("/api/v1/kitchen/stream", { withCredentials: true });
        es.addEventListener("connected", () => {
          setSseConnected(true);
          loadTickets();
        });
        es.addEventListener("kitchen", () => {
          loadTickets();
        });
        es.onerror = () => {
          setSseConnected(false);
        };
      } catch {
        setSseConnected(false);
      }
    }

    const poll = setInterval(loadTickets, 4000);
    return () => {
      clearInterval(poll);
      es?.close();
    };
  }, [loadTickets]);

  const handleAction = async (ticket: any, action: "start" | "ready" | "fulfill" | "reprint") => {
    setBusyId(`${ticket.id}:${action}`);
    setError(null);
    try {
      if (action === "start") {
        await apiFetch(`/kitchen/tickets/${ticket.id}/start`, {
          method: "POST",
          idempotencyKey: generateIdempotencyKey("kds-start")
        });
        setNotice(`Tiket ${ticket.ticket_no} dimulai (DIPROSES).`);
      } else if (action === "ready") {
        await apiFetch(`/kitchen/tickets/${ticket.id}/ready`, {
          method: "POST",
          idempotencyKey: generateIdempotencyKey("kds-ready")
        });
        setNotice(`Tiket ${ticket.ticket_no} ditandai SIAP SAJI.`);
      } else if (action === "fulfill") {
        const items = (ticket.items || [])
          .map((ti: any) => ({
            ticket_item_id: ti.id,
            qty: Number(ti.qty) - Number(ti.qty_served) - Number(ti.qty_cancelled)
          }))
          .filter((x: any) => x.qty > 0);
        if (items.length > 0) {
          await apiFetch(`/orders/${ticket.order_id}/fulfillments`, {
            method: "POST",
            idempotencyKey: generateIdempotencyKey("kds-fulfill"),
            body: { items }
          });
          setNotice(`Tiket ${ticket.ticket_no} dikonfirmasi TERSAJI. Stok bahan dikurangi otomatis.`);
        }
      } else if (action === "reprint") {
        await apiFetch(`/kitchen/tickets/${ticket.id}/reprint`, { method: "POST" });
        setNotice(`Cetak ulang tiket ${ticket.ticket_no} (SALINAN) dicatat.`);
      }
      await loadTickets();
    } catch (err) {
      setError(err);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold m-0">Layar Dapur (KDS)</h1>
          <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
            Antrean diurutkan menurut waktu masuk. Status proses dan siap belum mengurangi persediaan hingga konfirmasi serah.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={sseConnected ? "badge badge-green" : "badge badge-warm"}>
            <Radio size={13} aria-hidden="true" />
            {IS_STATIC_DEMO
              ? "Mode Demo Lokal (Polling 4 dtk)"
              : sseConnected
                ? "Real-time SSE Aktif"
                : "Sinkronisasi Polling 4 dtk"}
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadTickets}>
            <RefreshCw size={14} aria-hidden="true" /> Segarkan
          </button>
        </div>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={notice} onDismiss={() => setNotice(null)} />

      {loading ? (
        <LoadingState label="Memuat antrean dapur..." />
      ) : tickets.length === 0 ? (
        <EmptyState
          title="Antrean dapur kosong"
          description="Tiket pesanan baru dari kasir akan muncul secara otomatis di layar ini."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {tickets.map((t) => {
            const waitMins = elapsedMinutes(t.sent_at);
            return (
              <article
                key={t.id}
                className="sheet overflow-hidden flex flex-col justify-between"
                style={{
                  borderTop:
                    t.status === "READY"
                      ? "4px solid var(--success)"
                      : t.status === "IN_PROGRESS"
                        ? "4px solid var(--warm)"
                        : "4px solid var(--accent)"
                }}
              >
                <div>
                  <div
                    className="px-4 py-3 flex items-start justify-between gap-2"
                    style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}
                  >
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-base">
                          {t.service_type === "DINE_IN" ? `Meja ${t.table_no}` : "Bungkus"}
                        </span>
                        {t.is_addition && <span className="badge badge-warm">PESANAN TAMBAHAN</span>}
                        {t.reprint_count > 0 && (
                          <span className="badge badge-neutral">CETAK ULANG #{t.reprint_count}</span>
                        )}
                      </div>
                      <div className="text-xs mono mt-0.5" style={{ color: "var(--fg-secondary)" }}>
                        {t.ticket_no} · {t.order_no}
                      </div>
                    </div>
                    <div className="text-right">
                      <StatusBadge status={t.status} />
                      <div className="text-xs mono mt-1 inline-flex items-center gap-1" style={{ color: waitMins > 15 ? "var(--danger)" : "var(--fg-secondary)" }}>
                        <Clock size={12} aria-hidden="true" /> {waitMins} mnt
                      </div>
                    </div>
                  </div>

                  <div className="p-4 space-y-2.5">
                    <div className="text-xs" style={{ color: "var(--fg-muted)" }}>
                      Masuk: {formatDateTimeWib(t.sent_at)}
                    </div>
                    <ul className="m-0 p-0 list-none divide-y divide-[var(--border-hairline)]">
                      {t.items.map((it: any) => (
                        <li key={it.id} className="py-2 flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-sm">{it.name_snapshot}</div>
                            {it.notes && (
                              <div className="text-xs font-semibold mt-0.5" style={{ color: "var(--warm)" }}>
                                Catatan: {it.notes}
                              </div>
                            )}
                          </div>
                          <span className="mono font-extrabold text-base px-2 py-0.5 rounded" style={{ backgroundColor: "var(--bg-subtle)" }}>
                            x{it.qty - it.qty_cancelled}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div
                  className="p-3 flex flex-wrap gap-2"
                  style={{ borderTop: "1px solid var(--border-hairline)", backgroundColor: "var(--bg-subtle)" }}
                >
                  {t.status === "QUEUED" && can("kitchen.update") && (
                    <button
                      id={`btn-kds-start-${t.id}`}
                      type="button"
                      className="btn btn-warm flex-1"
                      disabled={busyId !== null}
                      onClick={() => handleAction(t, "start")}
                    >
                      <Flame size={15} aria-hidden="true" /> Mulai Masak
                    </button>
                  )}
                  {(t.status === "QUEUED" || t.status === "IN_PROGRESS") && can("kitchen.update") && (
                    <button
                      id={`btn-kds-ready-${t.id}`}
                      type="button"
                      className="btn btn-primary flex-1"
                      disabled={busyId !== null}
                      onClick={() => handleAction(t, "ready")}
                    >
                      <CheckCircle2 size={15} aria-hidden="true" /> Siap Saji
                    </button>
                  )}
                  {t.status === "READY" && can("orders.fulfill") && (
                    <button
                      id={`btn-kds-fulfill-${t.id}`}
                      type="button"
                      className="btn btn-primary flex-1"
                      disabled={busyId !== null}
                      onClick={() => handleAction(t, "fulfill")}
                    >
                      Konfirmasi Serah
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    aria-label={`Cetak ulang tiket ${t.ticket_no}`}
                    disabled={busyId !== null}
                    onClick={() => handleAction(t, "reprint")}
                  >
                    <Printer size={15} aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

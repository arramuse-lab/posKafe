import React, { useCallback, useEffect, useState } from "react";
import { Check, RefreshCw, ShieldAlert, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../lib/api";
import { formatDateTimeWib, formatRupiah } from "../lib/format";
import { EmptyState, ErrorBanner, LoadingState, StatusBadge, SuccessBanner } from "../components/UiPrimitives";

export const ApprovalsAuditPage: React.FC = () => {
  const { user, can } = useAuth();
  const [tab, setTab] = useState<"approvals" | "audit">("approvals");
  const [approvals, setApprovals] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const promises: Promise<any>[] = [];
      if (can("approvals.view")) promises.push(apiFetch<{ data: any[] }>("/approvals").then((r) => setApprovals(r.data)));
      if (can("audit.view")) promises.push(apiFetch<{ data: any[] }>("/audit-logs").then((r) => setAuditLogs(r.data)));
      await Promise.all(promises);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [can]);

  useEffect(() => {
    load();
  }, [load]);

  const decide = async (id: string, action: "approve" | "reject") => {
    setBusyId(id);
    setError(null);
    try {
      await apiFetch(`/approvals/${id}/${action}`, {
        method: "POST",
        body: { decision_note: action === "approve" ? "Disetujui pemeriksa" : "Ditolak pemeriksa" }
      });
      setNotice(`Permintaan #${id} berhasil ${action === "approve" ? "disetujui" : "ditolak"}.`);
      await load();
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
          <h1 className="text-2xl font-extrabold m-0">Persetujuan Maker-Checker &amp; Jejak Audit</h1>
          <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
            Pembuat permintaan tidak dapat menyetujui permintaannya sendiri. Seluruh jejak audit bersifat permanen.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
          <RefreshCw size={14} aria-hidden="true" /> Segarkan
        </button>
      </div>

      <div className="flex gap-2">
        <button type="button" className={`btn btn-sm ${tab === "approvals" ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab("approvals")}>
          Antrean Persetujuan ({approvals.length})
        </button>
        {can("audit.view") && (
          <button type="button" className={`btn btn-sm ${tab === "audit" ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab("audit")}>
            Jejak Audit ({auditLogs.length})
          </button>
        )}
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={notice} onDismiss={() => setNotice(null)} />

      {loading ? (
        <LoadingState />
      ) : tab === "approvals" ? (
        approvals.length === 0 ? (
          <EmptyState title="Belum ada permintaan persetujuan" />
        ) : (
          <section className="sheet overflow-hidden">
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Jenis Aksi</th>
                    <th>Entitas</th>
                    <th className="money">Nominal</th>
                    <th>Pemohon &amp; Alasan</th>
                    <th>Status</th>
                    <th>Keputusan</th>
                  </tr>
                </thead>
                <tbody>
                  {approvals.map((a) => {
                    const isSelf = a.requested_by === user?.id;
                    return (
                      <tr key={a.id}>
                        <td className="mono font-bold">#{a.id}</td>
                        <td className="mono text-xs">{a.action_type}</td>
                        <td className="mono text-xs">{a.entity_type} #{a.entity_id}</td>
                        <td className="money font-bold">{formatRupiah(a.amount)}</td>
                        <td className="text-xs">
                          <div className="font-semibold">{a.requested_by_name}</div>
                          <div>{a.reason}</div>
                        </td>
                        <td><StatusBadge status={a.status} /></td>
                        <td>
                          {a.status === "PENDING" && can("approvals.decide") ? (
                            isSelf ? (
                              <span className="text-xs inline-flex items-center gap-1" style={{ color: "var(--warm)" }}>
                                <ShieldAlert size={14} aria-hidden="true" /> Butuh pemeriksa lain
                              </span>
                            ) : (
                              <div className="flex gap-1.5">
                                <button type="button" className="btn btn-primary btn-sm" disabled={busyId !== null} onClick={() => decide(a.id, "approve")}>
                                  <Check size={14} aria-hidden="true" /> Setujui
                                </button>
                                <button type="button" className="btn btn-danger btn-sm" disabled={busyId !== null} onClick={() => decide(a.id, "reject")}>
                                  <X size={14} aria-hidden="true" /> Tolak
                                </button>
                              </div>
                            )
                          ) : (
                            <span className="text-xs">{a.decided_by_name || "-"}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )
      ) : (
        <section className="sheet overflow-hidden">
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Waktu WIB</th>
                  <th>Petugas</th>
                  <th>Aksi</th>
                  <th>Entitas</th>
                  <th>IP</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="text-xs mono">{formatDateTimeWib(l.occurred_at)}</td>
                    <td className="text-sm">{l.full_name || l.username || "Sistem"}</td>
                    <td className="mono text-xs font-semibold">{l.action}</td>
                    <td className="mono text-xs">{l.entity_type} {l.entity_id ? `#${l.entity_id}` : ""}</td>
                    <td className="mono text-xs">{l.client_ip || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

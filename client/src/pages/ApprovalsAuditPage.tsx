import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Check, KeyRound, RefreshCw, Search, Shield, ShieldAlert, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../lib/api";
import { formatDateTimeWib, formatRupiah } from "../lib/format";
import {
  EmptyState,
  ErrorBanner,
  LoadingState,
  Modal,
  StatusBadge,
  SuccessBanner
} from "../components/UiPrimitives";

interface PermissionItem {
  id: string;
  code: string;
  name: string;
  description?: string | null;
}

interface RoleItem {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  permissions: PermissionItem[];
}

const PERM_GROUP_LABELS: Record<string, string> = {
  dashboard: "Dashboard & Ringkasan",
  reports: "Laporan Keuangan & Operasional",
  orders: "Pesanan & Kasir",
  payments: "Pembayaran & QRIS",
  refunds: "Pengembalian Dana (Refund)",
  discounts: "Diskon",
  shifts: "Sif Kasir",
  kitchen: "Layar Dapur (KDS)",
  catalog: "Menu & Katalog",
  recipes: "Resep & HPP",
  inventory: "Gudang & Persediaan",
  stock_counts: "Stok Opname",
  purchases: "Pembelian & Pemasok",
  expenses: "Beban Operasional",
  payables: "Utang Usaha",
  qris: "Pencairan QRIS",
  bank: "Rekonsiliasi Bank",
  treasury: "Kas, Bank & Modal",
  journals: "Jurnal & Buku Besar",
  periods: "Periode Akuntansi",
  approvals: "Persetujuan Maker-Checker",
  audit: "Jejak Audit",
  users: "Pengguna & Otorisasi",
  settings: "Pengaturan Restoran & Meja"
};

export const ApprovalsAuditPage: React.FC = () => {
  const { user, can, refresh } = useAuth();
  const canViewAuthz = can("users.view") || can("users.manage");
  const canManageAuthz = can("users.manage");
  const isOwnerOrAdmin = Boolean(
    user?.roles.includes("OWNER") || user?.roles.includes("ADMIN") || canManageAuthz
  );

  const [tab, setTab] = useState<"approvals" | "authz" | "audit">(
    can("approvals.view") ? "approvals" : canViewAuthz ? "authz" : "audit"
  );
  const [approvals, setApprovals] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Modal edit otorisasi peran
  const [editingRole, setEditingRole] = useState<RoleItem | null>(null);
  const [selectedPermIds, setSelectedPermIds] = useState<string[]>([]);
  const [permSearch, setPermSearch] = useState("");
  const [permReason, setPermReason] = useState("");
  const [savingPerms, setSavingPerms] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const promises: Promise<any>[] = [];
      if (can("approvals.view")) {
        promises.push(apiFetch<{ data: any[] }>("/approvals").then((r) => setApprovals(r.data)));
      }
      if (can("audit.view")) {
        promises.push(apiFetch<{ data: any[] }>("/audit-logs").then((r) => setAuditLogs(r.data)));
      }
      if (canViewAuthz) {
        promises.push(apiFetch<{ data: RoleItem[] }>("/roles").then((r) => setRoles(r.data)));
        promises.push(apiFetch<{ data: PermissionItem[] }>("/permissions").then((r) => setPermissions(r.data)));
      }
      await Promise.all(promises);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [can, canViewAuthz]);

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

  const openRoleAuthzModal = (role: RoleItem) => {
    setEditingRole(role);
    setSelectedPermIds((role.permissions || []).map((p) => String(p.id)));
    setPermSearch("");
    setPermReason(`Pembaruan otorisasi izin peran ${role.name}`);
    setError(null);
  };

  const togglePerm = (permId: string) => {
    setSelectedPermIds((prev) =>
      prev.includes(permId) ? prev.filter((id) => id !== permId) : [...prev, permId]
    );
  };

  const toggleGroupPerms = (groupItems: PermissionItem[]) => {
    const ids = groupItems.map((p) => String(p.id));
    const allSelected = ids.every((id) => selectedPermIds.includes(id));
    if (allSelected) {
      setSelectedPermIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedPermIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  const handleSaveRolePerms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRole || savingPerms) return;
    if (permReason.trim().length < 3) {
      setError(new Error("Alasan perubahan otorisasi wajib diisi (minimal 3 karakter)."));
      return;
    }
    setSavingPerms(true);
    setError(null);
    try {
      await apiFetch(`/roles/${editingRole.id}/permissions`, {
        method: "PUT",
        body: {
          permission_ids: selectedPermIds,
          reason: permReason.trim()
        }
      });
      setNotice(`Otorisasi izin untuk peran ${editingRole.name} berhasil disimpan (${selectedPermIds.length} izin aktif).`);
      setEditingRole(null);
      await load();
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setSavingPerms(false);
    }
  };

  const groupedPermissions = useMemo(() => {
    const q = permSearch.trim().toLowerCase();
    const filtered = permissions.filter((p) => {
      if (!q) return true;
      const prefix = p.code.split(".")[0];
      const grp = PERM_GROUP_LABELS[prefix] || prefix;
      return (
        p.code.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q) ||
        grp.toLowerCase().includes(q)
      );
    });
    const map = new Map<string, PermissionItem[]>();
    for (const p of filtered) {
      const prefix = p.code.split(".")[0];
      const list = map.get(prefix) ?? [];
      list.push(p);
      map.set(prefix, list);
    }
    return Array.from(map.entries());
  }, [permissions, permSearch]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold m-0">Persetujuan, Otorisasi &amp; Jejak Audit</h1>
          <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
            Kelola antrean maker-checker, atur matriks otorisasi/izin tiap peran (Pemilik &amp; Administrator), dan telusuri jejak audit permanen.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
          <RefreshCw size={14} aria-hidden="true" /> Segarkan
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {can("approvals.view") && (
          <button
            id="tab-approvals"
            type="button"
            className={`btn btn-sm ${tab === "approvals" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setTab("approvals")}
          >
            Antrean Persetujuan ({approvals.length})
          </button>
        )}
        {canViewAuthz && isOwnerOrAdmin && (
          <button
            id="tab-authorization"
            type="button"
            className={`btn btn-sm ${tab === "authz" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setTab("authz")}
          >
            <Shield size={14} aria-hidden="true" /> Otorisasi &amp; Izin ({roles.length} Peran)
          </button>
        )}
        {can("audit.view") && (
          <button
            id="tab-audit-logs"
            type="button"
            className={`btn btn-sm ${tab === "audit" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setTab("audit")}
          >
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
      ) : tab === "authz" ? (
        <section className="sheet overflow-hidden">
          <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
            <div>
              <div className="font-bold text-sm">Matriks Otorisasi &amp; Hak Akses Peran (RBAC Server)</div>
              <div className="text-xs" style={{ color: "var(--fg-secondary)" }}>
                Pemilik dan Administrator dapat memberikan atau mencabut izin (mis. <code className="mono">reports.view</code>, <code className="mono">journals.reverse</code>, <code className="mono">settings.manage</code>) pada tiap peran. Setiap perubahan dicatat pada Jejak Audit.
              </div>
            </div>
          </div>
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Peran</th>
                  <th>Keterangan Kewenangan</th>
                  <th className="num">Izin Aktif</th>
                  <th>Akses Laporan &amp; Utama</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {roles.map((r) => {
                  const codes = new Set((r.permissions || []).map((p) => p.code));
                  return (
                    <tr key={r.id}>
                      <td>
                        <div className="font-bold text-sm">{r.name}</div>
                        <div className="mono text-xs" style={{ color: "var(--fg-muted)" }}>{r.code}</div>
                      </td>
                      <td className="text-xs" style={{ color: "var(--fg-secondary)" }}>
                        {r.description || "-"}
                      </td>
                      <td className="num font-bold mono">
                        {r.permissions?.length ?? 0} / {permissions.length}
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {codes.has("reports.view") && <span className="badge badge-green">reports.view</span>}
                          {codes.has("dashboard.view") && <span className="badge badge-green">dashboard.view</span>}
                          {codes.has("users.manage") && <span className="badge badge-warm">users.manage</span>}
                          {codes.has("approvals.decide") && <span className="badge badge-neutral">approvals.decide</span>}
                          {codes.has("journals.reverse") && <span className="badge badge-neutral">journals.reverse</span>}
                        </div>
                      </td>
                      <td>
                        {canManageAuthz ? (
                          <button
                            id={`btn-edit-role-authz-${r.code}`}
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => openRoleAuthzModal(r)}
                          >
                            <KeyRound size={14} aria-hidden="true" /> Atur Izin
                          </button>
                        ) : (
                          <span className="text-xs" style={{ color: "var(--fg-muted)" }}>Hanya lihat</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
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

      {/* Modal Editor Otorisasi Peran */}
      <Modal
        open={Boolean(editingRole)}
        title={editingRole ? `Atur Otorisasi Izin — ${editingRole.name} (${editingRole.code})` : "Atur Otorisasi Izin"}
        onClose={() => !savingPerms && setEditingRole(null)}
        maxWidth="780px"
      >
        {editingRole && (
          <form onSubmit={handleSaveRolePerms} className="space-y-4" noValidate>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs" style={{ color: "var(--fg-secondary)" }}>
                Terpilih <strong className="mono">{selectedPermIds.length}</strong> dari{" "}
                <strong className="mono">{permissions.length}</strong> izin.
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="authz-perm-search" className="sr-only">Cari izin</label>
                <div className="relative">
                  <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: "var(--fg-muted)" }} aria-hidden="true" />
                  <input
                    id="authz-perm-search"
                    className="field-input pl-8"
                    style={{ minHeight: "36px", fontSize: "0.875rem" }}
                    placeholder="Cari izin (mis. reports.view)..."
                    value={permSearch}
                    onChange={(e) => setPermSearch(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3 max-h-[46vh] overflow-y-auto pr-1">
              {groupedPermissions.map(([prefix, items]) => {
                const allChecked = items.every((p) => selectedPermIds.includes(String(p.id)));
                return (
                  <div key={prefix} className="sheet-subtle p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-xs uppercase tracking-wide">
                        {PERM_GROUP_LABELS[prefix] || prefix}
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => toggleGroupPerms(items)}
                      >
                        {allChecked ? "Kosongkan Grup" : "Pilih Semua Grup"}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {items.map((p) => {
                        const checked = selectedPermIds.includes(String(p.id));
                        return (
                          <label
                            key={p.id}
                            htmlFor={`perm-chk-${p.id}`}
                            className="sheet p-2.5 flex items-start gap-2.5 cursor-pointer text-xs"
                          >
                            <input
                              id={`perm-chk-${p.id}`}
                              type="checkbox"
                              checked={checked}
                              onChange={() => togglePerm(String(p.id))}
                              className="mt-0.5 w-4 h-4 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="font-bold mono">{p.code}</div>
                              <div className="font-medium">{p.name}</div>
                              {p.description && (
                                <div style={{ color: "var(--fg-muted)" }}>{p.description}</div>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div>
              <label htmlFor="authz-reason" className="field-label">Alasan Perubahan Otorisasi *</label>
              <input
                id="authz-reason"
                className="field-input"
                value={permReason}
                onChange={(e) => setPermReason(e.target.value)}
                placeholder="Contoh: Berikan izin reports.view kepada Administrator"
                required
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={savingPerms}
                onClick={() => setEditingRole(null)}
              >
                Batal
              </button>
              <button id="btn-save-role-authz" type="submit" className="btn btn-primary" disabled={savingPerms}>
                {savingPerms ? "Menyimpan..." : "Simpan Otorisasi Izin"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

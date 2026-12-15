import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Edit3,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Search,
  Shield,
  Sliders,
  Store,
  UserCheck,
  UserPlus,
  Users,
  UserX
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { FLASH_PRESETS, useFlashTheme } from "../context/ThemeContext";
import { apiFetch } from "../lib/api";
import {
  getInitials,
  groupPermissionLabel,
  PermissionOption,
  RoleOption,
  UserProfileEditorModal,
  UserProfileRecord
} from "../components/UserProfileEditorModal";
import { ErrorBanner, LoadingState, Modal, StatusBadge, SuccessBanner } from "../components/UiPrimitives";

type SettingsTab = "users" | "roles" | "appearance" | "restaurant";

const EMPLOYMENT_LABEL: Record<string, string> = {
  TETAP: "Tetap",
  KONTRAK: "Kontrak",
  PARUH_WAKTU: "Paruh Waktu",
  MAGANG: "Magang"
};

export const AdminSettingsPage: React.FC = () => {
  const { user: currentUser, can, refresh } = useAuth();
  const { theme, setPreset, updateTheme, resetTheme } = useFlashTheme();

  const [tab, setTab] = useState<SettingsTab>(() => (can("users.view") ? "users" : "appearance"));
  const [settings, setSettings] = useState<any>(null);
  const [registers, setRegisters] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [users, setUsers] = useState<UserProfileRecord[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [permissions, setPermissions] = useState<PermissionOption[]>([]);
  const [reason, setReason] = useState("Pembaruan identitas restoran");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // User list filters
  const [userSearch, setUserSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");

  // User Profile Editor Modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<"create" | "edit">("edit");
  const [editingUser, setEditingUser] = useState<UserProfileRecord | null>(null);

  // Quick Status Toggle Confirmation Modal
  const [toggleTarget, setToggleTarget] = useState<{ user: UserProfileRecord; nextActive: boolean } | null>(null);
  const [toggleReason, setToggleReason] = useState("");

  // Role Permission Editor Modal
  const [editingRole, setEditingRole] = useState<RoleOption | null>(null);
  const [rolePermIds, setRolePermIds] = useState<string[]>([]);
  const [rolePermReason, setRolePermReason] = useState("");

  // New Register Form
  const [newRegCode, setNewRegCode] = useState("");
  const [newRegName, setNewRegName] = useState("");
  const [newRegCashAcc, setNewRegCashAcc] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sRes, regRes, accRes] = await Promise.all([
        apiFetch<{ data: any }>("/settings"),
        apiFetch<{ data: any[] }>("/registers"),
        apiFetch<{ data: any[] }>("/accounts")
      ]);
      setSettings(sRes.data);
      setRegisters(regRes.data);
      setAccounts(accRes.data);
      const cashDrawer = accRes.data.find((a: any) => a.code === "1101") || accRes.data[0];
      if (cashDrawer) setNewRegCashAcc((prev) => prev || String(cashDrawer.id));

      if (can("users.view")) {
        const [uRes, rRes, pRes] = await Promise.all([
          apiFetch<{ data: UserProfileRecord[] }>("/users"),
          apiFetch<{ data: RoleOption[] }>("/roles"),
          apiFetch<{ data: PermissionOption[] }>("/permissions")
        ]);
        setUsers(uRes.data);
        setRoles(rRes.data);
        setPermissions(pRes.data);
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [can]);

  useEffect(() => {
    load();
  }, [load]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter === "ACTIVE" && !u.is_active) return false;
      if (statusFilter === "INACTIVE" && u.is_active) return false;
      if (roleFilter !== "ALL" && !u.roles.some((r) => r.code === roleFilter)) return false;
      if (!q) return true;
      const haystack = [
        u.username,
        u.full_name,
        u.employee_code || "",
        u.job_title || "",
        u.department || "",
        u.duty_summary || "",
        u.phone || "",
        u.email || "",
        ...u.roles.map((r) => `${r.name} ${r.code}`)
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [users, userSearch, statusFilter, roleFilter]);

  const activeUserCount = useMemo(() => users.filter((u) => u.is_active).length, [users]);
  const inactiveUserCount = users.length - activeUserCount;

  const groupedPermissions = useMemo(() => {
    const m = new Map<string, PermissionOption[]>();
    for (const p of permissions) {
      const grp = groupPermissionLabel(p.code);
      if (!m.has(grp)) m.set(grp, []);
      m.get(grp)!.push(p);
    }
    return [...m.entries()];
  }, [permissions]);

  const openQuickToggle = (u: UserProfileRecord) => {
    const nextActive = !u.is_active;
    setToggleTarget({ user: u, nextActive });
    setToggleReason(
      nextActive
        ? `Mengaktifkan kembali akun ${u.username} (${u.full_name})`
        : `Menonaktifkan sementara akun ${u.username} (${u.full_name})`
    );
  };

  const confirmQuickToggle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!toggleTarget) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/users/${toggleTarget.user.id}/status`, {
        method: "PATCH",
        body: {
          is_active: toggleTarget.nextActive,
          reason: toggleReason.trim() || "Perubahan status aktif pengguna"
        }
      });
      setNotice(
        toggleTarget.nextActive
          ? `Akun ${toggleTarget.user.full_name} (@${toggleTarget.user.username}) berhasil diaktifkan kembali.`
          : `Akun ${toggleTarget.user.full_name} (@${toggleTarget.user.username}) berhasil dinonaktifkan dan sesi aktifnya dicabut.`
      );
      setToggleTarget(null);
      await load();
    } catch (err) {
      setError(err);
      setToggleTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const openRolePermEditor = (r: RoleOption) => {
    setEditingRole(r);
    setRolePermIds((r.permissions || []).map((p) => String(p.id)));
    setRolePermReason(`Pembaruan matriks izin peran ${r.name}`);
  };

  const handleSaveRolePermissions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRole) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/roles/${editingRole.id}/permissions`, {
        method: "PUT",
        body: {
          permission_ids: rolePermIds,
          reason: rolePermReason.trim() || `Pembaruan izin peran ${editingRole.name}`
        }
      });
      setNotice(`Matriks izin untuk peran ${editingRole.name} berhasil diperbarui.`);
      setEditingRole(null);
      await load();
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/settings", {
        method: "PUT",
        body: {
          name: settings.name,
          address: settings.address,
          phone: settings.phone,
          timezone: settings.timezone,
          receipt_footer: settings.receipt_footer,
          receipt_width_mm: Number(settings.receipt_width_mm),
          row_version: Number(settings.row_version),
          reason
        }
      });
      setNotice("Identitas restoran dan konfigurasi struk berhasil diperbarui dan dicatat di audit.");
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRegCode.trim() || !newRegName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/registers", {
        method: "POST",
        body: {
          code: newRegCode.trim(),
          name: newRegName.trim(),
          cash_account_id: newRegCashAcc
        }
      });
      setNewRegCode("");
      setNewRegName("");
      setNotice("Perangkat laci kasir baru berhasil ditambahkan.");
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState />;

  const activePresetMeta = FLASH_PRESETS.find((p) => p.id === theme.preset) || FLASH_PRESETS[0];

  return (
    <div className="space-y-5">
      {/* FlashSEO Settings Hero Banner */}
      <section className="sheet p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold m-0">Pengaturan Pengguna, Profil &amp; Tampilan</h1>
          <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
            Atur status aktif atau nonaktif akun karyawan, sunting detail profil dan tugas, kelola matriks izin, serta sesuaikan gaya tampilan Liquid Glass.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {can("users.view") && (
            <>
              <span className="badge badge-green">
                <UserCheck size={13} aria-hidden="true" /> {activeUserCount} Aktif
              </span>
              <span className={inactiveUserCount > 0 ? "badge badge-danger" : "badge badge-neutral"}>
                <UserX size={13} aria-hidden="true" /> {inactiveUserCount} Nonaktif
              </span>
            </>
          )}
          <span className="badge badge-accent">
            <Palette size={13} aria-hidden="true" /> {activePresetMeta.label}
          </span>
        </div>
      </section>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={notice} onDismiss={() => setNotice(null)} />

      {/* Segmented Section Tabs */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Kategori pengaturan">
        {can("users.view") && (
          <button
            id="settings-tab-users"
            type="button"
            role="tab"
            aria-selected={tab === "users"}
            className={`flash-tab ${tab === "users" ? "is-active" : ""}`}
            onClick={() => setTab("users")}
          >
            <Users size={15} aria-hidden="true" /> Pengguna &amp; Karyawan ({users.length})
          </button>
        )}
        {can("users.view") && (
          <button
            id="settings-tab-roles"
            type="button"
            role="tab"
            aria-selected={tab === "roles"}
            className={`flash-tab ${tab === "roles" ? "is-active" : ""}`}
            onClick={() => setTab("roles")}
          >
            <Shield size={15} aria-hidden="true" /> Peran &amp; Matriks Izin ({roles.length})
          </button>
        )}
        <button
          id="settings-tab-appearance"
          type="button"
          role="tab"
          aria-selected={tab === "appearance"}
          className={`flash-tab ${tab === "appearance" ? "is-active" : ""}`}
          onClick={() => setTab("appearance")}
        >
          <Sliders size={15} aria-hidden="true" /> Tampilan &amp; Liquid Glass
        </button>
        <button
          id="settings-tab-restaurant"
          type="button"
          role="tab"
          aria-selected={tab === "restaurant"}
          className={`flash-tab ${tab === "restaurant" ? "is-active" : ""}`}
          onClick={() => setTab("restaurant")}
        >
          <Store size={15} aria-hidden="true" /> Restoran &amp; Perangkat
        </button>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: PENGGUNA, STATUS AKTIF/NONAKTIF & PROFILE USER EDITOR           */}
      {/* ===================================================================== */}
      {tab === "users" && can("users.view") && (
        <div className="space-y-4">
          {/* Hairline Summary Strip */}
          <section className="sheet overflow-hidden">
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-x divide-[var(--border-hairline)]">
              <div className="p-4">
                <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--fg-muted)" }}>
                  Total Karyawan
                </div>
                <div className="text-2xl font-extrabold mono mt-1">{users.length}</div>
              </div>
              <div className="p-4">
                <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--fg-muted)" }}>
                  Akun Aktif
                </div>
                <div className="text-2xl font-extrabold mono mt-1" style={{ color: "var(--success)" }}>
                  {activeUserCount}
                </div>
              </div>
              <div className="p-4">
                <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--fg-muted)" }}>
                  Akun Nonaktif
                </div>
                <div className="text-2xl font-extrabold mono mt-1" style={{ color: inactiveUserCount > 0 ? "var(--danger)" : "var(--fg-muted)" }}>
                  {inactiveUserCount}
                </div>
              </div>
              <div className="p-4">
                <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--fg-muted)" }}>
                  Peran Tersedia
                </div>
                <div className="text-2xl font-extrabold mono mt-1" style={{ color: "var(--accent)" }}>
                  {roles.length}
                </div>
              </div>
            </div>
          </section>

          {/* Search, Filters & Add Button */}
          <section className="sheet p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3 flex-1 min-w-[260px]">
              <div className="flex-1 min-w-[200px]">
                <label htmlFor="user-search-input" className="field-label">
                  Cari Karyawan, Username, atau Tugas
                </label>
                <div className="relative">
                  <Search
                    size={15}
                    className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{ color: "var(--fg-muted)" }}
                    aria-hidden="true"
                  />
                  <input
                    id="user-search-input"
                    type="search"
                    className="field-input"
                    style={{ paddingLeft: "2.25rem" }}
                    placeholder="pemilik, kasir1, dapur1, gudang1..."
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                  />
                </div>
              </div>

              <div className="w-40">
                <label htmlFor="user-status-filter" className="field-label">
                  Status Akun
                </label>
                <select
                  id="user-status-filter"
                  className="field-input"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as "ALL" | "ACTIVE" | "INACTIVE")}
                >
                  <option value="ALL">Semua Status</option>
                  <option value="ACTIVE">Aktif Saja</option>
                  <option value="INACTIVE">Nonaktif Saja</option>
                </select>
              </div>

              <div className="w-48">
                <label htmlFor="user-role-filter" className="field-label">
                  Filter Peran
                </label>
                <select
                  id="user-role-filter"
                  className="field-input"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                >
                  <option value="ALL">Semua Peran</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.code}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {can("users.manage") && (
              <button
                id="btn-add-user"
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setEditorMode("create");
                  setEditingUser(null);
                  setEditorOpen(true);
                }}
              >
                <UserPlus size={16} aria-hidden="true" /> Tambah Karyawan &amp; Akun
              </button>
            )}
          </section>

          {/* Users & Employee Management Table */}
          <section className="sheet overflow-hidden">
            <div
              className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
              style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}
            >
              <div className="font-bold text-sm">
                Daftar Akun Karyawan &amp; Kontrol Aktivasi ({filteredUsers.length})
              </div>
              <div className="text-xs" style={{ color: "var(--fg-muted)" }}>
                Klik sakelar untuk mengaktifkan atau menonaktifkan akun, atau buka Editor Profil untuk mengubah detail karyawan dan tugas.
              </div>
            </div>

            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Karyawan &amp; Akun</th>
                    <th>Peran &amp; Uraian Tugas</th>
                    <th>Status Akses</th>
                    {can("users.manage") && <th className="num">Tindakan</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u) => {
                    const isSelf = String(u.id) === String(currentUser?.id);
                    return (
                      <tr key={u.id} style={{ opacity: u.is_active ? 1 : 0.72 }}>
                        <td className="min-w-[220px]">
                          <div className="flex items-start gap-2.5">
                            <div
                              className="w-9 h-9 rounded-full flex items-center justify-center font-extrabold text-xs shrink-0 mt-0.5"
                              style={{
                                backgroundColor: u.is_active ? "var(--accent)" : "var(--bg-subtle)",
                                color: u.is_active ? "#ffffff" : "var(--fg-muted)",
                                border: u.is_active ? "none" : "1px solid var(--border-strong)"
                              }}
                              aria-hidden="true"
                            >
                              {getInitials(u.full_name)}
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-sm flex flex-wrap items-center gap-1.5">
                                <span>{u.full_name}</span>
                                {isSelf && <span className="badge badge-accent">Anda</span>}
                              </div>
                              <div className="text-xs mt-0.5 flex flex-wrap items-center gap-1.5" style={{ color: "var(--fg-secondary)" }}>
                                <span className="mono font-semibold" style={{ color: "var(--accent)" }}>
                                  @{u.username}
                                </span>
                                {u.employee_code && <span className="mono">· {u.employee_code}</span>}
                              </div>
                              <div className="text-xs mt-0.5" style={{ color: "var(--fg-muted)" }}>
                                {u.job_title || "-"}
                                {u.department ? ` · ${u.department}` : ""}
                                {u.employment_status ? ` · ${EMPLOYMENT_LABEL[u.employment_status] || u.employment_status}` : ""}
                              </div>
                              <div className="text-[11px] mt-0.5 flex flex-wrap items-center gap-x-2" style={{ color: "var(--fg-muted)" }}>
                                {u.work_schedule && <span>{u.work_schedule}</span>}
                                {u.phone && <span className="mono">{u.phone}</span>}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="min-w-[240px]">
                          <div className="flex flex-wrap gap-1 mb-1">
                            {u.roles.map((r) => (
                              <span key={r.id} className="badge badge-accent">
                                {r.name}
                              </span>
                            ))}
                            {u.effective_permissions && (
                              <span className="badge badge-neutral mono">
                                {u.effective_permissions.length} izin
                              </span>
                            )}
                          </div>
                          <div className="text-xs leading-relaxed" style={{ color: "var(--fg-secondary)" }}>
                            {u.duty_summary || u.roles.map((r) => r.description).filter(Boolean).join(" ") || "-"}
                          </div>
                        </td>

                        <td className="whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            {can("users.manage") && (
                              <button
                                id={`toggle-user-status-${u.username}`}
                                type="button"
                                role="switch"
                                aria-checked={u.is_active}
                                aria-label={`${u.is_active ? "Nonaktifkan" : "Aktifkan"} akun ${u.username}`}
                                disabled={isSelf || busy}
                                title={
                                  isSelf
                                    ? "Akun yang sedang Anda pakai tidak dapat dinonaktifkan"
                                    : u.is_active
                                      ? `Nonaktifkan ${u.username}`
                                      : `Aktifkan ${u.username}`
                                }
                                className="flash-switch"
                                onClick={() => openQuickToggle(u)}
                              >
                                <span className="flash-switch-thumb" />
                              </button>
                            )}
                            <StatusBadge
                              status={u.is_active ? "ACTIVE" : "CANCELLED"}
                              customLabel={u.is_active ? "Aktif" : "Nonaktif"}
                            />
                          </div>
                        </td>

                        {can("users.manage") && (
                          <td className="num whitespace-nowrap">
                            <button
                              id={`btn-edit-user-${u.username}`}
                              type="button"
                              className="btn btn-secondary btn-sm whitespace-nowrap"
                              onClick={() => {
                                setEditorMode("edit");
                                setEditingUser(u);
                                setEditorOpen(true);
                              }}
                            >
                              <Edit3 size={14} aria-hidden="true" /> Edit Profil &amp; Tugas
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <tr>
                      <td colSpan={4} className="text-center py-8" style={{ color: "var(--fg-muted)" }}>
                        Tidak ada akun karyawan yang cocok dengan filter pencarian.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: PERAN & MATRIKS IZIN                                            */}
      {/* ===================================================================== */}
      {tab === "roles" && can("users.view") && (
        <section className="sheet overflow-hidden">
          <div
            className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
            style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}
          >
            <div className="font-bold text-sm">Matriks Peran &amp; Kewenangan (RBAC Server)</div>
            <div className="text-xs" style={{ color: "var(--fg-muted)" }}>
              Perubahan izin pada peran langsung berlaku pada semua karyawan yang memegang peran tersebut.
            </div>
          </div>
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Peran</th>
                  <th>Uraian Kewenangan</th>
                  <th className="num">Pengguna Aktif</th>
                  <th className="num">Jumlah Izin</th>
                  {can("users.manage") && <th className="num">Pengaturan</th>}
                </tr>
              </thead>
              <tbody>
                {roles.map((r) => {
                  const memberCount = users.filter(
                    (u) => u.is_active && u.roles.some((ur) => ur.code === r.code)
                  ).length;
                  return (
                    <tr key={r.id}>
                      <td className="font-bold whitespace-nowrap">
                        {r.name} <span className="mono text-xs" style={{ color: "var(--fg-muted)" }}>({r.code})</span>
                      </td>
                      <td className="text-sm">{r.description}</td>
                      <td className="num font-semibold">{memberCount}</td>
                      <td className="num font-bold">{r.permissions?.length ?? 0}</td>
                      {can("users.manage") && (
                        <td className="num">
                          <button
                            id={`btn-edit-role-${r.code.toLowerCase()}`}
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openRolePermEditor(r)}
                          >
                            <Shield size={14} aria-hidden="true" /> Atur Izin
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: TAMPILAN & LIQUID GLASS (FlashSEO Theme Settings Studio)        */}
      {/* ===================================================================== */}
      {tab === "appearance" && (
        <div className="space-y-5">
          <section className="sheet p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
              <div>
                <h2 className="text-base font-bold m-0">1. Gaya Desain &amp; Liquid Glass</h2>
                <p className="text-xs mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
                  Pilih preset awal untuk memperbarui seluruh kaca transparan, sudut kotak, dan palet warna secara langsung. Anda tetap bisa menyetel tiap kontrol secara manual.
                </p>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={resetTheme}>
                <RotateCcw size={14} aria-hidden="true" /> Kembalikan Bawaan
              </button>
            </div>

            {/* 4 FlashSEO Preset Swatch Tiles */}
            <div className="flash-preset-grid" role="radiogroup" aria-label="Preset gaya desain">
              {FLASH_PRESETS.map((p) => {
                const selected = theme.preset === p.id;
                return (
                  <button
                    key={p.id}
                    id={`theme-preset-${p.id}`}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`flash-preset-tile ${selected ? "is-selected" : ""}`}
                    onClick={() => setPreset(p.id)}
                  >
                    <span className={`flash-preset-swatch flash-preset-swatch--${p.id}`} aria-hidden="true" />
                    <strong className="text-sm">{p.label}</strong>
                    <span className="text-xs leading-snug" style={{ color: "var(--fg-secondary)" }}>
                      {p.desc}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Layout, Borderless, Glow & Sliders */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="space-y-3">
                <div>
                  <span className="field-label">Posisi Sidebar Navigasi</span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      id="theme-sidebar-left"
                      type="button"
                      className={`btn btn-sm ${theme.sidebarPosition === "left" ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => updateTheme({ sidebarPosition: "left" })}
                    >
                      Sidebar Kiri
                    </button>
                    <button
                      id="theme-sidebar-right"
                      type="button"
                      className={`btn btn-sm ${theme.sidebarPosition === "right" ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => updateTheme({ sidebarPosition: "right" })}
                    >
                      Sidebar Kanan
                    </button>
                  </div>
                </div>

                <div>
                  <span className="field-label">Garis Tepi Kartu &amp; Panel</span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={`btn btn-sm ${!theme.borderless ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => updateTheme({ borderless: false })}
                    >
                      Dengan Garis Tepi
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${theme.borderless ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => updateTheme({ borderless: true })}
                    >
                      Tanpa Garis Tepi (Borderless)
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-2.5 text-sm cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={theme.ambientGlow}
                    onChange={(e) => updateTheme({ ambientGlow: e.target.checked })}
                    className="w-4 h-4 accent-[var(--accent)]"
                  />
                  <span>Tampilkan cahaya ambien lembut di belakang Liquid Glass</span>
                </label>
              </div>

              <div className="space-y-3.5">
                <div>
                  <div className="flex items-center justify-between text-xs font-semibold mb-1">
                    <label htmlFor="slider-radius">Sudut Kotak (Corner Radius)</label>
                    <span className="mono font-bold">{theme.boxRadius}px</span>
                  </div>
                  <input
                    id="slider-radius"
                    type="range"
                    min={0}
                    max={24}
                    step={1}
                    value={theme.boxRadius}
                    onChange={(e) => updateTheme({ boxRadius: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs font-semibold mb-1">
                    <label htmlFor="slider-opacity">Opasitas Liquid Glass</label>
                    <span className="mono font-bold">{theme.glassOpacity}%</span>
                  </div>
                  <input
                    id="slider-opacity"
                    type="range"
                    min={5}
                    max={100}
                    step={1}
                    value={theme.glassOpacity}
                    onChange={(e) => updateTheme({ glassOpacity: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs font-semibold mb-1">
                    <label htmlFor="slider-blur">Blur Latar Kaca (Backdrop Blur)</label>
                    <span className="mono font-bold">{theme.glassBlur}px</span>
                  </div>
                  <input
                    id="slider-blur"
                    type="range"
                    min={0}
                    max={32}
                    step={1}
                    value={theme.glassBlur}
                    onChange={(e) => updateTheme({ glassBlur: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
              </div>
            </div>
          </section>

          <section className="sheet p-5 space-y-4">
            <h2 className="text-base font-bold m-0 pb-3" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
              2. Palet Warna Antarmuka
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {(
                [
                  { key: "colorCanvas", label: "Latar Kanvas" },
                  { key: "colorSurface", label: "Tint Kaca / Kartu" },
                  { key: "colorAccent", label: "Warna Aksen Utama" },
                  { key: "colorAccentHover", label: "Aksen Saat Hover" },
                  { key: "colorHeading", label: "Teks Judul" },
                  { key: "colorBody", label: "Teks Isi" },
                  { key: "colorMuted", label: "Teks Sekunder / Meta" }
                ] as const
              ).map((item) => (
                <div key={item.key}>
                  <label htmlFor={`color-${item.key}`} className="field-label">
                    {item.label}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id={`color-${item.key}`}
                      type="color"
                      value={theme[item.key]}
                      onChange={(e) => updateTheme({ [item.key]: e.target.value })}
                      className="w-11 h-10 rounded cursor-pointer border border-[var(--border-strong)] p-0.5 bg-transparent"
                    />
                    <span className="mono text-xs font-semibold uppercase" style={{ color: "var(--fg-secondary)" }}>
                      {theme[item.key]}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: IDENTITAS RESTORAN & PERANGKAT KASIR                            */}
      {/* ===================================================================== */}
      {tab === "restaurant" && (
        <div className="space-y-5">
          {settings && (
            <section className="sheet p-5">
              <h2 className="text-base font-bold mt-0 mb-4 pb-3" style={{ borderBottom: "1px solid var(--border-hairline)" }}>
                Identitas Restoran &amp; Struk Termal
              </h2>
              <form onSubmit={handleSaveSettings} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="set-name" className="field-label">Nama Restoran</label>
                    <input
                      id="set-name"
                      type="text"
                      required
                      className="field-input"
                      value={settings.name}
                      onChange={(e) => setSettings({ ...settings, name: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="set-phone" className="field-label">Nomor Telepon</label>
                    <input
                      id="set-phone"
                      type="text"
                      required
                      className="field-input"
                      value={settings.phone}
                      onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label htmlFor="set-addr" className="field-label">Alamat</label>
                    <input
                      id="set-addr"
                      type="text"
                      required
                      className="field-input"
                      value={settings.address}
                      onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="set-footer" className="field-label">Catatan Kaki Struk</label>
                    <input
                      id="set-footer"
                      type="text"
                      className="field-input"
                      value={settings.receipt_footer}
                      onChange={(e) => setSettings({ ...settings, receipt_footer: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="set-width" className="field-label">Lebar Kertas Termal</label>
                    <select
                      id="set-width"
                      className="field-input"
                      value={settings.receipt_width_mm}
                      onChange={(e) => setSettings({ ...settings, receipt_width_mm: Number(e.target.value) })}
                    >
                      <option value={80}>80 mm</option>
                      <option value={58}>58 mm</option>
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <label htmlFor="set-reason" className="field-label">Alasan Perubahan (Wajib untuk Audit)</label>
                    <input
                      id="set-reason"
                      type="text"
                      required
                      className="field-input"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </div>
                </div>
                {can("settings.manage") && (
                  <button type="submit" className="btn btn-primary" disabled={busy}>
                    <Save size={15} aria-hidden="true" /> Simpan Pengaturan
                  </button>
                )}
              </form>
            </section>
          )}

          <section className="sheet overflow-hidden">
            <div
              className="px-4 py-3 font-bold text-sm"
              style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}
            >
              Perangkat Laci Kasir ({registers.length})
            </div>
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Kode</th>
                    <th>Nama Perangkat</th>
                    <th>Akun Kas Terhubung</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {registers.map((reg) => (
                    <tr key={reg.id}>
                      <td className="mono font-bold">{reg.code}</td>
                      <td>{reg.name}</td>
                      <td className="mono text-xs">
                        {reg.cash_account_code} · {reg.cash_account_name}
                      </td>
                      <td>
                        <StatusBadge status={reg.is_active ? "ACTIVE" : "RETIRED"} customLabel={reg.is_active ? "Aktif" : "Nonaktif"} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {can("settings.manage") && (
              <form
                onSubmit={handleCreateRegister}
                className="p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                style={{ borderTop: "1px solid var(--border-hairline)", backgroundColor: "var(--bg-subtle)" }}
              >
                <div>
                  <label htmlFor="reg-code" className="field-label">Kode Laci Baru</label>
                  <input
                    id="reg-code"
                    type="text"
                    required
                    className="field-input mono"
                    placeholder="KASIR-03"
                    value={newRegCode}
                    onChange={(e) => setNewRegCode(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="reg-name" className="field-label">Nama Laci Kasir</label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    className="field-input"
                    placeholder="Laci Kasir Teras"
                    value={newRegName}
                    onChange={(e) => setNewRegName(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="reg-acc" className="field-label">Akun Kas</label>
                  <select
                    id="reg-acc"
                    className="field-input"
                    value={newRegCashAcc}
                    onChange={(e) => setNewRegCashAcc(e.target.value)}
                  >
                    {accounts
                      .filter((a: any) => a.is_cash_equivalent)
                      .map((a: any) => (
                        <option key={a.id} value={a.id}>
                          {a.code} — {a.name}
                        </option>
                      ))}
                  </select>
                </div>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  <Plus size={15} aria-hidden="true" /> Tambah Laci
                </button>
              </form>
            )}
          </section>
        </div>
      )}

      {/* Profile User Editor Modal */}
      <UserProfileEditorModal
        open={editorOpen}
        mode={editorMode}
        targetUser={editingUser}
        roles={roles}
        allPermissions={permissions}
        currentUserId={currentUser?.id || ""}
        onClose={() => setEditorOpen(false)}
        onSaved={async (saved, msg) => {
          setNotice(msg);
          await load();
          if (currentUser && String(saved.id) === String(currentUser.id)) {
            await refresh();
          }
        }}
      />

      {/* Quick Activate / Deactivate Confirmation Modal */}
      <Modal
        open={Boolean(toggleTarget)}
        title={
          toggleTarget?.nextActive
            ? `Aktifkan Akun @${toggleTarget.user.username}`
            : `Nonaktifkan Akun @${toggleTarget?.user.username || ""}`
        }
        onClose={() => setToggleTarget(null)}
        maxWidth="480px"
      >
        {toggleTarget && (
          <form onSubmit={confirmQuickToggle} className="space-y-4">
            <div
              className="p-3.5 rounded-lg text-sm"
              style={{
                backgroundColor: toggleTarget.nextActive ? "var(--success-soft)" : "var(--danger-soft)",
                border: `1px solid ${toggleTarget.nextActive ? "var(--success)" : "var(--danger)"}`,
                color: "var(--fg-primary)"
              }}
            >
              {toggleTarget.nextActive ? (
                <>
                  Akun <strong>{toggleTarget.user.full_name}</strong> (<span className="mono">@{toggleTarget.user.username}</span>) akan diaktifkan kembali dan dapat masuk ke sistem sesuai peran yang dimiliki.
                </>
              ) : (
                <>
                  Akun <strong>{toggleTarget.user.full_name}</strong> (<span className="mono">@{toggleTarget.user.username}</span>) akan dinonaktifkan. Seluruh sesi login aktif pengguna ini langsung dicabut sampai akun diaktifkan kembali.
                </>
              )}
            </div>

            <div>
              <label htmlFor="toggle-status-reason" className="field-label">
                Alasan Perubahan Status (Tercatat di Audit) *
              </label>
              <input
                id="toggle-status-reason"
                type="text"
                required
                className="field-input"
                value={toggleReason}
                onChange={(e) => setToggleReason(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-secondary" onClick={() => setToggleTarget(null)} disabled={busy}>
                Batal
              </button>
              <button
                id="btn-confirm-toggle-status"
                type="submit"
                className={`btn ${toggleTarget.nextActive ? "btn-primary" : "btn-danger"}`}
                disabled={busy}
              >
                {busy
                  ? "Memproses..."
                  : toggleTarget.nextActive
                    ? "Aktifkan Akun"
                    : "Nonaktifkan Akun"}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Role Permissions Matrix Editor Modal */}
      <Modal
        open={Boolean(editingRole)}
        title={`Atur Izin Peran: ${editingRole?.name || ""}`}
        onClose={() => setEditingRole(null)}
        maxWidth="760px"
      >
        {editingRole && (
          <form onSubmit={handleSaveRolePermissions} className="space-y-4">
            <p className="text-sm m-0" style={{ color: "var(--fg-secondary)" }}>
              Centang kewenangan yang diizinkan untuk peran <strong>{editingRole.name}</strong> ({rolePermIds.length} dari {permissions.length} izin terpilih).
            </p>

            <div className="space-y-3 max-h-[50dvh] overflow-y-auto pr-1">
              {groupedPermissions.map(([groupName, groupPerms]) => (
                <div
                  key={groupName}
                  className="p-3 rounded-lg space-y-2"
                  style={{ backgroundColor: "var(--bg-subtle)", border: "1px solid var(--border-hairline)" }}
                >
                  <div className="font-bold text-xs uppercase tracking-wider" style={{ color: "var(--fg-muted)" }}>
                    {groupName}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {groupPerms.map((p) => {
                      const checked = rolePermIds.includes(String(p.id));
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            setRolePermIds((prev) =>
                              prev.includes(String(p.id))
                                ? prev.filter((id) => id !== String(p.id))
                                : [...prev, String(p.id)]
                            )
                          }
                          className="p-2 rounded text-left text-xs flex items-start gap-2 transition-colors"
                          style={{
                            backgroundColor: checked ? "var(--accent-soft)" : "var(--bg-surface)",
                            border: `1px solid ${checked ? "var(--accent)" : "var(--border-hairline)"}`
                          }}
                        >
                          <span
                            className="w-4 h-4 rounded flex items-center justify-center shrink-0 mt-0.5"
                            style={{
                              backgroundColor: checked ? "var(--accent)" : "transparent",
                              border: `1px solid ${checked ? "var(--accent)" : "var(--border-strong)"}`,
                              color: "#ffffff"
                            }}
                            aria-hidden="true"
                          >
                            {checked && <Check size={11} />}
                          </span>
                          <span className="min-w-0">
                            <span className="font-semibold block" style={{ color: "var(--fg-primary)" }}>
                              {p.name}
                            </span>
                            <span className="mono text-[10px]" style={{ color: "var(--fg-muted)" }}>
                              {p.code}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div>
              <label htmlFor="role-perm-reason" className="field-label">
                Alasan Perubahan Matriks Izin *
              </label>
              <input
                id="role-perm-reason"
                type="text"
                required
                className="field-input"
                value={rolePermReason}
                onChange={(e) => setRolePermReason(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-secondary" onClick={() => setEditingRole(null)} disabled={busy}>
                Batal
              </button>
              <button id="btn-save-role-perms" type="submit" className="btn btn-primary" disabled={busy}>
                <Save size={15} aria-hidden="true" /> {busy ? "Menyimpan..." : "Simpan Izin Peran"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

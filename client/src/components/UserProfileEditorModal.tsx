import React, { useEffect, useMemo, useState } from "react";
import {
  Briefcase,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Save,
  Shield,
  Sparkles,
  User as UserIcon
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { ErrorBanner, Modal, StatusBadge } from "./UiPrimitives";

export interface RoleOption {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  permissions?: Array<{ id: string; code: string; name: string }>;
}

export interface PermissionOption {
  id: string;
  code: string;
  name: string;
  description?: string | null;
}

export interface UserProfileRecord {
  id: string;
  employee_code?: string | null;
  full_name: string;
  username: string;
  email?: string | null;
  phone?: string | null;
  job_title?: string | null;
  department?: string | null;
  work_schedule?: string | null;
  employment_status?: string;
  hire_date?: string | null;
  address?: string | null;
  duty_summary?: string | null;
  notes?: string | null;
  is_active: boolean;
  last_login_at?: string | null;
  row_version?: number;
  roles: Array<{ id: string; code: string; name: string; description?: string | null }>;
  effective_permissions?: string[];
}

const DEPARTMENTS = [
  "Manajemen",
  "Operasional",
  "Kasir & Layanan",
  "Dapur",
  "Gudang & Pembelian",
  "Keuangan",
  "TI & Sistem"
];

const SCHEDULE_PRESETS = [
  "Fleksibel",
  "Sif Pagi (08:00-16:00)",
  "Sif Sore (15:00-23:00)",
  "Sif Penuh (09:00-18:00)",
  "Reguler (09:00-17:00)",
  "Reguler (07:00-15:00)"
];

const ROLE_DEFAULT_DUTIES: Record<string, string> = {
  OWNER: "Semua akses operasional, tinjauan dashboard, persetujuan strategis, kunci periode, dan seluruh laporan keuangan.",
  ADMIN: "Pengelolaan akun karyawan, status aktif/nonaktif pengguna, peran dan izin akses, pengaturan meja, serta perangkat kasir.",
  MANAGER: "Pengelolaan katalog menu, harga jual, versi resep aktif, serta persetujuan diskon, pembatalan, dan selisih kas/stok.",
  CASHIER: "Buka dan tutup sif kasir, catat pesanan makan di tempat atau bungkus, terima pembayaran tunai dan QRIS, serta cetak struk.",
  KITCHEN: "Pantau antrean tiket dapur secara langsung, ubah status masak dari antre ke diproses hingga siap saji, dan cek takaran resep.",
  WAREHOUSE: "Pengelolaan stok bahan baku dan pemasok, pencatatan faktur pembelian (PO), pelaksanaan stok opname, dan pengajuan bahan rusak.",
  FINANCE: "Pencatatan beban operasional, pelunasan utang pemasok, rekonsiliasi pencairan QRIS dan mutasi bank, jurnal, serta laporan keuangan."
};

export function groupPermissionLabel(code: string): string {
  const prefix = code.split(".")[0];
  const labels: Record<string, string> = {
    dashboard: "Dashboard",
    settings: "Pengaturan",
    users: "Pengguna & Peran",
    shifts: "Sif Kasir",
    catalog: "Katalog & Bahan",
    recipes: "Resep",
    orders: "Pesanan & Meja",
    discounts: "Diskon",
    kitchen: "Dapur (KDS)",
    payments: "Pembayaran",
    refunds: "Pengembalian Dana",
    inventory: "Persediaan & Stok",
    stock_counts: "Stok Opname",
    purchases: "Pembelian (PO)",
    expenses: "Beban",
    payables: "Utang",
    qris: "Pencairan QRIS",
    bank: "Rekonsiliasi Bank",
    treasury: "Kas & Modal",
    journals: "Jurnal & Buku Besar",
    periods: "Periode Akuntansi",
    reports: "Laporan Keuangan",
    approvals: "Persetujuan",
    audit: "Jejak Audit"
  };
  return labels[prefix] || prefix;
}

export function getInitials(name: string): string {
  const parts = String(name || "U")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export const UserProfileEditorModal: React.FC<{
  open: boolean;
  mode: "create" | "edit";
  targetUser: UserProfileRecord | null;
  roles: RoleOption[];
  allPermissions: PermissionOption[];
  currentUserId: string;
  onClose: () => void;
  onSaved: (saved: UserProfileRecord, message: string) => Promise<void> | void;
}> = ({
  open,
  mode,
  targetUser,
  roles,
  allPermissions,
  currentUserId,
  onClose,
  onSaved
}) => {
  const [section, setSection] = useState<"employee" | "account" | "roles">("employee");
  const [employeeCode, setEmployeeCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [department, setDepartment] = useState("Operasional");
  const [workSchedule, setWorkSchedule] = useState("Reguler (09:00-17:00)");
  const [employmentStatus, setEmploymentStatus] = useState("TETAP");
  const [hireDate, setHireDate] = useState("");
  const [address, setAddress] = useState("");
  const [dutySummary, setDutySummary] = useState("");
  const [notes, setNotes] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const isEditingSelf = mode === "edit" && targetUser && String(targetUser.id) === String(currentUserId);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setShowPassword(false);
    setSection("employee");

    if (mode === "edit" && targetUser) {
      setEmployeeCode(targetUser.employee_code || "");
      setFullName(targetUser.full_name || "");
      setUsername(targetUser.username || "");
      setEmail(targetUser.email || "");
      setPhone(targetUser.phone || "");
      setJobTitle(targetUser.job_title || "");
      setDepartment(targetUser.department || "Operasional");
      setWorkSchedule(targetUser.work_schedule || "");
      setEmploymentStatus(targetUser.employment_status || "TETAP");
      setHireDate(targetUser.hire_date || "");
      setAddress(targetUser.address || "");
      setDutySummary(targetUser.duty_summary || "");
      setNotes(targetUser.notes || "");
      setIsActive(Boolean(targetUser.is_active));
      setSelectedRoleIds(targetUser.roles.map((r) => String(r.id)));
      setPassword("");
      setReason(`Pembaruan profil karyawan dan tugas ${targetUser.username}`);
    } else {
      const cashierRole = roles.find((r) => r.code === "CASHIER") || roles[0];
      setEmployeeCode("");
      setFullName("");
      setUsername("");
      setEmail("");
      setPhone("");
      setJobTitle(cashierRole ? cashierRole.name : "");
      setDepartment("Kasir & Layanan");
      setWorkSchedule("Sif Pagi (08:00-16:00)");
      setEmploymentStatus("TETAP");
      setHireDate(new Date().toISOString().slice(0, 10));
      setAddress("");
      setDutySummary(cashierRole ? ROLE_DEFAULT_DUTIES[cashierRole.code] || cashierRole.description || "" : "");
      setNotes("");
      setIsActive(true);
      setSelectedRoleIds(cashierRole ? [String(cashierRole.id)] : []);
      setPassword("");
      setReason("Penambahan akun karyawan baru");
    }
  }, [open, mode, targetUser, roles]);

  const toggleRole = (roleId: string) => {
    setSelectedRoleIds((prev) =>
      prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId]
    );
  };

  const applyRoleDutyPreset = () => {
    const picked = roles.filter((r) => selectedRoleIds.includes(String(r.id)));
    if (picked.length === 0) return;
    const summary = picked
      .map((r) => ROLE_DEFAULT_DUTIES[r.code] || r.description || r.name)
      .join(" ");
    setDutySummary(summary);
    if (!jobTitle.trim() && picked[0]) {
      setJobTitle(picked[0].name);
    }
  };

  const effectivePermGroups = useMemo(() => {
    const codeSet = new Set<string>();
    for (const r of roles) {
      if (!selectedRoleIds.includes(String(r.id))) continue;
      for (const p of r.permissions || []) {
        codeSet.add(p.code);
      }
    }
    const permMeta = new Map(allPermissions.map((p) => [p.code, p]));
    const grouped = new Map<string, Array<{ code: string; name: string }>>();
    for (const code of [...codeSet].sort()) {
      const grp = groupPermissionLabel(code);
      if (!grouped.has(grp)) grouped.set(grp, []);
      grouped.get(grp)!.push({ code, name: permMeta.get(code)?.name || code });
    }
    return { total: codeSet.size, groups: [...grouped.entries()] };
  }, [roles, selectedRoleIds, allPermissions]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setSection("employee");
      setError("Nama lengkap karyawan minimal 2 karakter.");
      return;
    }
    if (username.trim().length < 3 || !/^[a-zA-Z0-9._-]+$/.test(username.trim())) {
      setSection("account");
      setError("Username minimal 3 karakter dan hanya boleh huruf, angka, titik, strip, atau garis bawah.");
      return;
    }
    if (mode === "create" && password.length < 8) {
      setSection("account");
      setError("Kata sandi pengguna baru minimal 8 karakter.");
      return;
    }
    if (mode === "edit" && password.trim() !== "" && password.length < 8) {
      setSection("account");
      setError("Kata sandi baru minimal 8 karakter jika ingin diatur ulang.");
      return;
    }
    if (selectedRoleIds.length === 0) {
      setSection("roles");
      setError("Pilih minimal satu peran akses untuk karyawan ini.");
      return;
    }
    if (reason.trim().length < 3) {
      setError("Isi alasan perubahan minimal 3 karakter untuk jejak audit.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "create") {
        const res = await apiFetch<{ data: UserProfileRecord }>("/users", {
          method: "POST",
          body: {
            employee_code: employeeCode.trim() || null,
            full_name: fullName.trim(),
            username: username.trim(),
            email: email.trim() || null,
            phone: phone.trim() || null,
            job_title: jobTitle.trim() || null,
            department: department.trim() || null,
            work_schedule: workSchedule.trim() || null,
            employment_status: employmentStatus,
            hire_date: hireDate.trim() || null,
            address: address.trim() || null,
            duty_summary: dutySummary.trim() || null,
            notes: notes.trim() || null,
            password,
            is_active: isActive,
            role_ids: selectedRoleIds,
            reason: reason.trim()
          }
        });
        await onSaved(res.data, `Akun karyawan ${res.data.full_name} (@${res.data.username}) berhasil dibuat.`);
      } else if (targetUser) {
        const res = await apiFetch<{ data: UserProfileRecord }>(`/users/${targetUser.id}`, {
          method: "PUT",
          body: {
            employee_code: employeeCode.trim() || null,
            full_name: fullName.trim(),
            username: username.trim(),
            email: email.trim() || null,
            phone: phone.trim() || null,
            job_title: jobTitle.trim() || null,
            department: department.trim() || null,
            work_schedule: workSchedule.trim() || null,
            employment_status: employmentStatus,
            hire_date: hireDate.trim() || null,
            address: address.trim() || null,
            duty_summary: dutySummary.trim() || null,
            notes: notes.trim() || null,
            is_active: isActive,
            role_ids: selectedRoleIds,
            new_password: password.trim() || undefined,
            row_version: targetUser.row_version,
            reason: reason.trim()
          }
        });
        await onSaved(
          res.data,
          `Profil karyawan dan tugas ${res.data.full_name} (@${res.data.username}) berhasil disimpan.`
        );
      }
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={mode === "create" ? "Tambah Karyawan & Akun Pengguna" : `Editor Profil Karyawan: ${targetUser?.full_name || ""}`}
      onClose={onClose}
      maxWidth="780px"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Live Identity Preview Strip */}
        <div
          className="p-3.5 rounded-lg flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: "var(--bg-subtle)",
            border: "1px solid var(--border-hairline)"
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-11 h-11 rounded-full flex items-center justify-center font-extrabold text-sm shrink-0"
              style={{
                backgroundColor: isActive ? "var(--accent)" : "var(--bg-hover)",
                color: isActive ? "#ffffff" : "var(--fg-muted)"
              }}
              aria-hidden="true"
            >
              {getInitials(fullName || username || "KB")}
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm truncate" style={{ color: "var(--fg-primary)" }}>
                {fullName.trim() || "Nama Karyawan Baru"}
              </div>
              <div className="text-xs flex flex-wrap items-center gap-2 mt-0.5" style={{ color: "var(--fg-secondary)" }}>
                <span className="mono font-semibold">@{username.trim() || "username"}</span>
                {employeeCode.trim() && <span className="mono">· {employeeCode.trim()}</span>}
                {jobTitle.trim() && <span>· {jobTitle.trim()}</span>}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={isActive ? "ACTIVE" : "RETIRED"} customLabel={isActive ? "Akun Aktif" : "Akun Nonaktif"} />
            <span className="badge badge-accent">{effectivePermGroups.total} izin akses</span>
          </div>
        </div>

        <ErrorBanner error={error} onDismiss={() => setError(null)} />

        {/* Sub-navigation Tabs */}
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Bagian editor profil">
          <button
            id="editor-tab-employee"
            type="button"
            role="tab"
            aria-selected={section === "employee"}
            className={`flash-tab ${section === "employee" ? "is-active" : ""}`}
            onClick={() => setSection("employee")}
          >
            <UserIcon size={15} aria-hidden="true" /> 1. Detail Karyawan
          </button>
          <button
            id="editor-tab-account"
            type="button"
            role="tab"
            aria-selected={section === "account"}
            className={`flash-tab ${section === "account" ? "is-active" : ""}`}
            onClick={() => setSection("account")}
          >
            <KeyRound size={15} aria-hidden="true" /> 2. Akun &amp; Status Aktif
          </button>
          <button
            id="editor-tab-roles"
            type="button"
            role="tab"
            aria-selected={section === "roles"}
            className={`flash-tab ${section === "roles" ? "is-active" : ""}`}
            onClick={() => setSection("roles")}
          >
            <Briefcase size={15} aria-hidden="true" /> 3. Peran &amp; Tugas ({selectedRoleIds.length})
          </button>
        </div>

        {/* SECTION 1: DETAIL KARYAWAN */}
        {section === "employee" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="editor-full-name" className="field-label">
                Nama Lengkap Karyawan *
              </label>
              <input
                id="editor-full-name"
                type="text"
                required
                className="field-input"
                placeholder="Contoh: Sari Dewi"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="editor-employee-code" className="field-label">
                Kode Karyawan
              </label>
              <input
                id="editor-employee-code"
                type="text"
                className="field-input mono"
                placeholder="Otomatis (mis. EMP-009)"
                value={employeeCode}
                onChange={(e) => setEmployeeCode(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="editor-job-title" className="field-label">
                Jabatan / Posisi
              </label>
              <input
                id="editor-job-title"
                type="text"
                className="field-input"
                placeholder="Contoh: Kasir Utama, Kepala Dapur"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="editor-department" className="field-label">
                Unit / Bagian Kerja
              </label>
              <select
                id="editor-department"
                className="field-input"
                value={DEPARTMENTS.includes(department) ? department : "Operasional"}
                onChange={(e) => setDepartment(e.target.value)}
              >
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="editor-phone" className="field-label">
                Nomor Telepon / WhatsApp
              </label>
              <input
                id="editor-phone"
                type="text"
                className="field-input"
                placeholder="0812-xxxx-xxxx"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="editor-email" className="field-label">
                Alamat Email
              </label>
              <input
                id="editor-email"
                type="email"
                className="field-input"
                placeholder="nama@omon-omon.local"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="editor-employment-status" className="field-label">
                Status Kepegawaian
              </label>
              <select
                id="editor-employment-status"
                className="field-input"
                value={employmentStatus}
                onChange={(e) => setEmploymentStatus(e.target.value)}
              >
                <option value="TETAP">Karyawan Tetap</option>
                <option value="KONTRAK">Kontrak</option>
                <option value="PARUH_WAKTU">Paruh Waktu</option>
                <option value="MAGANG">Magang / Training</option>
              </select>
            </div>

            <div>
              <label htmlFor="editor-hire-date" className="field-label">
                Tanggal Mulai Kerja
              </label>
              <input
                id="editor-hire-date"
                type="date"
                className="field-input"
                value={hireDate}
                onChange={(e) => setHireDate(e.target.value)}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="editor-work-schedule" className="field-label">
                Jadwal Sif / Jam Kerja
              </label>
              <input
                id="editor-work-schedule"
                type="text"
                className="field-input"
                placeholder="Contoh: Sif Pagi (08:00-16:00)"
                value={workSchedule}
                onChange={(e) => setWorkSchedule(e.target.value)}
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {SCHEDULE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setWorkSchedule(preset)}
                    className="btn btn-secondary btn-sm"
                    style={{ minHeight: "30px", fontSize: "0.75rem", padding: "0.2rem 0.55rem" }}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="editor-address" className="field-label">
                Alamat Domisili
              </label>
              <input
                id="editor-address"
                type="text"
                className="field-input"
                placeholder="Alamat tempat tinggal karyawan"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="editor-notes" className="field-label">
                Catatan Karyawan (Kontak Darurat / Keterangan Tambahan)
              </label>
              <textarea
                id="editor-notes"
                rows={2}
                className="field-input"
                placeholder="Contoh: Penanggung jawab laci kasir utama, kontak darurat keluarga"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>
        )}

        {/* SECTION 2: AKUN & STATUS AKSES */}
        {section === "account" && (
          <div className="space-y-4">
            <div
              className="p-4 rounded-lg flex flex-wrap items-center justify-between gap-4"
              style={{
                backgroundColor: isActive ? "var(--success-soft)" : "var(--danger-soft)",
                border: `1px solid ${isActive ? "var(--success)" : "var(--danger)"}`
              }}
            >
              <div className="min-w-0 flex-1">
                <div className="font-bold text-sm" style={{ color: isActive ? "var(--success)" : "var(--danger)" }}>
                  Status Akses Akun: {isActive ? "Aktif" : "Nonaktif"}
                </div>
                <p className="text-xs mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
                  {isActive
                    ? "Pengguna dapat masuk ke sistem sesuai peran dan izin yang ditetapkan."
                    : "Pengguna tidak bisa masuk ke sistem dan seluruh sesi aktif pada perangkat lain langsung dicabut."}
                </p>
                {isEditingSelf && (
                  <p className="text-xs mt-1 mb-0 font-semibold" style={{ color: "var(--fg-muted)" }}>
                    Anda sedang memakai akun ini, sehingga status aktif tidak bisa dimatikan dari sesi ini.
                  </p>
                )}
              </div>
              <button
                id="editor-is-active-switch"
                type="button"
                role="switch"
                aria-checked={isActive}
                aria-label="Aktifkan atau nonaktifkan akun pengguna"
                disabled={Boolean(isEditingSelf)}
                className="flash-switch"
                onClick={() => setIsActive((v) => !v)}
              >
                <span className="flash-switch-thumb" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="editor-username" className="field-label">
                  Nama Pengguna (Username Login) *
                </label>
                <input
                  id="editor-username"
                  type="text"
                  required
                  className="field-input mono"
                  placeholder="mis. kasir3"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
                <div className="text-xs mt-1" style={{ color: "var(--fg-muted)" }}>
                  Minimal 3 karakter. Hanya huruf, angka, titik, strip, atau garis bawah.
                </div>
              </div>

              <div>
                <label htmlFor="editor-password" className="field-label">
                  {mode === "create" ? "Kata Sandi Awal *" : "Atur Ulang Kata Sandi (Opsional)"}
                </label>
                <div className="flex gap-2">
                  <input
                    id="editor-password"
                    type={showPassword ? "text" : "password"}
                    className="field-input"
                    required={mode === "create"}
                    placeholder={mode === "create" ? "Minimal 8 karakter" : "Kosongkan jika tidak diganti"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm shrink-0"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <div className="text-xs mt-1" style={{ color: "var(--fg-muted)" }}>
                  {mode === "create"
                    ? "Gunakan minimal 8 karakter yang kuat."
                    : "Jika diisi, kata sandi diganti dan sesi akun di perangkat lain dicabut."}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SECTION 3: PERAN & URAIAN TUGAS */}
        {section === "roles" && (
          <div className="space-y-4">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <label className="field-label m-0">Pilih Peran Akses Karyawan (Bisa Lebih dari Satu) *</label>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={applyRoleDutyPreset}
                  disabled={selectedRoleIds.length === 0}
                >
                  <Sparkles size={14} aria-hidden="true" /> Salin Uraian Standar dari Peran
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {roles.map((r) => {
                  const checked = selectedRoleIds.includes(String(r.id));
                  return (
                    <button
                      key={r.id}
                      id={`editor-role-${r.code.toLowerCase()}`}
                      type="button"
                      onClick={() => toggleRole(String(r.id))}
                      className="p-3 rounded-lg text-left transition-colors flex items-start gap-2.5"
                      style={{
                        border: `2px solid ${checked ? "var(--accent)" : "var(--border-hairline)"}`,
                        backgroundColor: checked ? "var(--accent-soft)" : "var(--bg-subtle)"
                      }}
                    >
                      <span
                        className="w-5 h-5 rounded flex items-center justify-center shrink-0 mt-0.5"
                        style={{
                          backgroundColor: checked ? "var(--accent)" : "transparent",
                          border: `1.5px solid ${checked ? "var(--accent)" : "var(--border-strong)"}`,
                          color: "#ffffff"
                        }}
                        aria-hidden="true"
                      >
                        {checked && <Check size={13} />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm" style={{ color: "var(--fg-primary)" }}>
                            {r.name}
                          </span>
                          <span className="mono text-[11px]" style={{ color: "var(--fg-muted)" }}>
                            {r.permissions?.length ?? 0} izin
                          </span>
                        </div>
                        <div className="text-xs mt-0.5 leading-snug" style={{ color: "var(--fg-secondary)" }}>
                          {r.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="editor-duty-summary" className="field-label">
                Uraian Tugas &amp; Tanggung Jawab Harian
              </label>
              <textarea
                id="editor-duty-summary"
                rows={3}
                className="field-input"
                placeholder="Tuliskan rincian tugas harian karyawan ini, misalnya: Buka sif, catat pesanan meja/bungkus, terima tunai & QRIS, cetak struk."
                value={dutySummary}
                onChange={(e) => setDutySummary(e.target.value)}
              />
            </div>

            {/* Effective Permissions Preview */}
            <div
              className="p-3.5 rounded-lg space-y-2.5"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-hairline)"
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5" style={{ color: "var(--fg-muted)" }}>
                  <Shield size={13} aria-hidden="true" /> Pratinjau Izin Akses Efektif ({effectivePermGroups.total})
                </div>
              </div>
              {effectivePermGroups.groups.length === 0 ? (
                <div className="text-xs" style={{ color: "var(--fg-muted)" }}>
                  Pilih minimal satu peran untuk melihat daftar izin yang aktif.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
                  {effectivePermGroups.groups.map(([groupName, items]) => (
                    <div
                      key={groupName}
                      className="p-2 rounded text-xs"
                      style={{ backgroundColor: "var(--bg-surface)", border: "1px solid var(--border-hairline)" }}
                    >
                      <div className="font-bold mb-1" style={{ color: "var(--fg-primary)" }}>
                        {groupName}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {items.map((it) => (
                          <span
                            key={it.code}
                            className="px-1.5 py-0.5 rounded text-[11px]"
                            style={{ backgroundColor: "var(--bg-subtle)", color: "var(--fg-secondary)" }}
                            title={it.code}
                          >
                            {it.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Audit Reason & Footer Actions */}
        <div className="pt-3 space-y-3" style={{ borderTop: "1px solid var(--border-hairline)" }}>
          <div>
            <label htmlFor="editor-reason" className="field-label">
              Alasan Perubahan (Tercatat di Jejak Audit) *
            </label>
            <input
              id="editor-reason"
              type="text"
              required
              className="field-input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
              Batal
            </button>
            <button id="btn-save-user-editor" type="submit" className="btn btn-primary" disabled={busy}>
              <Save size={15} aria-hidden="true" />
              {busy ? "Menyimpan..." : mode === "create" ? "Buat Akun Karyawan" : "Simpan Profil & Tugas"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};

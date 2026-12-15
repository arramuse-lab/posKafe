import React, { useEffect, useState } from "react";
import { Briefcase, KeyRound, Save, Settings } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../lib/api";
import { getInitials } from "./UserProfileEditorModal";
import { ErrorBanner, Modal, StatusBadge, SuccessBanner } from "./UiPrimitives";

export const MyProfileModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onOpenUserAdmin?: () => void;
}> = ({ open, onClose, onOpenUserAdmin }) => {
  const { user, refresh, can } = useAuth();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [workSchedule, setWorkSchedule] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPwdSection, setShowPwdSection] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !user) return;
    setFullName(user.full_name || "");
    setEmail(user.email || "");
    setPhone(user.phone || "");
    setWorkSchedule(user.work_schedule || "");
    setAddress(user.address || "");
    setNotes(user.notes || "");
    setCurrentPassword("");
    setNewPassword("");
    setShowPwdSection(false);
    setError(null);
    setNotice(null);
  }, [open, user]);

  if (!user) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiFetch("/auth/profile", {
        method: "PUT",
        body: {
          full_name: fullName.trim(),
          email: email.trim() || null,
          phone: phone.trim() || null,
          work_schedule: workSchedule.trim() || null,
          address: address.trim() || null,
          notes: notes.trim() || null,
          ...(showPwdSection && newPassword.trim()
            ? { current_password: currentPassword, new_password: newPassword }
            : {})
        }
      });
      await refresh();
      setCurrentPassword("");
      setNewPassword("");
      setShowPwdSection(false);
      setNotice("Profil pribadi Anda berhasil diperbarui.");
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} title="Profil Karyawan & Tugas Saya" onClose={onClose} maxWidth="640px">
      <div className="space-y-4">
        <div
          className="p-4 rounded-lg flex flex-wrap items-center justify-between gap-3"
          style={{ backgroundColor: "var(--bg-subtle)", border: "1px solid var(--border-hairline)" }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-12 h-12 rounded-full flex items-center justify-center font-extrabold text-base shrink-0"
              style={{ backgroundColor: "var(--accent)", color: "#ffffff" }}
              aria-hidden="true"
            >
              {getInitials(user.full_name)}
            </div>
            <div className="min-w-0">
              <div className="font-bold text-base truncate" style={{ color: "var(--fg-primary)" }}>
                {user.full_name}
              </div>
              <div className="text-xs mt-0.5 flex flex-wrap items-center gap-1.5" style={{ color: "var(--fg-secondary)" }}>
                <span className="mono font-semibold">@{user.username}</span>
                {user.employee_code && <span className="mono">· {user.employee_code}</span>}
                {user.job_title && <span>· {user.job_title}</span>}
                {user.department && <span>({user.department})</span>}
              </div>
            </div>
          </div>
          <StatusBadge status="ACTIVE" customLabel="Aktif" />
        </div>

        {/* Assigned Roles & Task Summary */}
        <div
          className="p-3.5 rounded-lg space-y-2"
          style={{ backgroundColor: "var(--accent-soft)", border: "1px solid var(--border-hairline)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5" style={{ color: "var(--accent)" }}>
              <Briefcase size={13} aria-hidden="true" /> Peran &amp; Uraian Tugas Anda
            </div>
            <div className="flex flex-wrap gap-1">
              {(user.role_details && user.role_details.length > 0
                ? user.role_details.map((r) => r.name)
                : user.roles
              ).map((name) => (
                <span key={name} className="badge badge-accent">
                  {name}
                </span>
              ))}
            </div>
          </div>
          <p className="text-sm m-0 leading-relaxed" style={{ color: "var(--fg-primary)" }}>
            {user.duty_summary ||
              user.role_details?.map((r) => r.description).filter(Boolean).join(" ") ||
              "Uraian tugas mengikuti peran akses yang ditetapkan."}
          </p>
          <div className="text-xs" style={{ color: "var(--fg-muted)" }}>
            Status kepegawaian: <strong>{user.employment_status || "TETAP"}</strong>
            {user.hire_date ? ` · Bergabung ${user.hire_date}` : ""} · Total{" "}
            <strong>{user.permissions.length} izin aktif</strong>.
          </div>
        </div>

        <ErrorBanner error={error} onDismiss={() => setError(null)} />
        <SuccessBanner message={notice} onDismiss={() => setNotice(null)} />

        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="my-full-name" className="field-label">
                Nama Lengkap *
              </label>
              <input
                id="my-full-name"
                type="text"
                required
                className="field-input"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="my-phone" className="field-label">
                Nomor Telepon / WhatsApp
              </label>
              <input
                id="my-phone"
                type="text"
                className="field-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="my-email" className="field-label">
                Email
              </label>
              <input
                id="my-email"
                type="email"
                className="field-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="my-schedule" className="field-label">
                Jadwal Kerja
              </label>
              <input
                id="my-schedule"
                type="text"
                className="field-input"
                value={workSchedule}
                onChange={(e) => setWorkSchedule(e.target.value)}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="my-address" className="field-label">
                Alamat Domisili
              </label>
              <input
                id="my-address"
                type="text"
                className="field-input"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="my-notes" className="field-label">
                Catatan Tambahan
              </label>
              <textarea
                id="my-notes"
                rows={2}
                className="field-input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>

          <div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowPwdSection((v) => !v)}
            >
              <KeyRound size={14} aria-hidden="true" />
              {showPwdSection ? "Batalkan Ganti Kata Sandi" : "Ganti Kata Sandi Saya"}
            </button>
          </div>

          {showPwdSection && (
            <div
              className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 p-3.5 rounded-lg"
              style={{ backgroundColor: "var(--bg-subtle)", border: "1px solid var(--border-hairline)" }}
            >
              <div>
                <label htmlFor="my-cur-pwd" className="field-label">
                  Kata Sandi Saat Ini *
                </label>
                <input
                  id="my-cur-pwd"
                  type="password"
                  className="field-input"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="my-new-pwd" className="field-label">
                  Kata Sandi Baru (Min. 8 Karakter) *
                </label>
                <input
                  id="my-new-pwd"
                  type="password"
                  className="field-input"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3" style={{ borderTop: "1px solid var(--border-hairline)" }}>
            {can("users.manage") && onOpenUserAdmin ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  onClose();
                  onOpenUserAdmin();
                }}
              >
                <Settings size={14} aria-hidden="true" /> Kelola Semua Karyawan &amp; Akun
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
                Tutup
              </button>
              <button id="btn-save-my-profile" type="submit" className="btn btn-primary" disabled={busy}>
                <Save size={15} aria-hidden="true" /> {busy ? "Menyimpan..." : "Simpan Profil"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </Modal>
  );
};

import React, { useCallback, useEffect, useState } from "react";
import { Save } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../lib/api";
import { ErrorBanner, LoadingState, StatusBadge, SuccessBanner } from "../components/UiPrimitives";

export const AdminSettingsPage: React.FC = () => {
  const { can } = useAuth();
  const [settings, setSettings] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [reason, setReason] = useState("Pembaruan identitas restoran");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sRes = await apiFetch<{ data: any }>("/settings");
      setSettings(sRes.data);
      if (can("users.view")) {
        const [uRes, rRes] = await Promise.all([
          apiFetch<{ data: any[] }>("/users"),
          apiFetch<{ data: any[] }>("/roles")
        ]);
        setUsers(uRes.data);
        setRoles(rRes.data);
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
      setNotice("Identitas restoran dan konfigurasi struk berhasil diperbarui & dicatat di audit.");
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold m-0">Pengaturan Restoran, Pengguna &amp; Matriks Izin</h1>
        <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
          Perubahan sensitif selalu menyertakan alasan dan dicatat ke jejak audit.
        </p>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={notice} onDismiss={() => setNotice(null)} />

      {settings && (
        <section className="sheet p-5">
          <h2 className="text-base font-bold mt-0 mb-4">Identitas Restoran &amp; Struk Termal</h2>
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

      {users.length > 0 && (
        <section className="sheet overflow-hidden">
          <div className="px-4 py-3 font-bold text-sm" style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}>
            Pengguna &amp; Peran ({users.length})
          </div>
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Nama Lengkap</th>
                  <th>Peran</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="mono font-semibold">{u.username}</td>
                    <td>{u.full_name}</td>
                    <td>{u.roles.map((r: any) => r.name).join(", ")}</td>
                    <td><StatusBadge status={u.is_active ? "ACTIVE" : "RETIRED"} customLabel={u.is_active ? "Aktif" : "Nonaktif"} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {roles.length > 0 && (
        <section className="sheet overflow-hidden">
          <div className="px-4 py-3 font-bold text-sm" style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-hairline)" }}>
            Ringkasan Kewenangan Per Peran (RBAC Server)
          </div>
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Peran</th>
                  <th>Deskripsi</th>
                  <th className="num">Jumlah Izin</th>
                </tr>
              </thead>
              <tbody>
                {roles.map((r) => (
                  <tr key={r.id}>
                    <td className="font-bold">{r.name} <span className="mono text-xs">({r.code})</span></td>
                    <td className="text-sm">{r.description}</td>
                    <td className="num font-bold">{r.permissions.length}</td>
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

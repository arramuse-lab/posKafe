import React, { useEffect, useState } from "react";
import { Lock, LogIn, Moon, Sparkles, Square, Sun } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { FLASH_PRESETS, FlashPresetId, useFlashTheme } from "../context/ThemeContext";
import { apiFetch, IS_STATIC_DEMO } from "../lib/api";
import { ErrorBanner, StatusBadge } from "../components/UiPrimitives";

interface DemoAccountCard {
  id?: string;
  username: string;
  full_name?: string;
  job_title?: string | null;
  duty_summary?: string | null;
  roleLabel: string;
  is_active: boolean;
}

const FALLBACK_DEMO_ACCOUNTS: DemoAccountCard[] = [
  { username: "pemilik", roleLabel: "Pemilik (Semua akses & laporan)", is_active: true },
  { username: "kasir1", roleLabel: "Kasir (Sif, pesanan, bayar, struk)", is_active: true },
  { username: "dapur1", roleLabel: "Dapur (Antrean & status masak)", is_active: true },
  { username: "gudang1", roleLabel: "Gudang & Pembelian (Stok, PO, opname)", is_active: true },
  { username: "manajer", roleLabel: "Manajer (Menu, resep, persetujuan)", is_active: true },
  { username: "keuangan1", roleLabel: "Keuangan (Beban, utang, QRIS, jurnal)", is_active: true },
  { username: "admin", roleLabel: "Administrator (Pengguna & perangkat)", is_active: true }
];

const ROLE_SHORT_HINT: Record<string, string> = {
  OWNER: "Pemilik (Semua akses & laporan)",
  CASHIER: "Kasir (Sif, pesanan, bayar, struk)",
  KITCHEN: "Dapur (Antrean & status masak)",
  WAREHOUSE: "Gudang & Pembelian (Stok, PO, opname)",
  MANAGER: "Manajer (Menu, resep, persetujuan)",
  FINANCE: "Keuangan (Beban, utang, QRIS, jurnal)",
  ADMIN: "Administrator (Pengguna & perangkat)"
};

const PRESET_SHORT: Array<{ id: FlashPresetId; label: string; icon: React.ReactNode }> = [
  { id: "liquid-glass", label: "Liquid Glass", icon: <Sparkles size={13} aria-hidden="true" /> },
  { id: "default-white", label: "White", icon: <Sun size={13} aria-hidden="true" /> },
  { id: "flat-box", label: "Flat Box", icon: <Square size={13} aria-hidden="true" /> },
  { id: "midnight-glass", label: "Midnight", icon: <Moon size={13} aria-hidden="true" /> }
];

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const { theme, setPreset } = useFlashTheme();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [accounts, setAccounts] = useState<DemoAccountCard[]>(FALLBACK_DEMO_ACCOUNTS);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ data: any[] }>("/auth/demo-accounts")
      .then((res) => {
        if (cancelled || !Array.isArray(res.data) || res.data.length === 0) return;
        const mapped: DemoAccountCard[] = res.data.map((u) => {
          const primaryRole = u.roles?.[0];
          const hint = primaryRole ? ROLE_SHORT_HINT[primaryRole.code] || primaryRole.name : "Pengguna";
          const multiRole =
            u.roles && u.roles.length > 1
              ? u.roles.map((r: any) => r.name).join(" + ")
              : hint;
          return {
            id: u.id,
            username: u.username,
            full_name: u.full_name,
            job_title: u.job_title,
            duty_summary: u.duty_summary,
            roleLabel: multiRole,
            is_active: Boolean(u.is_active)
          };
        });
        setAccounts(mapped);
      })
      .catch(() => {
        // Production environment disables demo-accounts endpoint; keep fallback clean
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(username, password);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const activePresetLabel = FLASH_PRESETS.find((p) => p.id === theme.preset)?.label || "Liquid Glass";

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center p-4 md:p-6 gap-4">
      {/* Compact FlashSEO Theme Switcher Strip */}
      <div className="w-full max-w-5xl flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold" style={{ color: "var(--fg-muted)" }}>
          Gaya Antarmuka: <strong style={{ color: "var(--fg-primary)" }}>{activePresetLabel}</strong>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pilih gaya tema">
          {PRESET_SHORT.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              className={`flash-tab ${theme.preset === p.id ? "is-active" : ""}`}
              style={{ minHeight: "34px", padding: "0.25rem 0.7rem", fontSize: "0.78rem" }}
            >
              {p.icon} {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="w-full max-w-5xl grid grid-cols-1 md:grid-cols-12 sheet overflow-hidden">
        {/* Left Identity Panel (FlashSEO Crystal Blue Glass Card) */}
        <section
          className="md:col-span-5 p-6 md:p-8 flex flex-col justify-between"
          style={{
            background: "linear-gradient(155deg, var(--accent) 0%, var(--accent-hover) 100%)",
            color: "#ffffff"
          }}
        >
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider opacity-90">
              <Lock size={14} aria-hidden="true" />
              <span>{IS_STATIC_DEMO ? "Pratinjau Online (GitHub Pages)" : "Sistem Terintegrasi"}</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold mt-3 mb-2 text-white" style={{ color: "#ffffff" }}>
              Omon Omon POS
            </h1>
            <p className="text-sm opacity-95 m-0 leading-relaxed">
              Sekali memasukkan transaksi di kasir, dapur, atau gudang, seluruh kartu stok resep dan pembukuan berpasangan diperbarui secara serentak.
            </p>
            {IS_STATIC_DEMO && (
              <p
                className="text-xs mt-4 mb-0 p-3 rounded-lg leading-relaxed"
                style={{ backgroundColor: "rgba(255,255,255,0.16)", border: "1px solid rgba(255,255,255,0.26)" }}
              >
                Mode Demo Statis berjalan di browser Anda dengan data awal skenario Bagian 11. Anda dapat menguji pengaturan aktif/nonaktif akun karyawan, editor profil, serta tema Liquid Glass secara langsung.
              </p>
            )}
          </div>
          <div className="mt-8 pt-4 text-xs opacity-85" style={{ borderTop: "1px solid rgba(255,255,255,0.22)" }}>
            Mata uang IDR · Zona waktu Asia/Jakarta (WIB) · Mode QRIS Simulasi
          </div>
        </section>

        {/* Right Form Panel */}
        <section className="md:col-span-7 p-6 md:p-8 space-y-5">
          <div>
            <h2 className="text-xl font-bold m-0">Masuk ke Sistem</h2>
            <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
              Gunakan akun sesuai peran kerja Anda. Akun yang dinonaktifkan oleh Pemilik atau Administrator tidak dapat masuk sampai diaktifkan kembali.
            </p>
          </div>

          <ErrorBanner error={error} onDismiss={() => setError(null)} />

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="login-username" className="field-label">
                Nama Pengguna
              </label>
              <input
                id="login-username"
                type="text"
                className="field-input"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="login-password" className="field-label">
                Kata Sandi
              </label>
              <input
                id="login-password"
                type="password"
                className="field-input"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <button
              id="btn-login-submit"
              type="submit"
              className="btn btn-primary w-full"
              disabled={submitting}
            >
              <LogIn size={16} aria-hidden="true" />
              {submitting ? "Memverifikasi Sesi..." : "Masuk"}
            </button>
          </form>

          <div className="pt-4" style={{ borderTop: "1px solid var(--border-hairline)" }}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--fg-muted)" }}>
                Akun Karyawan &amp; Demo (Sandi bawaan: OmonPassword123!)
              </div>
              <span className="text-[11px]" style={{ color: "var(--fg-muted)" }}>
                {accounts.filter((a) => a.is_active).length} aktif · {accounts.filter((a) => !a.is_active).length} nonaktif
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {accounts.map((acc) => (
                <button
                  key={acc.username}
                  id={`demo-account-${acc.username}`}
                  type="button"
                  onClick={() => {
                    setUsername(acc.username);
                    setPassword("OmonPassword123!");
                    setError(null);
                  }}
                  className="text-left px-3 py-2.5 rounded-lg border text-xs transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    borderColor: acc.is_active ? "var(--border-hairline)" : "var(--danger)",
                    backgroundColor: acc.is_active ? "var(--bg-subtle)" : "var(--danger-soft)",
                    color: "var(--fg-primary)",
                    opacity: acc.is_active ? 1 : 0.78
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold mono">{acc.username}</span>
                    <StatusBadge
                      status={acc.is_active ? "ACTIVE" : "CANCELLED"}
                      customLabel={acc.is_active ? "Aktif" : "Nonaktif"}
                    />
                  </div>
                  {acc.full_name && (
                    <div className="font-semibold text-[11px] mt-1 truncate" style={{ color: "var(--fg-primary)" }}>
                      {acc.full_name}
                      {acc.job_title ? ` · ${acc.job_title}` : ""}
                    </div>
                  )}
                  <span className="block text-[11px] mt-0.5 leading-snug" style={{ color: "var(--fg-secondary)" }}>
                    {acc.roleLabel}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

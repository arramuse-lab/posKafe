import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Compass,
  Layers,
  Lock,
  LogIn,
  Moon,
  ShieldCheck,
  Square,
  Sun
} from "lucide-react";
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
  { id: "aurora-juara", label: "Aurora Juara", icon: <Compass size={13} aria-hidden="true" /> },
  { id: "liquid-glass", label: "Liquid Glass", icon: <Layers size={13} aria-hidden="true" /> },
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
        // Production disables demo-accounts endpoint; keep fallback clean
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

  const activePresetLabel = FLASH_PRESETS.find((p) => p.id === theme.preset)?.label || "Aurora Juara";

  return (
    <div className="min-h-dvh flex flex-col">
      {/* Top Aurora Header Bar (mirrors juarakelas.miralakids.com top navigation) */}
      <header className="sticky top-0 z-30 flash-header">
        <div className="max-w-5xl mx-auto px-4 md:px-6 min-h-[62px] flex flex-wrap items-center justify-between gap-3 py-2">
          <div className="flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center font-extrabold text-xs shrink-0"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-fg)",
                boxShadow: "var(--flash-btn-shadow)"
              }}
              aria-hidden="true"
            >
              OO
            </div>
            <div>
              <div className="font-bold text-base leading-tight" style={{ fontFamily: "var(--font-display)", color: "var(--fg-primary)" }}>
                Omon Omon POS
              </div>
              <div className="text-[10px] font-bold tracking-wider uppercase" style={{ color: "var(--fg-muted)" }}>
                BY ARRAMUSE · {activePresetLabel}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Pilih gaya tema">
            {PRESET_SHORT.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`flash-tab ${theme.preset === p.id ? "is-active" : ""}`}
                style={{ minHeight: "34px", padding: "0.25rem 0.72rem", fontSize: "0.76rem" }}
              >
                {p.icon} {p.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 md:px-6 py-7 md:py-10 space-y-6">
        {/* Hero Header + Scope Pills (modeled on #/akses & #/fitur) */}
        <section className="space-y-3.5">
          <div className="aurora-kicker">
            <Lock size={13} aria-hidden="true" />
            <span>{IS_STATIC_DEMO ? "AKSES DEMO INTERAKTIF · GITHUB PAGES" : "AKSES OPERASIONAL RESTORAN"}</span>
          </div>

          <h1
            className="text-3xl sm:text-4xl md:text-5xl font-bold tracking-tight m-0 leading-[1.15]"
            style={{ fontFamily: "var(--font-display)", color: "var(--fg-primary)" }}
          >
            Satu akses, semua <span className="aurora-highlight">operasional</span> terhubung.
          </h1>

          <p className="text-sm sm:text-base m-0 max-w-2xl leading-relaxed" style={{ color: "var(--fg-secondary)" }}>
            Sekali mencatat pesanan di kasir, layar dapur, gudang bahan resep, hingga pembukuan berpasangan diperbarui serentak tanpa selisih.
          </p>

          <div className="flex flex-wrap gap-2 pt-1">
            <span className="aurora-glass-pill">Kasir &amp; Meja</span>
            <span className="aurora-glass-pill">Layar Dapur KDS</span>
            <span className="aurora-glass-pill">Stok Resep Perpetual</span>
            <span className="aurora-glass-pill">QRIS &amp; Pembukuan</span>
          </div>
        </section>

        {/* 2-Column Highlight Cards (Mint-Teal + Soft Plum, mirroring #/akses highlight row) */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-label="Keunggulan sistem">
          <div className="aurora-mint-card p-5 flex items-start gap-3.5">
            <div
              className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: "#ffffff", color: "#17734b" }}
              aria-hidden="true"
            >
              <CheckCircle2 size={22} />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold m-0" style={{ color: "#1b2a4e" }}>
                Satu transaksi, semua laporan langsung cocok
              </h2>
              <p className="text-xs sm:text-sm m-0 leading-relaxed" style={{ color: "#243b55" }}>
                Omzet, HPP resep rata-rata bergerak, kartu stok, kas laci, dan neraca berpasangan tercatat otomatis dalam satu alur.
              </p>
            </div>
          </div>

          <div className="aurora-plum-card p-5 flex items-start gap-3.5">
            <div
              className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: "rgba(255, 255, 255, 0.16)", color: "#f7c76c" }}
              aria-hidden="true"
            >
              <ShieldCheck size={22} />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold m-0" style={{ color: "var(--fg-primary)" }}>
                Otorisasi peran &amp; kontrol maker-checker
              </h2>
              <p className="text-xs sm:text-sm m-0 leading-relaxed" style={{ color: "var(--fg-secondary)" }}>
                Pemilik &amp; Administrator dapat mengaktifkan/nonaktifkan akun karyawan, mengatur matriks izin, dan memantau jejak audit.
              </p>
            </div>
          </div>
        </section>

        {/* Account Selector Grid (modeled on #/akses tier selector cards) */}
        <section className="space-y-2.5" aria-label="Pilih akun karyawan demo">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold m-0" style={{ fontFamily: "var(--font-display)", color: "var(--fg-primary)" }}>
                Pilih akun cepat
              </h2>
              <div className="text-xs font-bold uppercase tracking-wider mt-0.5" style={{ color: "#ff9e8e" }}>
                SANDI BAWAAN DEMO: OmonPassword123!
              </div>
            </div>
            <span className="aurora-glass-pill text-xs">
              {accounts.filter((a) => a.is_active).length} aktif · {accounts.filter((a) => !a.is_active).length} nonaktif
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {accounts.map((acc) => {
              const selected = username.trim().toLowerCase() === acc.username.toLowerCase();
              return (
                <button
                  key={acc.username}
                  id={`demo-account-${acc.username}`}
                  type="button"
                  onClick={() => {
                    setUsername(acc.username);
                    setPassword("OmonPassword123!");
                    setError(null);
                  }}
                  className={`text-left p-3.5 transition-transform cursor-pointer ${
                    selected ? "aurora-cream-card" : ""
                  }`}
                  style={
                    selected
                      ? {
                          borderColor: "#ff806b",
                          boxShadow: "0 0 0 2px rgba(255, 128, 107, 0.35)"
                        }
                      : {
                          borderRadius: "20px",
                          border: acc.is_active
                            ? "1px solid var(--border-hairline)"
                            : "1px solid rgba(255, 128, 107, 0.55)",
                          backgroundColor: theme.preset === "aurora-juara"
                            ? "rgba(255, 255, 255, 0.09)"
                            : "var(--bg-surface)",
                          color: "var(--fg-primary)",
                          opacity: acc.is_active ? 1 : 0.72
                        }
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold mono text-sm">{acc.username}</span>
                    <StatusBadge
                      status={acc.is_active ? "ACTIVE" : "CANCELLED"}
                      customLabel={acc.is_active ? "Aktif" : "Nonaktif"}
                    />
                  </div>
                  {acc.full_name && (
                    <div
                      className="font-bold text-xs mt-1.5 truncate"
                      style={{ color: selected ? "#1b2a4e" : "var(--fg-primary)" }}
                    >
                      {acc.full_name}
                    </div>
                  )}
                  <div
                    className="text-[11px] mt-0.5 leading-snug line-clamp-2"
                    style={{ color: selected ? "#5a4c6e" : "var(--fg-muted)" }}
                  >
                    {acc.roleLabel}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Ice-Blue Paper Login Form Card (exact match to #/akses checkout card) */}
        <section className="sheet p-6 md:p-7 space-y-5">
          <div>
            <h2 className="text-xl font-bold m-0">Masuk ke Omon Omon POS</h2>
            <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
              Masukkan nama pengguna dan kata sandi sesuai peran kerja Anda. Akun yang dinonaktifkan oleh Pemilik atau Administrator akan ditolak saat login.
            </p>
          </div>

          <ErrorBanner error={error} onDismiss={() => setError(null)} />

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="login-username" className="field-label">
                  Nama Pengguna
                </label>
                <input
                  id="login-username"
                  type="text"
                  className="field-input"
                  placeholder="Contoh: pemilik, kasir1, admin"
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
                  placeholder="Masukkan kata sandi akun"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            </div>

            <button
              id="btn-login-submit"
              type="submit"
              className="btn btn-primary w-full text-base"
              style={{ minHeight: "48px" }}
              disabled={submitting}
            >
              <LogIn size={17} aria-hidden="true" />
              {submitting ? "Memverifikasi Sesi..." : "Masuk sekarang"}
            </button>
          </form>

          <div
            className="pt-3 flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{ borderTop: "1px solid var(--border-hairline)", color: "var(--fg-muted)" }}
          >
            <span>Mata uang IDR · Zona waktu Asia/Jakarta (WIB) · Mode QRIS Simulasi</span>
            <span>{IS_STATIC_DEMO ? "Mode Demo Statis (localStorage)" : "Server Node.js + MySQL 8.4"}</span>
          </div>
        </section>
      </main>
    </div>
  );
};

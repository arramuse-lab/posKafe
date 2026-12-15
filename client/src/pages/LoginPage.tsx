import React, { useState } from "react";
import { Lock, LogIn } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { IS_STATIC_DEMO } from "../lib/api";
import { ErrorBanner } from "../components/UiPrimitives";

const DEMO_ACCOUNTS = [
  { username: "pemilik", role: "Pemilik (Semua akses & laporan)" },
  { username: "kasir1", role: "Kasir (Sif, pesanan, bayar, struk)" },
  { username: "dapur1", role: "Dapur (Antrean & status masak)" },
  { username: "gudang1", role: "Gudang & Pembelian (Stok, PO, opname)" },
  { username: "manajer", role: "Manajer (Menu, resep, persetujuan)" },
  { username: "keuangan1", role: "Keuangan (Beban, utang, QRIS, jurnal)" },
  { username: "admin", role: "Administrator (Pengguna & perangkat)" }
];

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);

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

  return (
    <div className="min-h-dvh flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-12 sheet overflow-hidden">
        {/* Left Identity Panel */}
        <section
          className="md:col-span-5 p-6 md:p-8 flex flex-col justify-between"
          style={{ backgroundColor: "var(--accent)", color: "#FFFFFF" }}
        >
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider opacity-85">
              <Lock size={14} aria-hidden="true" />
              <span>{IS_STATIC_DEMO ? "Pratinjau Online (GitHub Pages)" : "Sistem Terintegrasi"}</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold mt-3 mb-2 text-white">
              Omon Omon POS
            </h1>
            <p className="text-sm opacity-90 m-0 leading-relaxed">
              Sekali memasukkan transaksi di kasir, dapur, atau gudang, seluruh kartu stok resep dan pembukuan berpasangan diperbarui secara serentak.
            </p>
            {IS_STATIC_DEMO && (
              <p
                className="text-xs mt-4 mb-0 p-3 rounded-md leading-relaxed"
                style={{ backgroundColor: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.22)" }}
              >
                Mode Demo Statis: seluruh mesin resep WAC, dapur, dan pembukuan berpasangan dijalankan di browser Anda dengan data awal skenario Bagian 11. Untuk operasional produksi, jalankan server Node.js + MySQL 8.4 dari repositori.
              </p>
            )}
          </div>
          <div className="mt-8 pt-4 text-xs opacity-80" style={{ borderTop: "1px solid rgba(255,255,255,0.2)" }}>
            Mata uang IDR · Zona waktu Asia/Jakarta (WIB) · Mode QRIS Simulasi
          </div>
        </section>

        {/* Right Form Panel */}
        <section className="md:col-span-7 p-6 md:p-8 space-y-5">
          <div>
            <h2 className="text-xl font-bold m-0">Masuk ke Sistem</h2>
            <p className="text-sm mt-1 mb-0" style={{ color: "var(--fg-secondary)" }}>
              Gunakan akun sesuai peran kerja Anda. Hak akses diperiksa di server pada setiap aksi.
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
            <div className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: "var(--fg-muted)" }}>
              Akun Contoh Fiktif (Pengembangan &amp; Demo — Sandi: OmonPassword123!)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  onClick={() => {
                    setUsername(acc.username);
                    setPassword("OmonPassword123!");
                  }}
                  className="text-left px-2.5 py-2 rounded border text-xs transition-colors"
                  style={{
                    borderColor: "var(--border-hairline)",
                    backgroundColor: "var(--bg-subtle)",
                    color: "var(--fg-primary)"
                  }}
                >
                  <span className="font-bold mono">{acc.username}</span>
                  <span className="block text-[11px]" style={{ color: "var(--fg-secondary)" }}>
                    {acc.role}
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

import React, { useEffect, useState } from "react";
import {
  BookOpen,
  ChefHat,
  ClipboardCheck,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  RotateCcw,
  Settings,
  ShoppingBag,
  UtensilsCrossed,
  Wallet,
  Wifi,
  WifiOff,
  X
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { IS_STATIC_DEMO } from "../lib/api";

export type AppRoute =
  | "dashboard"
  | "pos"
  | "tables"
  | "kitchen"
  | "inventory"
  | "finance"
  | "catalog"
  | "approvals"
  | "settings";

interface NavItem {
  id: AppRoute;
  label: string;
  icon: React.ReactNode;
  anyPerms: string[];
}

export const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Dashboard Pemilik", icon: <LayoutDashboard size={18} />, anyPerms: ["dashboard.view"] },
  { id: "pos", label: "Kasir & Pesanan", icon: <ShoppingBag size={18} />, anyPerms: ["orders.create", "payments.create"] },
  { id: "tables", label: "Meja & Tagihan", icon: <UtensilsCrossed size={18} />, anyPerms: ["orders.view"] },
  { id: "kitchen", label: "Layar Dapur", icon: <ChefHat size={18} />, anyPerms: ["kitchen.view"] },
  { id: "inventory", label: "Gudang & Stok", icon: <Package size={18} />, anyPerms: ["inventory.view"] },
  { id: "finance", label: "Keuangan & Laporan", icon: <Wallet size={18} />, anyPerms: ["journals.view", "reports.view", "purchases.view", "expenses.view"] },
  { id: "catalog", label: "Menu & Resep", icon: <BookOpen size={18} />, anyPerms: ["catalog.manage", "recipes.manage"] },
  { id: "approvals", label: "Persetujuan & Audit", icon: <ClipboardCheck size={18} />, anyPerms: ["approvals.view", "audit.view"] },
  { id: "settings", label: "Pengaturan & Pengguna", icon: <Settings size={18} />, anyPerms: ["settings.manage", "users.view"] }
];

export const AppShell: React.FC<{
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  children: React.ReactNode;
}> = ({ activeRoute, onNavigate, children }) => {
  const { user, logout, canAny } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [online, setOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : true);
  const [wibClock, setWibClock] = useState("");

  useEffect(() => {
    const updateClock = () => {
      const fmt = new Intl.DateTimeFormat("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      });
      setWibClock(`${fmt.format(new Date())} WIB`);
    };
    updateClock();
    const t = setInterval(updateClock, 30_000);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      clearInterval(t);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const visibleNav = NAV_ITEMS.filter((item) => canAny(item.anyPerms));

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside
        className="hidden lg:flex lg:flex-col lg:w-64 shrink-0"
        style={{
          backgroundColor: "var(--accent)",
          color: "var(--accent-fg)",
          borderRight: "1px solid var(--accent-hover)"
        }}
        aria-label="Navigasi utama"
      >
        <div className="px-5 py-4" style={{ borderBottom: "1px solid rgba(255,255,255,0.14)" }}>
          <div className="font-extrabold text-lg tracking-tight">Omon Omon POS</div>
          <div className="text-xs opacity-80 mt-0.5">Kasir, Resep &amp; Pembukuan</div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const active = item.id === activeRoute;
            return (
              <button
                key={item.id}
                id={`nav-${item.id}`}
                type="button"
                onClick={() => onNavigate(item.id)}
                className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-md text-sm font-semibold text-left transition-colors"
                style={{
                  minHeight: "44px",
                  backgroundColor: active ? "#FFFFFF" : "transparent",
                  color: active ? "var(--accent)" : "#F4F8F6"
                }}
              >
                <span aria-hidden="true">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 text-xs space-y-2" style={{ borderTop: "1px solid rgba(255,255,255,0.14)" }}>
          <div>
            <div className="font-bold text-sm truncate">{user?.full_name}</div>
            <div className="opacity-80">{user?.roles.join(", ")}</div>
          </div>
          <button
            id="btn-logout-desktop"
            type="button"
            onClick={logout}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-md font-semibold text-xs transition-colors"
            style={{
              minHeight: "40px",
              backgroundColor: "rgba(255,255,255,0.14)",
              color: "#FFFFFF"
            }}
          >
            <LogOut size={15} aria-hidden="true" /> Keluar
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header
          className="sticky top-0 z-30 flex items-center justify-between gap-3 px-4 py-2.5"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderBottom: "1px solid var(--border-hairline)"
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              className="btn btn-secondary btn-sm lg:hidden"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Buka menu navigasi"
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
            <span className="font-extrabold text-base lg:hidden" style={{ color: "var(--accent)" }}>
              Omon Omon POS
            </span>
            <span className="hidden lg:inline text-sm font-semibold" style={{ color: "var(--fg-secondary)" }}>
              {visibleNav.find((n) => n.id === activeRoute)?.label ?? "Omon Omon POS"}
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs shrink-0">
            <span className="hidden sm:inline mono" style={{ color: "var(--fg-secondary)" }}>
              {wibClock}
            </span>
            <span
              className={online ? "badge badge-green" : "badge badge-danger"}
              aria-live="polite"
            >
              {online ? <Wifi size={13} aria-hidden="true" /> : <WifiOff size={13} aria-hidden="true" />}
              {online ? "Terhubung" : "Terputus"}
            </span>
          </div>
        </header>

        {IS_STATIC_DEMO && (
          <div
            className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{
              backgroundColor: "var(--accent-soft)",
              borderBottom: "1px solid var(--border-hairline)",
              color: "var(--fg-primary)"
            }}
          >
            <span>
              <strong>Mode Demo Statis (GitHub Pages):</strong> data berjalan di browser Anda dengan skenario awal Bagian 11. Untuk produksi, jalankan backend Node.js + MySQL 8.4.
            </span>
            <button
              id="btn-reset-static-demo"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={async () => {
                const { resetStaticDemoState } = await import("../lib/staticDemoApi");
                resetStaticDemoState();
                window.location.reload();
              }}
            >
              <RotateCcw size={13} aria-hidden="true" /> Reset Demo Bagian 11
            </button>
          </div>
        )}

        {/* Mobile Slide Navigation */}
        {mobileOpen && (
          <nav
            className="lg:hidden p-3 space-y-1"
            style={{
              backgroundColor: "var(--accent)",
              color: "#FFFFFF",
              borderBottom: "1px solid var(--accent-hover)"
            }}
            aria-label="Navigasi seluler"
          >
            {visibleNav.map((item) => {
              const active = item.id === activeRoute;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onNavigate(item.id);
                    setMobileOpen(false);
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-md text-sm font-semibold text-left"
                  style={{
                    minHeight: "44px",
                    backgroundColor: active ? "#FFFFFF" : "transparent",
                    color: active ? "var(--accent)" : "#FFFFFF"
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={logout}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-md text-sm font-semibold text-left mt-2"
              style={{ minHeight: "44px", backgroundColor: "rgba(255,255,255,0.14)", color: "#FFFFFF" }}
            >
              <LogOut size={16} /> Keluar ({user?.username})
            </button>
          </nav>
        )}

        <main className="flex-1 p-4 md:p-6 min-w-0">{children}</main>
      </div>
    </div>
  );
};

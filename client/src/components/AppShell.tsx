import React, { useEffect, useState } from "react";
import {
  BookOpen,
  ChefHat,
  ClipboardCheck,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Palette,
  RotateCcw,
  Settings,
  ShoppingBag,
  Sparkles,
  Square,
  Sun,
  UserCog,
  UtensilsCrossed,
  Wallet,
  Wifi,
  WifiOff,
  X
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { FLASH_PRESETS, FlashPresetId, useFlashTheme } from "../context/ThemeContext";
import { IS_STATIC_DEMO } from "../lib/api";
import { MyProfileModal } from "./MyProfileModal";
import { getInitials } from "./UserProfileEditorModal";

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

const PRESET_ICON: Record<FlashPresetId, React.ReactNode> = {
  "liquid-glass": <Sparkles size={14} aria-hidden="true" />,
  "default-white": <Sun size={14} aria-hidden="true" />,
  "flat-box": <Square size={14} aria-hidden="true" />,
  "midnight-glass": <Moon size={14} aria-hidden="true" />
};

export const AppShell: React.FC<{
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  children: React.ReactNode;
}> = ({ activeRoute, onNavigate, children }) => {
  const { user, logout, canAny } = useAuth();
  const { theme, setPreset } = useFlashTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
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
  const currentPresetMeta = FLASH_PRESETS.find((p) => p.id === theme.preset) || FLASH_PRESETS[0];

  const cyclePreset = () => {
    const idx = FLASH_PRESETS.findIndex((p) => p.id === theme.preset);
    const next = FLASH_PRESETS[(idx + 1) % FLASH_PRESETS.length];
    setPreset(next.id);
  };

  const roleDisplay =
    user?.job_title ||
    (user?.role_names && user.role_names.length > 0 ? user.role_names.join(", ") : user?.roles.join(", ")) ||
    "";

  return (
    <div
      className={`min-h-dvh flex flex-col ${theme.sidebarPosition === "right" ? "lg:flex-row-reverse" : "lg:flex-row"}`}
    >
      {/* Desktop Frosted Liquid Glass Sidebar */}
      <aside
        className="hidden lg:flex lg:flex-col lg:w-64 shrink-0 flash-sidebar"
        style={{
          borderRight: theme.sidebarPosition === "left" ? "1px solid var(--border-hairline)" : undefined,
          borderLeft: theme.sidebarPosition === "right" ? "1px solid var(--border-hairline)" : undefined
        }}
        aria-label="Navigasi utama"
      >
        <div
          className="px-5 py-4 flex items-center gap-3"
          style={{ borderBottom: "1px solid var(--border-hairline)" }}
        >
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center font-extrabold text-sm shrink-0"
            style={{
              backgroundColor: "var(--accent)",
              backgroundImage: "var(--flash-btn-sheen)",
              boxShadow: "var(--flash-btn-shadow)",
              color: "#ffffff"
            }}
            aria-hidden="true"
          >
            OO
          </div>
          <div className="min-w-0">
            <div className="font-extrabold text-base tracking-tight truncate" style={{ fontFamily: "var(--font-display)", color: "var(--fg-primary)" }}>
              Omon Omon POS
            </div>
            <div className="text-[11px] truncate" style={{ color: "var(--fg-muted)" }}>
              Kasir, Resep &amp; Pembukuan
            </div>
          </div>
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
                className={`flash-nav-item ${active ? "is-active" : ""}`}
              >
                <span aria-hidden="true">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Author / Employee Profile Card (FlashSEO Sidebar Identity Style) */}
        <div className="p-3.5 space-y-2.5" style={{ borderTop: "1px solid var(--border-hairline)" }}>
          <button
            id="btn-my-profile-sidebar"
            type="button"
            onClick={() => setProfileOpen(true)}
            className="w-full p-2.5 rounded-lg text-left flex items-center gap-2.5 transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: "var(--bg-subtle)",
              border: "1px solid var(--border-hairline)"
            }}
          >
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center font-extrabold text-xs shrink-0"
              style={{ backgroundColor: "var(--accent)", color: "#ffffff" }}
              aria-hidden="true"
            >
              {getInitials(user?.full_name || user?.username || "U")}
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-bold text-sm truncate" style={{ color: "var(--fg-primary)" }}>
                {user?.full_name}
              </div>
              <div className="text-[11px] truncate" style={{ color: "var(--fg-muted)" }}>
                {roleDisplay}
              </div>
              <div className="text-[11px] font-semibold mt-0.5 inline-flex items-center gap-1" style={{ color: "var(--accent)" }}>
                <UserCog size={11} aria-hidden="true" /> Profil &amp; Tugas Saya
              </div>
            </div>
          </button>

          <button
            id="btn-logout-desktop"
            type="button"
            onClick={logout}
            className="btn btn-secondary btn-sm w-full"
          >
            <LogOut size={15} aria-hidden="true" /> Keluar
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 px-3 sm:px-4 md:px-6 min-h-[60px] flash-header">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              className="btn btn-secondary btn-sm lg:hidden"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Buka menu navigasi"
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
            <span
              className="font-extrabold text-sm sm:text-base lg:hidden whitespace-nowrap"
              style={{ fontFamily: "var(--font-display)", color: "var(--fg-primary)" }}
            >
              Omon Omon POS
            </span>
            <span
              className="hidden lg:inline text-sm font-bold truncate"
              style={{ fontFamily: "var(--font-display)", color: "var(--fg-primary)" }}
            >
              {visibleNav.find((n) => n.id === activeRoute)?.label ?? "Omon Omon POS"}
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs shrink-0">
            <span className="hidden md:inline mono" style={{ color: "var(--fg-muted)" }}>
              {wibClock}
            </span>

            <button
              id="btn-quick-theme-cycle"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={cyclePreset}
              title={`Ganti preset tampilan (Saat ini: ${currentPresetMeta.label})`}
              aria-label={`Ganti gaya tampilan. Saat ini ${currentPresetMeta.label}`}
            >
              {PRESET_ICON[theme.preset]}
              <span className="hidden sm:inline">{currentPresetMeta.label.split(" ")[0]}</span>
              <Palette size={13} className="sm:hidden" aria-hidden="true" />
            </button>

            <button
              id="btn-my-profile-header"
              type="button"
              className="btn btn-secondary btn-sm lg:hidden"
              onClick={() => setProfileOpen(true)}
              aria-label="Profil dan tugas saya"
            >
              <UserCog size={14} aria-hidden="true" />
            </button>

            <span
              className={online ? "badge badge-green" : "badge badge-danger"}
              aria-live="polite"
            >
              {online ? <Wifi size={13} aria-hidden="true" /> : <WifiOff size={13} aria-hidden="true" />}
              <span className="hidden sm:inline">{online ? "Terhubung" : "Terputus"}</span>
            </span>
          </div>
        </header>

        {IS_STATIC_DEMO && (
          <div
            className="px-4 md:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{
              backgroundColor: "var(--accent-soft)",
              borderBottom: "1px solid var(--border-hairline)",
              color: "var(--fg-primary)"
            }}
          >
            <span>
              <strong>Mode Demo Statis (GitHub Pages):</strong> data operasional, status aktif pengguna, dan pembukuan berjalan langsung di browser Anda.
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
            className="lg:hidden p-3 space-y-1 flash-sidebar"
            style={{ borderBottom: "1px solid var(--border-hairline)" }}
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
                  className={`flash-nav-item ${active ? "is-active" : ""}`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
            <div className="pt-2 mt-2 flex gap-2" style={{ borderTop: "1px solid var(--border-hairline)" }}>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setProfileOpen(true);
                }}
                className="btn btn-secondary btn-sm flex-1"
              >
                <UserCog size={15} aria-hidden="true" /> Profil Saya
              </button>
              <button
                type="button"
                onClick={logout}
                className="btn btn-secondary btn-sm flex-1"
              >
                <LogOut size={15} aria-hidden="true" /> Keluar ({user?.username})
              </button>
            </div>
          </nav>
        )}

        <main className="flex-1 p-4 md:p-6 min-w-0">{children}</main>
      </div>

      <MyProfileModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        onOpenUserAdmin={() => onNavigate("settings")}
      />
    </div>
  );
};

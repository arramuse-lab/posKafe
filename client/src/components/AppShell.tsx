import React, { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  ChefHat,
  ChevronDown,
  ClipboardCheck,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Palette,
  Receipt,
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
  | "transactions"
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
  { id: "transactions", label: "Daftar Transaksi", icon: <Receipt size={18} />, anyPerms: ["orders.view", "payments.view"] },
  { id: "kitchen", label: "Layar Dapur", icon: <ChefHat size={18} />, anyPerms: ["kitchen.view"] },
  { id: "inventory", label: "Gudang & Stok", icon: <Package size={18} />, anyPerms: ["inventory.view"] },
  { id: "finance", label: "Keuangan & Laporan", icon: <Wallet size={18} />, anyPerms: ["journals.view", "reports.view", "purchases.view", "expenses.view"] },
  { id: "catalog", label: "Menu & Resep", icon: <BookOpen size={18} />, anyPerms: ["catalog.manage", "recipes.manage"] },
  { id: "approvals", label: "Otorisasi & Audit", icon: <ClipboardCheck size={18} />, anyPerms: ["approvals.view", "audit.view", "users.manage"] },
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
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const [online, setOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : true);
  const [wibClock, setWibClock] = useState("");

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAccountMenuOpen(false);
        accountTriggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [accountMenuOpen]);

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

            <span
              className={online ? "badge badge-green" : "badge badge-danger"}
              aria-live="polite"
            >
              {online ? <Wifi size={13} aria-hidden="true" /> : <WifiOff size={13} aria-hidden="true" />}
              <span className="hidden sm:inline">{online ? "Terhubung" : "Terputus"}</span>
            </span>

            {user && (
              <div ref={accountMenuRef} className="relative">
                <button
                  ref={accountTriggerRef}
                  id="btn-account-menu"
                  type="button"
                  onClick={() => setAccountMenuOpen((v) => !v)}
                  className="flex items-center gap-2 rounded-full pl-1 pr-2.5 py-1 transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    minHeight: "40px",
                    backgroundColor: accountMenuOpen ? "var(--bg-subtle)" : "var(--bg-surface)",
                    border: "1px solid var(--border-hairline)",
                    color: "var(--fg-primary)"
                  }}
                  aria-haspopup="menu"
                  aria-expanded={accountMenuOpen}
                  aria-controls="account-menu-panel"
                  aria-label={`Menu akun ${user.full_name}`}
                >
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center font-extrabold text-xs shrink-0"
                    style={{ backgroundColor: "var(--accent)", color: "#ffffff" }}
                    aria-hidden="true"
                  >
                    {getInitials(user.full_name || user.username || "U")}
                  </div>
                  <span className="hidden md:flex flex-col items-start leading-tight text-left max-w-[150px]">
                    <span className="text-xs font-bold truncate max-w-full">{user.full_name}</span>
                    <span className="text-[11px] truncate max-w-full" style={{ color: "var(--fg-muted)" }}>
                      {roleDisplay}
                    </span>
                  </span>
                  <ChevronDown size={14} aria-hidden="true" style={{ color: "var(--fg-muted)" }} />
                </button>

                {accountMenuOpen && (
                  <div
                    id="account-menu-panel"
                    role="menu"
                    aria-label="Menu akun pengguna"
                    className="absolute right-0 mt-2 z-50 w-[min(19rem,calc(100vw-1.5rem))] p-3 space-y-2.5 rounded-xl"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      border: "1px solid var(--border-hairline)",
                      boxShadow: "0 18px 40px -12px rgba(15, 23, 42, 0.25), 0 4px 12px -4px rgba(15, 23, 42, 0.1)"
                    }}
                  >
                    <div
                      className="p-2.5 rounded-lg flex items-center gap-2.5"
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
                        {getInitials(user.full_name || user.username || "U")}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-sm truncate" style={{ color: "var(--fg-primary)" }}>
                          {user.full_name}
                        </div>
                        <div className="text-[11px] truncate" style={{ color: "var(--fg-muted)" }}>
                          {roleDisplay}
                        </div>
                        <button
                          id="btn-my-profile-floating"
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            setProfileOpen(true);
                          }}
                          className="text-[11px] font-semibold mt-0.5 inline-flex items-center gap-1 hover:underline"
                          style={{ color: "var(--accent)" }}
                        >
                          <UserCog size={11} aria-hidden="true" /> Profil &amp; Tugas Saya
                        </button>
                      </div>
                    </div>

                    <button
                      id="btn-logout"
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        logout();
                      }}
                      className="btn btn-secondary btn-sm w-full"
                    >
                      <LogOut size={15} aria-hidden="true" /> Keluar
                    </button>
                  </div>
                )}
              </div>
            )}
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

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export type FlashPresetId =
  | "aurora-juara"
  | "liquid-glass"
  | "default-white"
  | "flat-box"
  | "midnight-glass";
export type SidebarPosition = "left" | "right";

export interface FlashThemeConfig {
  preset: FlashPresetId;
  sidebarPosition: SidebarPosition;
  borderless: boolean;
  ambientGlow: boolean;
  boxRadius: number;
  glassOpacity: number;
  glassBlur: number;
  colorCanvas: string;
  colorSurface: string;
  colorAccent: string;
  colorAccentHover: string;
  colorHeading: string;
  colorBody: string;
  colorMuted: string;
}

export interface FlashPresetMeta {
  id: FlashPresetId;
  label: string;
  desc: string;
  defaults: Omit<FlashThemeConfig, "preset" | "sidebarPosition">;
}

export const FLASH_PRESETS: FlashPresetMeta[] = [
  {
    id: "aurora-juara",
    label: "Aurora Juara",
    desc: "Langit senja indigo-plum berbinar, kartu kertas biru es & krem hangat, tipografi Fredoka + Nunito, dan tombol koral 3D.",
    defaults: {
      borderless: false,
      ambientGlow: true,
      boxRadius: 20,
      glassOpacity: 14,
      glassBlur: 18,
      colorCanvas: "#1f2252",
      colorSurface: "#e9f2fc",
      colorAccent: "#ff806b",
      colorAccentHover: "#ff6b52",
      colorHeading: "#ffffff",
      colorBody: "#dbe5f4",
      colorMuted: "#c6c4e6"
    }
  },
  {
    id: "liquid-glass",
    label: "Liquid Glass (iOS Clear)",
    desc: "Lensa kaca bening bergaya iOS, sudut 5px tanpa garis tepi, dan cahaya ambien lembut.",
    defaults: {
      borderless: true,
      ambientGlow: true,
      boxRadius: 5,
      glassOpacity: 18,
      glassBlur: 18,
      colorCanvas: "#edf0f5",
      colorSurface: "#ffffff",
      colorAccent: "#007aff",
      colorAccentHover: "#0056cc",
      colorHeading: "#0f172a",
      colorBody: "#334155",
      colorMuted: "#475569"
    }
  },
  {
    id: "default-white",
    label: "Default (White)",
    desc: "Kanvas putih bersih editorial dengan kartu tegas dan sudut membulat lembut.",
    defaults: {
      borderless: false,
      ambientGlow: false,
      boxRadius: 12,
      glassOpacity: 100,
      glassBlur: 0,
      colorCanvas: "#ffffff",
      colorSurface: "#ffffff",
      colorAccent: "#0f62fe",
      colorAccentHover: "#0043ce",
      colorHeading: "#0e1117",
      colorBody: "#3b4454",
      colorMuted: "#475569"
    }
  },
  {
    id: "flat-box",
    label: "Flat Box",
    desc: "Geometri kotak tajam 0px, permukaan padat datar, garis tepi tipis, dan tanpa blur.",
    defaults: {
      borderless: false,
      ambientGlow: false,
      boxRadius: 0,
      glassOpacity: 100,
      glassBlur: 0,
      colorCanvas: "#f3f5f8",
      colorSurface: "#ffffff",
      colorAccent: "#0f62fe",
      colorAccentHover: "#0043ce",
      colorHeading: "#0b1220",
      colorBody: "#333d4d",
      colorMuted: "#475569"
    }
  },
  {
    id: "midnight-glass",
    label: "Midnight Glass",
    desc: "Kaca gelap obsidian tembus cahaya dengan kilau tepi halus dan pencahayaan malam.",
    defaults: {
      borderless: false,
      ambientGlow: true,
      boxRadius: 14,
      glassOpacity: 14,
      glassBlur: 20,
      colorCanvas: "#0c111d",
      colorSurface: "#ffffff",
      colorAccent: "#3b82f6",
      colorAccentHover: "#60a5fa",
      colorHeading: "#f8fafc",
      colorBody: "#cbd5e1",
      colorMuted: "#94a3b8"
    }
  }
];

const THEME_STORAGE_KEY = "omon_pos_flash_theme_v2";

export const DEFAULT_FLASH_THEME: FlashThemeConfig = {
  preset: "aurora-juara",
  sidebarPosition: "left",
  ...FLASH_PRESETS[0].defaults
};

function hexToRgb(hex: string): string {
  let clean = String(hex || "").trim().replace(/^#/, "");
  if (clean.length === 3) {
    clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "255, 255, 255";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

function loadSavedTheme(): FlashThemeConfig {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FlashThemeConfig>;
      const validPreset = FLASH_PRESETS.find((p) => p.id === parsed.preset) ? parsed.preset! : "aurora-juara";
      return {
        ...DEFAULT_FLASH_THEME,
        ...parsed,
        preset: validPreset,
        sidebarPosition: parsed.sidebarPosition === "right" ? "right" : "left"
      };
    }
  } catch {
    // fallback to default
  }
  return DEFAULT_FLASH_THEME;
}

function applyThemeToDocument(cfg: FlashThemeConfig) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const body = document.body;

  const isAurora = cfg.preset === "aurora-juara";
  const isDark = cfg.preset === "midnight-glass";
  const isGlass = cfg.preset === "liquid-glass" || cfg.preset === "midnight-glass";
  const isFlat = cfg.preset === "flat-box";
  const borderless = cfg.borderless;

  const radius = Math.max(0, Math.min(24, Math.round(cfg.boxRadius)));
  const ctrlRadius = isFlat ? 0 : isAurora ? 12 : Math.min(12, Math.max(0, Math.round(radius * 0.85)));
  const smRadius = isFlat ? 0 : isAurora ? 12 : Math.max(4, Math.min(10, Math.round(radius * 0.75)));
  const lgRadius = isFlat ? 0 : Math.min(24, radius + 4);

  const blur = isGlass || isAurora ? Math.max(0, Math.min(32, Math.round(cfg.glassBlur))) : 0;
  const opacityPct = Math.max(5, Math.min(100, Math.round(cfg.glassOpacity)));
  const alpha = isGlass ? Number((opacityPct / 100).toFixed(3)) : 1;
  const alphaLow = isGlass ? Math.max(0.04, Number((alpha * 0.48).toFixed(3))) : 1;
  const alphaStrong = isGlass ? Math.min(0.92, Number((alpha + (isDark ? 0.16 : 0.24)).toFixed(3))) : 1;
  const alphaHeader = isGlass ? Math.min(0.84, Number((alpha + 0.16).toFixed(3))) : 1;

  const surfaceRgb = hexToRgb(cfg.colorSurface);
  const accentRgb = hexToRgb(cfg.colorAccent);

  let glassBg: string;
  let glassBgStrong: string;
  let glassBgHeader: string;
  let glassBgModal: string;
  let bgSubtle: string;
  let bgHover: string;
  let inputBg: string;
  let borderColor: string;
  let borderSubtle: string;
  let borderStrong: string;
  let highlight: string;
  let shadow: string;
  let shadowHover: string;
  let backdrop: string;
  let backdropHeader: string;
  let btnSheen: string;
  let btnShadow: string;

  if (isAurora) {
    // Juara Kelas Aurora system: dusk indigo glass shell + crisp ice-blue paper cards
    glassBg = cfg.colorSurface || "#e9f2fc";
    glassBgStrong = "rgba(28, 28, 72, 0.90)";
    glassBgHeader = "rgba(31, 34, 82, 0.92)";
    glassBgModal = "#e9f2fc";
    bgSubtle = "rgba(255, 255, 255, 0.09)";
    bgHover = "rgba(255, 255, 255, 0.14)";
    inputBg = "#ffffff";
    borderColor = borderless ? "transparent" : "#c8d9ec";
    borderSubtle = "rgba(255, 255, 255, 0.20)";
    borderStrong = "rgba(255, 255, 255, 0.30)";
    highlight = "inset 0 1px 0 rgba(255, 255, 255, 0.72)";
    shadow = "0 18px 40px -18px rgba(4, 12, 30, 0.72)";
    shadowHover = "0 22px 46px -16px rgba(4, 12, 30, 0.80)";
    backdrop = "none";
    backdropHeader = `blur(${Math.max(12, blur)}px) saturate(160%)`;
    btnSheen = "none";
    btnShadow = "0 4px 0 #c95a4a";
  } else if (isGlass) {
    if (isDark) {
      glassBg = `linear-gradient(145deg, rgba(${surfaceRgb}, ${alpha}) 0%, rgba(${surfaceRgb}, ${alphaLow}) 62%, rgba(148, 197, 255, ${alphaLow}) 100%)`;
      glassBgStrong = `linear-gradient(148deg, rgba(18, 28, 48, ${Math.min(0.92, alphaStrong + 0.42)}) 0%, rgba(12, 19, 34, ${Math.min(0.88, alphaStrong + 0.34)}) 100%)`;
      glassBgHeader = `rgba(12, 17, 29, ${Math.min(0.86, alphaHeader + 0.35)})`;
      glassBgModal = `linear-gradient(148deg, rgba(16, 24, 42, 0.94) 0%, rgba(12, 17, 29, 0.96) 100%)`;
      bgSubtle = `rgba(255, 255, 255, 0.06)`;
      bgHover = `rgba(255, 255, 255, 0.10)`;
      inputBg = `rgba(255, 255, 255, 0.08)`;
      borderColor = borderless ? "transparent" : "rgba(255, 255, 255, 0.20)";
      borderSubtle = "rgba(255, 255, 255, 0.11)";
      borderStrong = "rgba(255, 255, 255, 0.24)";
      highlight = borderless
        ? "inset 0 0 0 0 transparent"
        : "inset 0 1px 1px rgba(255, 255, 255, 0.24), inset 1px 0 1px rgba(255, 255, 255, 0.12), inset 0 -1px 1px rgba(0, 0, 0, 0.32)";
      shadow = "0 12px 32px rgba(0, 0, 0, 0.36), 0 2px 6px rgba(0, 0, 0, 0.22)";
      shadowHover = `0 18px 42px rgba(0, 0, 0, 0.48), 0 4px 12px rgba(${accentRgb}, 0.22)`;
    } else {
      const sheetStart = Math.min(0.94, Number((alpha + 0.44).toFixed(3)));
      const sheetMid = Math.min(0.86, Number((alpha + 0.24).toFixed(3)));
      const sheetEnd = Math.min(0.90, Number((alpha + 0.32).toFixed(3)));
      glassBg = `linear-gradient(145deg, rgba(${surfaceRgb}, ${sheetStart}) 0%, rgba(${surfaceRgb}, ${sheetMid}) 58%, rgba(${surfaceRgb}, ${sheetEnd}) 100%)`;
      glassBgStrong = `linear-gradient(148deg, rgba(${surfaceRgb}, ${Math.min(0.96, alphaStrong + 0.42)}) 0%, rgba(${surfaceRgb}, ${Math.min(0.90, alphaStrong + 0.30)}) 100%)`;
      glassBgHeader = `rgba(${surfaceRgb}, ${Math.min(0.86, alphaHeader + 0.28)})`;
      glassBgModal = `linear-gradient(150deg, rgba(${surfaceRgb}, 0.96) 0%, rgba(244, 247, 252, 0.94) 100%)`;
      bgSubtle = `rgba(${surfaceRgb}, 0.46)`;
      bgHover = `rgba(${accentRgb}, 0.08)`;
      inputBg = borderless ? "rgba(15, 23, 42, 0.048)" : `rgba(${surfaceRgb}, 0.80)`;
      borderColor = borderless ? "transparent" : "rgba(255, 255, 255, 0.84)";
      borderSubtle = "rgba(15, 23, 42, 0.085)";
      borderStrong = "rgba(15, 23, 42, 0.18)";
      highlight = borderless
        ? "inset 0 1px 0 rgba(255, 255, 255, 0.72)"
        : "inset 0 1px 1px rgba(255, 255, 255, 0.96), inset 1px 0 1px rgba(255, 255, 255, 0.68), inset 0 -1px 1.5px rgba(15, 23, 42, 0.07), inset -1px 0 1px rgba(15, 23, 42, 0.04)";
      shadow = "0 10px 30px rgba(15, 23, 42, 0.06), 0 2px 6px rgba(15, 23, 42, 0.03)";
      shadowHover = `0 16px 38px rgba(15, 23, 42, 0.10), 0 3px 10px rgba(${accentRgb}, 0.12)`;
    }
    backdrop = `blur(${blur}px) saturate(185%) brightness(${isDark ? "1.02" : "1.03"})`;
    backdropHeader = `blur(${Math.min(34, blur + 4)}px) saturate(195%) brightness(${isDark ? "1.02" : "1.04"})`;
    btnSheen = "linear-gradient(180deg, rgba(255, 255, 255, 0.28) 0%, rgba(255, 255, 255, 0) 60%)";
    btnShadow = `inset 0 1px 0 rgba(255, 255, 255, 0.45), 0 6px 18px rgba(${accentRgb}, 0.25)`;
  } else if (isFlat) {
    glassBg = `rgb(${surfaceRgb})`;
    glassBgStrong = glassBg;
    glassBgHeader = glassBg;
    glassBgModal = glassBg;
    bgSubtle = "#eef2f6";
    bgHover = "#e5ebf2";
    inputBg = "#ffffff";
    borderColor = borderless ? "transparent" : "#cdd5e0";
    borderSubtle = "#dde3ec";
    borderStrong = "#94a3b8";
    highlight = "inset 0 0 0 0 transparent";
    shadow = "0 0 0 0 transparent";
    shadowHover = "0 0 0 0 transparent";
    backdrop = "none";
    backdropHeader = "none";
    btnSheen = "none";
    btnShadow = "0 0 0 0 transparent";
  } else {
    glassBg = `rgb(${surfaceRgb})`;
    glassBgStrong = glassBg;
    glassBgHeader = glassBg;
    glassBgModal = glassBg;
    bgSubtle = "#f6f8fb";
    bgHover = "#edf2f7";
    inputBg = "#ffffff";
    borderColor = borderless ? "transparent" : "#e4e8ef";
    borderSubtle = "#e8edf3";
    borderStrong = "#cbd5e1";
    highlight = "inset 0 0 0 0 transparent";
    shadow = borderless ? "0 8px 24px rgba(15, 23, 42, 0.05)" : "0 4px 16px rgba(15, 23, 42, 0.04)";
    shadowHover = "0 10px 26px rgba(15, 23, 42, 0.08)";
    backdrop = "none";
    backdropHeader = "none";
    btnSheen = "none";
    btnShadow = "0 0 0 0 transparent";
  }

  const vars: Record<string, string> = {
    "--bg-canvas": cfg.colorCanvas,
    "--bg-surface": isAurora ? "#e9f2fc" : isDark ? "#111a2e" : cfg.colorSurface,
    "--bg-subtle": bgSubtle,
    "--bg-hover": bgHover,
    "--input-bg": inputBg,
    "--fg-primary": cfg.colorHeading,
    "--fg-secondary": cfg.colorBody,
    "--fg-muted": cfg.colorMuted,
    "--accent": cfg.colorAccent,
    "--accent-hover": cfg.colorAccentHover,
    "--accent-rgb": accentRgb,
    "--accent-soft": isAurora
      ? "rgba(255, 128, 107, 0.18)"
      : isDark
        ? `rgba(${accentRgb}, 0.20)`
        : `rgba(${accentRgb}, 0.11)`,
    "--accent-fg": isAurora ? "#1b2a4e" : "#ffffff",
    "--warm": isAurora ? "#f7c76c" : isDark ? "#fb923c" : "#c2410c",
    "--warm-hover": isAurora ? "#f2b84b" : isDark ? "#f97316" : "#9a3412",
    "--warm-soft": isAurora
      ? "rgba(247, 199, 108, 0.22)"
      : isDark
        ? "rgba(251, 146, 60, 0.18)"
        : "rgba(234, 88, 12, 0.11)",
    "--warm-fg": isAurora ? "#1b2a4e" : "#ffffff",
    "--danger": isAurora ? "#ff9b95" : isDark ? "#f87171" : "#dc2626",
    "--danger-soft": isAurora
      ? "rgba(168, 50, 43, 0.28)"
      : isDark
        ? "rgba(248, 113, 113, 0.18)"
        : "rgba(220, 38, 38, 0.10)",
    "--success": isAurora ? "#1b2a4e" : isDark ? "#4ade80" : "#15803d",
    "--success-soft": isAurora
      ? "#a9dccb"
      : isDark
        ? "rgba(74, 222, 128, 0.16)"
        : "rgba(22, 163, 74, 0.12)",
    "--border-hairline": borderSubtle,
    "--border-strong": borderStrong,
    "--radius-sm": `${smRadius}px`,
    "--radius-md": `${radius}px`,
    "--radius-lg": `${lgRadius}px`,
    "--radius-control": `${ctrlRadius}px`,
    "--flash-bg": glassBg,
    "--flash-bg-strong": glassBgStrong,
    "--flash-bg-header": glassBgHeader,
    "--flash-bg-modal": glassBgModal,
    "--flash-border": borderColor,
    "--flash-highlight": highlight,
    "--flash-shadow": shadow,
    "--flash-shadow-hover": shadowHover,
    "--flash-backdrop": backdrop,
    "--flash-backdrop-header": backdropHeader,
    "--flash-btn-sheen": btnSheen,
    "--flash-btn-shadow": btnShadow
  };

  for (const [k, v] of Object.entries(vars)) {
    root.style.setProperty(k, v);
  }
  root.style.colorScheme = isDark ? "dark" : "light";

  body.classList.remove(
    "flash-preset-aurora-juara",
    "flash-preset-liquid-glass",
    "flash-preset-default-white",
    "flash-preset-flat-box",
    "flash-preset-midnight-glass",
    "flash-borderless",
    "flash-ambient-glow",
    "flash-dark"
  );
  body.classList.add("flash-body", `flash-preset-${cfg.preset}`);
  if (cfg.borderless) body.classList.add("flash-borderless");
  if (cfg.ambientGlow && (isGlass || isAurora)) body.classList.add("flash-ambient-glow");
  if (isDark) body.classList.add("flash-dark");
}

interface ThemeContextValue {
  theme: FlashThemeConfig;
  setPreset: (preset: FlashPresetId) => void;
  updateTheme: (patch: Partial<FlashThemeConfig>) => void;
  resetTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<FlashThemeConfig>(() => loadSavedTheme());

  useEffect(() => {
    applyThemeToDocument(theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(theme));
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const setPreset = useCallback((presetId: FlashPresetId) => {
    const found = FLASH_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setTheme((prev) => ({
      ...prev,
      preset: found.id,
      ...found.defaults
    }));
  }, []);

  const updateTheme = useCallback((patch: Partial<FlashThemeConfig>) => {
    setTheme((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetTheme = useCallback(() => {
    setTheme(DEFAULT_FLASH_THEME);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setPreset, updateTheme, resetTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useFlashTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useFlashTheme harus digunakan di dalam ThemeProvider");
  return ctx;
}

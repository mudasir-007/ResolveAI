import { create } from "zustand";

export type ThemePreference = "light" | "dark" | "system";
export type UiDensity = "comfortable" | "compact";

export interface LiveNotification {
  id: string;
  title: string;
  description: string;
  caseId?: string;
  tone: "info" | "warning" | "danger" | "success";
  timestamp: number;
  read: boolean;
}

const THEME_STORAGE_KEY = "resolveai.theme";
const DENSITY_STORAGE_KEY = "resolveai.density";

export function resolveTheme(pref: ThemePreference): "light" | "dark" {
  if (pref === "light" || pref === "dark") return pref;
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
}

export function applyThemeToDom(pref: ThemePreference): "light" | "dark" {
  const resolved = resolveTheme(pref);
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.classList.toggle("dark", resolved === "dark");
    root.setAttribute("data-theme", resolved);
    root.style.colorScheme = resolved;
  }
  return resolved;
}

function readInitialTheme(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") return stored;
  } catch {
    // ignore
  }
  return "system";
}

function readInitialDensity(): UiDensity {
  try {
    const stored = window.localStorage.getItem(DENSITY_STORAGE_KEY);
    if (stored === "compact" || stored === "comfortable") return stored;
  } catch {
    // ignore
  }
  return "comfortable";
}

interface UiState {
  theme: ThemePreference;
  resolvedTheme: "light" | "dark";
  density: UiDensity;
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  commandPaletteOpen: boolean;
  notifications: LiveNotification[];
  setTheme: (theme: ThemePreference) => void;
  setDensity: (density: UiDensity) => void;
  toggleSidebar: () => void;
  setMobileNavOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  pushNotification: (n: Omit<LiveNotification, "id" | "timestamp" | "read">) => void;
  markAllNotificationsRead: () => void;
  clearNotifications: () => void;
}

const initialTheme = readInitialTheme();

export const useUiStore = create<UiState>((set) => ({
  theme: initialTheme,
  resolvedTheme: resolveTheme(initialTheme),
  density: readInitialDensity(),
  sidebarCollapsed: false,
  mobileNavOpen: false,
  commandPaletteOpen: false,
  notifications: [],
  setTheme: (theme) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
    const resolvedTheme = applyThemeToDom(theme);
    set({ theme, resolvedTheme });
  },
  setDensity: (density) => {
    try {
      window.localStorage.setItem(DENSITY_STORAGE_KEY, density);
    } catch {
      // ignore
    }
    set({ density });
  },
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  pushNotification: (n) =>
    set((s) => {
      const entry: LiveNotification = {
        ...n,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        read: false,
      };
      return { notifications: [entry, ...s.notifications].slice(0, 25) };
    }),
  markAllNotificationsRead: () =>
    set((s) => ({
      notifications: s.notifications.map((n) => ({ ...n, read: true })),
    })),
  clearNotifications: () => set({ notifications: [] }),
}));

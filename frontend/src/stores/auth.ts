import { create } from "zustand";
import type { AuthUser } from "@/types/api";

const TOKEN_STORAGE_KEY = "resolveai.token";
const USER_STORAGE_KEY = "resolveai.user";

function readSessionToken(): string | null {
  try {
    return window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function readSessionUser(): AuthUser | null {
  try {
    const raw = window.sessionStorage.getItem(USER_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  setToken: (token: string) => void;
  setUser: (user: AuthUser) => void;
  setSession: (token: string, user: AuthUser) => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  token: readSessionToken(),
  user: readSessionUser(),
  setToken: (token) => {
    try {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } catch {
      // sessionStorage unavailable (e.g. strict privacy mode); keep in memory
    }
    set({ token });
  },
  setUser: (user) => {
    try {
      window.sessionStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    } catch {
      // ignore storage errors
    }
    set({ user });
  },
  setSession: (token, user) => {
    try {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
      window.sessionStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    } catch {
      // ignore storage errors
    }
    set({ token, user });
  },
  clearSession: () => {
    try {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      window.sessionStorage.removeItem(USER_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    set({ token: null, user: null });
  },
}));

export function getAccessToken(): string | null {
  return useAuthStore.getState().token;
}

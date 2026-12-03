import { create } from "zustand";
import {
  ApiClientError,
  type AuthUser,
  type UserRole,
  fetchMeRequest,
  loginRequest,
} from "../api/client";

const TOKEN_STORAGE_KEY = "intentos_token";
const USER_STORAGE_KEY = "intentos_user";

export const DEMO_ACCOUNTS: Record<
  UserRole,
  { email: string; password: string; label: string }
> = {
  viewer: {
    email: "viewer@webintentos.dev",
    password: "demo123",
    label: "Viewer (Alex Rivera)",
  },
  analyst: {
    email: "analyst@webintentos.dev",
    password: "demo123",
    label: "Analyst (Maya Chen)",
  },
  admin: {
    email: "admin@webintentos.dev",
    password: "demo123",
    label: "Admin (Jordan Patel)",
  },
};

function loadStoredToken(): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function loadStoredUser(): AuthUser | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

function saveSession(token: string, user: AuthUser): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
  localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
}

function clearSession(): void {
  if (typeof localStorage === "undefined") return;
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(USER_STORAGE_KEY);
}

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  isHydrating: boolean;
  isLoading: boolean;
  error: string | null;
  login: (email: string, password: string) => Promise<boolean>;
  switchDemoUser: (role: UserRole) => Promise<boolean>;
  hydrate: () => Promise<void>;
  logout: () => void;
  clearError: () => void;
  hasPermission: (permission: string) => boolean;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  token: loadStoredToken(),
  user: loadStoredUser(),
  isHydrating: Boolean(loadStoredToken()),
  isLoading: false,
  error: null,

  login: async (email: string, password: string) => {
    set({ isLoading: true, error: null });
    try {
      const result = await loginRequest(email, password);
      saveSession(result.access_token, result.user);
      set({
        token: result.access_token,
        user: result.user,
        isLoading: false,
        error: null,
      });
      return true;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unable to sign in.";
      set({ isLoading: false, error: message });
      return false;
    }
  },

  switchDemoUser: async (role: UserRole) => {
    const account = DEMO_ACCOUNTS[role];
    return get().login(account.email, account.password);
  },

  hydrate: async () => {
    const token = get().token;
    if (!token) {
      set({ isHydrating: false });
      return;
    }

    set({ isHydrating: true });
    try {
      const user = await fetchMeRequest(token);
      saveSession(token, user);
      set({ user, isHydrating: false, error: null });
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearSession();
        set({ token: null, user: null, isHydrating: false });
        return;
      }
      set({ isHydrating: false });
    }
  },

  logout: () => {
    clearSession();
    set({ token: null, user: null, error: null });
  },

  clearError: () => set({ error: null }),

  hasPermission: (permission: string) => {
    const permissions = get().user?.permissions ?? [];
    return permissions.includes(permission);
  },
}));

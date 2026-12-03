import { create } from "zustand";

interface AppState {
  initialized: boolean;
}

export const useAppStore = create<AppState>(() => ({
  initialized: true,
}));

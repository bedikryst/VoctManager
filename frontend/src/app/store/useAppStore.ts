/**
 * @file useAppStore.ts
 * @description Global panel-shell UI state managed by Zustand: sidebar
 * expansion.
 * @module store/useAppStore
 */

import { create } from "zustand";

export interface AppState {
  isSidebarExpanded: boolean;
  setSidebarExpanded: (expanded: boolean) => void;
}

export const useAppStore = create<AppState>((set) => ({
  isSidebarExpanded: false,
  setSidebarExpanded: (expanded: boolean) =>
    set({ isSidebarExpanded: expanded }),
}));

"use client";

import { useSyncExternalStore } from "react";

let open = false;
const listeners = new Set<() => void>();

export function setShortcutsOpen(next: boolean) {
  if (open === next) return;
  open = next;
  listeners.forEach((l) => l());
}

export const openShortcuts = () => setShortcutsOpen(true);

export const shortcutsOpen = () => open;

export function useShortcutsOpen() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => open,
    () => false,
  );
}

"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { ShortcutCan } from "@/client/shortcuts";

const NOTHING_SAID: Partial<ShortcutCan> = {};

let open = false;
let from: HTMLElement | null = null;
let said = NOTHING_SAID;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
const listen = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function setShortcutsOpen(next: boolean) {
  if (open === next) return;
  open = next;
  tell();
}

export function openShortcuts(returnTo?: HTMLElement | null) {
  from = returnTo ?? null;
  setShortcutsOpen(true);
}

// The element that had focus before the list opened, given out once.
export function takeReturnFocus(): HTMLElement | null {
  const el = from;
  from = null;
  return el;
}

export const shortcutsOpen = () => open;

export function useShortcutsOpen() {
  return useSyncExternalStore(
    listen,
    () => open,
    () => false,
  );
}

export function useShortcutAbilities({ change, arrange }: Partial<ShortcutCan>) {
  useEffect(() => {
    said = { change, arrange };
    tell();
    return () => {
      said = NOTHING_SAID;
      tell();
    };
  }, [change, arrange]);
}

export function useSaidAbilities() {
  return useSyncExternalStore(
    listen,
    () => said,
    () => NOTHING_SAID,
  );
}

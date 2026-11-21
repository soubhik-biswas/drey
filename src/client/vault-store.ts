"use client";

import { useSyncExternalStore } from "react";

export const IDLE_MS = 5 * 60_000;
export const KEEP_OPEN_MS = 15 * 60_000;

type Open = { key: CryptoKey; keepOpen: boolean; last: number };

const open = new Map<number, Open>();
const listeners = new Set<() => void>();
let version = 0;
let watching = false;

function emit() {
  version++;
  for (const l of listeners) l();
}

function touch() {
  const at = Date.now();
  for (const o of open.values()) o.last = at;
}

function sweep() {
  const at = Date.now();
  let changed = false;
  for (const [id, o] of open) {
    if (at - o.last > (o.keepOpen ? KEEP_OPEN_MS : IDLE_MS)) {
      open.delete(id);
      changed = true;
    }
  }
  if (changed) emit();
}

function watch() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) window.addEventListener(ev, touch, { passive: true, capture: true });
  document.addEventListener("visibilitychange", sweep);
  window.addEventListener("pagehide", lockAll);
  window.setInterval(sweep, 10_000);
}

export function unlockVault(id: number, key: CryptoKey, keepOpen: boolean) {
  watch();
  open.set(id, { key, keepOpen, last: Date.now() });
  emit();
}

export function vaultKey(id: number): CryptoKey | null {
  sweep();
  const o = open.get(id);
  if (!o) return null;
  o.last = Date.now();
  return o.key;
}

export function isKeptOpen(id: number): boolean {
  return !!open.get(id)?.keepOpen;
}

export function lockVault(id: number) {
  if (open.delete(id)) emit();
}

export function lockAll() {
  if (!open.size) return;
  open.clear();
  emit();
}

export function lockMinutes(id: number): number {
  return (isKeptOpen(id) ? KEEP_OPEN_MS : IDLE_MS) / 60_000;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useVaultKey(id: number): CryptoKey | null {
  useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
  return open.get(id)?.key ?? null;
}

export function useOpenVaults(): Set<number> {
  useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
  return new Set(open.keys());
}

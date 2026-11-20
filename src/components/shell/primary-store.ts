"use client";

import { useEffect, useSyncExternalStore } from "react";

let claims = 0;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// A view that shows its own navy button calls this so the shell's Upload steps down.
export function useClaimPrimary(active = true) {
  useEffect(() => {
    if (!active) return;
    claims += 1;
    emit();
    return () => {
      claims -= 1;
      emit();
    };
  }, [active]);
}

export function usePrimaryClaimed() {
  return useSyncExternalStore(
    subscribe,
    () => claims > 0,
    () => false,
  );
}

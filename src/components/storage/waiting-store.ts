"use client";

import { useEffect, useSyncExternalStore } from "react";
import { api } from "@/client/api";

export type WaitingCounts = { deletes: number; moves: number; total: number };

let counts: WaitingCounts | null = null;
const listeners = new Set<() => void>();

export function setWaitingCounts(next: WaitingCounts) {
  counts = next;
  for (const l of listeners) l();
}

let inflight: Promise<void> | null = null;

export function refreshWaiting(): Promise<void> {
  inflight ??= api<WaitingCounts>("/storage/waiting")
    .then(setWaitingCounts, () => {})
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function useWaitingCounts(): WaitingCounts | null {
  return useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => counts,
    () => null,
  );
}

const POLL_MS = 120_000;
let pollers = 0;
let stop: (() => void) | null = null;

function startPolling() {
  void refreshWaiting();
  const tick = () => {
    if (document.visibilityState === "visible") void refreshWaiting();
  };
  const timer = setInterval(tick, POLL_MS);
  document.addEventListener("visibilitychange", tick);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", tick);
  };
}

export function useWaitingPolling(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    if (pollers++ === 0) stop = startPolling();
    return () => {
      if (--pollers === 0) {
        stop?.();
        stop = null;
      }
    };
  }, [enabled]);
}

export function waitingLabel(c: WaitingCounts | null): string {
  if (!c?.total) return "";
  const parts = [c.deletes && `${c.deletes} ${c.deletes === 1 ? "deletion" : "deletions"}`, c.moves && `${c.moves} ${c.moves === 1 ? "move" : "moves"}`].filter(Boolean);
  return `${parts.join(" and ")} waiting for your OK`;
}

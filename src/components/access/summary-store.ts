"use client";

import { useEffect, useSyncExternalStore } from "react";
import { api } from "@/client/api";

export type AccessSummary = {
  requests: number;
  reports: number;
  review: { everyDays: number; doneAt: number | null; dueAt: number | null; due: boolean; snoozedUntil?: number | null };
};

let summary: AccessSummary | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function setAccessSummary(next: AccessSummary) {
  summary = next;
  emit();
}

let inflight: Promise<void> | null = null;

export function refreshAccessSummary(): Promise<void> {
  inflight ??= api<AccessSummary>("/access/summary")
    .then(setAccessSummary, () => {})
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function useAccessSummaryValue(): AccessSummary | null {
  return useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => summary,
    () => null,
  );
}

const POLL_MS = 120_000;
let pollers = 0;
let stop: (() => void) | null = null;

function startPolling() {
  void refreshAccessSummary();
  const tick = () => {
    if (document.visibilityState === "visible") void refreshAccessSummary();
  };
  const timer = setInterval(tick, POLL_MS);
  document.addEventListener("visibilitychange", tick);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", tick);
  };
}

export function useAccessSummaryPolling(enabled: boolean) {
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

export const inboxCount = (s: AccessSummary | null) => (s ? s.requests + s.reports : 0);

export function inboxLabel(s: AccessSummary | null): string {
  if (!s) return "";
  const parts = [s.requests && `${s.requests} access ${s.requests === 1 ? "request" : "requests"}`, s.reports && `${s.reports} ${s.reports === 1 ? "report" : "reports"}`];
  return parts.filter(Boolean).join(" and ");
}

"use client";

import { useEffect, useSyncExternalStore } from "react";
import { api } from "@/client/api";

let unread = 0;
let requests: number | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function setUnread(n: number) {
  if (n === unread) return;
  unread = Math.max(0, n);
  emit();
}

export function setRequests(n: number | null | undefined) {
  if (n === undefined) return;
  const next = n === null ? null : Math.max(0, n);
  if (next === requests) return;
  requests = next;
  emit();
}

export function useRequests(): number | null {
  return useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => requests,
    () => null,
  );
}

export async function refreshUnread() {
  try {
    const r = await api<{ unread: number; requests?: number | null }>("/notifications/unread");
    setUnread(r.unread);
    setRequests(r.requests);
  } catch {}
}

export function useUnread(): number {
  return useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => unread,
    () => 0,
  );
}

export function markNotificationRead(id: number) {
  return api<{ unread: number }>(`/notifications/${id}/read`, { body: {} }).then(
    (r) => setUnread(r.unread),
    () => undefined,
  );
}

export function markAllNotificationsRead() {
  return api<{ unread: number }>("/notifications/read-all", { body: {} }).then((r) => setUnread(r.unread));
}

const POLL_MS = 60_000;
let pollers = 0;
let stopPolling: (() => void) | null = null;

function startPolling() {
  void refreshUnread();
  const tick = () => {
    if (document.visibilityState === "visible") void refreshUnread();
  };
  const timer = setInterval(tick, POLL_MS);
  document.addEventListener("visibilitychange", tick);
  window.addEventListener("focus", tick);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", tick);
    window.removeEventListener("focus", tick);
  };
}

export function useUnreadPolling() {
  useEffect(() => {
    if (pollers++ === 0) stopPolling = startPolling();
    return () => {
      if (--pollers === 0) {
        stopPolling?.();
        stopPolling = null;
      }
    };
  }, []);
}

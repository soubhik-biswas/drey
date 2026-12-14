"use client";

import { api } from "./api";
import { KEYS } from "./shortcuts";

const pending = new Set<string>();

// Toggles wait for the last request, so a quick star then unstar can't land out of order.
export function starPending(bucketId: number, key: string): boolean {
  return pending.has(`${bucketId}:${key}`);
}

export async function setStarred(bucketId: number, key: string, on: boolean): Promise<void> {
  const id = `${bucketId}:${key}`;
  pending.add(id);
  try {
    await api("/stars", { method: on ? "POST" : "DELETE", body: { bucket: bucketId, key } });
  } finally {
    pending.delete(id);
  }
}

export function isStarShortcut(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== KEYS.star) return false;
  const el = e.target instanceof HTMLElement ? e.target : null;
  if (el?.closest("input, textarea, select, video, audio, [contenteditable=''], [contenteditable='true'], [role=menu], [role=dialog], [role=listbox]")) return false;
  return true;
}

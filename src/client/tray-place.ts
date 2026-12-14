import type { TrayEntry } from "./tray";
import type { JobStatus } from "./uploader";

export type TrayPlace = "docked" | "page" | "viewer" | "bare";

// An open editor sets a place aside for the tray, so it never floats over the editor's buttons.
export function trayPlace(s: { docked: boolean; bottomBar: boolean; viewerBar: boolean }): TrayPlace {
  if (s.docked) return "docked";
  return s.bottomBar ? "page" : s.viewerBar ? "viewer" : "bare";
}

export const startsFolded = (s: { place: TrayPlace; narrow: boolean; uploads: number }): boolean => s.place === "docked" || (s.narrow && s.uploads === 0);

const SETTLED: JobStatus[] = ["done", "skipped", "cancelled"];

export const unsettled = (statuses: JobStatus[]): number => statuses.filter((s) => !SETTLED.includes(s)).length;

export const undoPending = (entries: TrayEntry[], now: number = Date.now()): number =>
  entries.filter((e) => e.state !== "running" && e.undo && (e.undo.until === undefined || e.undo.until > now)).length;

export type CloseOffer = "none" | "close" | "ask";

// Work that is running, waiting for a choice, paused or failed to upload keeps the tray on screen.
export function closeOffer(s: { folded: boolean; statuses: JobStatus[]; entries: TrayEntry[]; now?: number }): CloseOffer {
  if (!s.folded || unsettled(s.statuses) > 0 || s.entries.some((e) => e.state === "running")) return "none";
  if (!s.statuses.length && !s.entries.length) return "none";
  return undoPending(s.entries, s.now) > 0 ? "ask" : "close";
}

let dock: HTMLElement | null = null;
const watchers = new Set<() => void>();
const tell = () => watchers.forEach((fn) => fn());

export const trayDock = (): HTMLElement | null => dock;

export function watchTrayDock(fn: () => void) {
  watchers.add(fn);
  return () => {
    watchers.delete(fn);
  };
}

// Used as the ref of the element an editor sets aside for the tray.
export function offerTrayDock(el: HTMLElement | null) {
  if (!el) return;
  dock = el;
  tell();
  return () => {
    if (dock !== el) return;
    dock = null;
    tell();
  };
}

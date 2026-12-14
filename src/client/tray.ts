export type TrayState = "running" | "done" | "failed";

export type TrayEntry = {
  id: string;
  title: string;
  state: TrayState;
  note?: string;
  progress?: { done: number; total: number };
  undo?: { run: () => void; until?: number };
  announce?: boolean;
  at: number;
};

export type TrayInput = Omit<TrayEntry, "id" | "at"> & { id?: string };

// Matches how long the server remembers a delete, so Undo is never offered after it stops working.
export const UNDO_FOR_MS = 5 * 60_000;
export const LINGER_MS = 8000;
export const FAILED_LINGER_MS = 20_000;
export const KEEP_FINISHED = 6;

export function leavesAt(e: TrayEntry): number | undefined {
  if (e.state === "running") return undefined;
  if (e.undo) return e.undo.until;
  return e.at + (e.state === "failed" ? FAILED_LINGER_MS : LINGER_MS);
}

export function createTray(now: () => number = Date.now) {
  let entries: TrayEntry[] = [];
  let count = 0;
  const subs = new Set<() => void>();

  const set = (next: TrayEntry[]) => {
    const sorted = next.map((e, i) => ({ e, i })).sort((a, b) => b.e.at - a.e.at || a.i - b.i).map((x) => x.e);
    const extra = new Set(sorted.filter((e) => e.state !== "running").slice(KEEP_FINISHED).map((e) => e.id));
    entries = sorted.filter((e) => !extra.has(e.id));
    for (const fn of subs) fn();
  };
  const remove = (id: string) => {
    if (entries.some((e) => e.id === id)) set(entries.filter((e) => e.id !== id));
  };

  return {
    get entries() {
      return entries;
    },
    subscribe(fn: () => void) {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
    add(input: TrayInput): string {
      const id = input.id ?? `tray-${++count}`;
      set([{ ...input, id, at: now() }, ...entries.filter((e) => e.id !== id)]);
      return id;
    },
    // Same id and same state keeps its place in the list; a new state moves it to the top.
    put(input: TrayInput & { id: string }) {
      const old = entries.find((e) => e.id === input.id);
      if (!old || old.state !== input.state) return void this.add(input);
      set(entries.map((e) => (e.id === input.id ? { ...input, at: e.at } : e)));
    },
    remove,
    undo(id: string): boolean {
      const e = entries.find((x) => x.id === id);
      remove(id);
      if (!e?.undo || (e.undo.until !== undefined && e.undo.until <= now())) return false;
      e.undo.run();
      return true;
    },
    clearFinished() {
      if (entries.some((e) => e.state !== "running")) set(entries.filter((e) => e.state === "running"));
    },
    sweep() {
      const t = now();
      const kept = entries.filter((e) => {
        const leaves = leavesAt(e);
        return leaves === undefined || leaves > t;
      });
      if (kept.length !== entries.length) set(kept);
    },
    nextLeave(): number | undefined {
      const times = entries.map(leavesAt).filter((t): t is number => t !== undefined);
      return times.length ? Math.min(...times) : undefined;
    },
  };
}

export type Tray = ReturnType<typeof createTray>;

let shared: Tray | undefined;
export const tray = (): Tray => (shared ??= createTray());

const count = (n: number, one: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : `${one}s`}`;

export function trayHeading(c: { running: number; conflicts?: number; paused?: boolean; failed?: number }): string {
  if (c.running) return `${c.running.toLocaleString("en-GB")} in progress`;
  if (c.conflicts) return `${count(c.conflicts, "file")} need${c.conflicts === 1 ? "s" : ""} a choice`;
  if (c.paused) return "Uploads paused";
  if (c.failed) return `${c.failed.toLocaleString("en-GB")} didn't finish`;
  return "All done";
}

export function entryText(e: TrayEntry): string {
  return e.progress && e.state === "running" ? `${e.title}: ${e.progress.done.toLocaleString("en-GB")} of ${e.progress.total.toLocaleString("en-GB")}` : e.title;
}

export const PREVIEWS_JOB = "previews";

export const runsInTray = (entries: TrayEntry[], id: string): boolean => entries.some((e) => e.id === id && e.state === "running");

// Running work is reported once: the folder header only speaks when the tray has no row for it.
export const saysPreviewsInHeader = (waiting: number, fresh: boolean, inTray: boolean): boolean => fresh && waiting > 0 && !inTray;

export function entryPercent(e: TrayEntry): number | null {
  if (!e.progress || e.progress.total <= 0) return null;
  return Math.max(0, Math.min(100, Math.floor((e.progress.done / e.progress.total) * 100)));
}

export type ToastSide = { show: (once: () => void) => string; dismiss: (id: string) => void };

// One Undo shared by the toast and the tray: using it in either place takes it away from the other.
export function keepUndo(t: Tray, title: string, run: () => void, side?: ToastSide, until: number = Date.now() + UNDO_FOR_MS): string {
  let used = false;
  let shown = "";
  let entry = "";
  const once = () => {
    if (used) return;
    used = true;
    if (shown) side?.dismiss(shown);
    t.remove(entry);
    run();
  };
  entry = t.add({ title, state: "done", undo: { run: once, until } });
  if (side) shown = side.show(once);
  return entry;
}

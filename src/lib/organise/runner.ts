import { withNumber } from "./pattern";
import type { OpKind, Place, PlannedOp, Rule } from "./types";

export type Stat = { kind: "file"; size: number } | { kind: "dir" } | null;

export class ClashError extends Error {
  constructor(name: string) {
    super(`“${name}” is already there`);
    this.name = "ClashError";
  }
}

export class StopError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StopError";
  }
}

export interface Source {
  readonly kind: "local" | "drey";
  readonly label: string;
  readonly canTag: boolean;
  stat(at: Place): Promise<Stat>;
  makeDir(dir: string[]): Promise<string[][]>;
  // Both refuse with ClashError when something is already at `to`; neither ever replaces a file.
  move(from: Place, to: Place): Promise<void>;
  copy(from: Place, to: Place): Promise<void>;
  // Removes a file this run made (a copy, or the original left behind by an interrupted move).
  removeOurs(at: Place, expectedSize: number): Promise<void>;
  removeIfEmpty(dir: string[]): Promise<boolean>;
  tag?(at: Place, tag: string): Promise<void>;
  untag?(at: Place, tag: string): Promise<void>;
}

export type OpStatus = "pending" | "doing" | "done" | "failed" | "skipped" | "undoing" | "undone" | "kept";

export type JournalOp = PlannedOp & { index: number; status: OpStatus; error?: string; backName?: string };

export type RunState = "applying" | "applied" | "undoing" | "undone";

export type SourceRef = { kind: "local"; handle?: unknown; name: string } | { kind: "drey"; bucket: number; prefix: string; name: string } | { kind: "sample"; name: string };

// The rules and mode a run was planned with, so the same plan can be offered again after the tab was closed.
export type Intent = { rules: Rule[]; copy: boolean };

export type RunRecord = {
  id: string;
  source: SourceRef;
  created: number;
  state: RunState;
  total: number;
  createdDirs: string[][];
  finished?: number;
  stopped?: string;
  intent?: Intent;
};

export interface JournalStore {
  createRun(run: RunRecord, ops: JournalOp[]): Promise<void>;
  updateRun(id: string, patch: Partial<RunRecord>): Promise<void>;
  updateOp(runId: string, op: JournalOp): Promise<void>;
  getRun(id: string): Promise<{ run: RunRecord; ops: JournalOp[] } | null>;
  latest(): Promise<RunRecord | null>;
  remove(id: string): Promise<void>;
}

export type Failure = { name: string; reason: string };

export type RunSummary = {
  done: number;
  failed: Failure[];
  skipped: Failure[];
  renamed: number;
  foldersMade: number;
  foldersRemoved: number;
  stopped: string | null;
  ms: number;
};

export type Progress = (done: number, total: number) => void;

const errorName = (e: unknown) => (e && typeof e === "object" && "name" in e ? String((e as { name: unknown }).name) : "");

export function reasonFor(e: unknown): string {
  switch (errorName(e)) {
    case "NotAllowedError":
    case "SecurityError":
      return "Permission to edit this folder was taken away.";
    case "NotFoundError":
      return "It isn't there any more.";
    case "QuotaExceededError":
      return "The disk is full.";
    case "NoModificationAllowedError":
    case "InvalidModificationError":
    case "InvalidStateError":
      return "It's open or locked in another app.";
    case "TypeMismatchError":
      return "Something with the same name is in the way.";
  }
  if (e instanceof Error && e.message) return e.message.endsWith(".") ? e.message : e.message + ".";
  return "Something went wrong.";
}

const fatal = (e: unknown) => ["NotAllowedError", "SecurityError"].includes(errorName(e)) || e instanceof StopError;

export const newRunId = () => `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>, stopped: () => boolean) {
  let i = 0;
  const worker = async () => {
    while (i < items.length && !stopped()) await fn(items[i++]);
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}

const moves = (k: OpKind) => k === "move" || k === "rename";

async function freeTarget(source: Source, want: Place): Promise<Place> {
  if ((await source.stat(want)) === null) return want;
  for (let n = 1; n < 10_000; n++) {
    const at = { dir: want.dir, name: withNumber(want.name, n) };
    if ((await source.stat(at)) === null) return at;
  }
  throw new Error("Every numbered version of this name is taken.");
}

// An op marked "doing" may have run before the tab closed: look at the files to see how far it got.
async function settle(source: Source, op: JournalOp): Promise<"done" | "redo"> {
  if (!op.to) return "redo";
  const [from, to] = await Promise.all([source.stat(op.from), source.stat(op.to)]);
  if (moves(op.kind)) {
    if (!from && to?.kind === "file") return "done";
    if (from?.kind === "file" && to?.kind === "file" && to.size === from.size && to.size === op.size) {
      await source.removeOurs(op.from, op.size);
      return "done";
    }
    if (from?.kind === "file" && to?.kind === "file") throw new Error("Both the original and a different copy exist, so both were kept.");
    if (!from && !to) throw new Error("It isn't there any more.");
    return "redo";
  }
  if (op.kind === "copy" && to?.kind === "file") {
    if (to.size === op.size) return "done";
    await source.removeOurs(op.to, to.size);
  }
  return "redo";
}

export async function startRun(store: JournalStore, source: SourceRef, ops: PlannedOp[], id = newRunId(), intent?: Intent): Promise<RunRecord> {
  const run: RunRecord = { id, source, created: Date.now(), state: "applying", total: ops.length, createdDirs: [], ...(intent ? { intent } : {}) };
  await store.createRun(run, ops.map((op, index) => ({ ...op, index, status: "pending" })));
  return run;
}

// Puts the files that failed back in the queue, so applying the run again tries only those.
export async function retryFailed(store: JournalStore, runId: string): Promise<number> {
  const loaded = await store.getRun(runId);
  if (!loaded) throw new Error("That run isn't in the journal any more.");
  const failed = loaded.ops.filter((o) => o.status === "failed");
  for (const op of failed) await store.updateOp(runId, { ...op, status: "pending", error: undefined });
  if (failed.length) await store.updateRun(runId, { state: "applying" });
  return failed.length;
}

export async function applyRun(
  store: JournalStore,
  source: Source,
  runId: string,
  opts: { onProgress?: Progress; stop?: () => boolean; concurrency?: number } = {},
): Promise<RunSummary> {
  const t0 = performance.now();
  const loaded = await store.getRun(runId);
  if (!loaded) throw new Error("That run isn't in the journal any more.");
  const { run, ops } = loaded;
  let stopped: string | null = null;
  const halt = () => stopped !== null || !!opts.stop?.();
  await store.updateRun(run.id, { state: "applying", stopped: undefined });

  const created = run.createdDirs.slice();
  const dirFailures = new Map<string, string>();
  const dirs = new Map<string, string[]>();
  for (const op of ops) if (op.to && op.kind !== "rename" && ["pending", "doing"].includes(op.status)) dirs.set(op.to.dir.join("/"), op.to.dir);
  for (const dir of [...dirs.values()].sort((a, b) => a.length - b.length)) {
    if (halt()) break;
    try {
      const made = await source.makeDir(dir);
      if (made.length) {
        created.push(...made);
        await store.updateRun(run.id, { createdDirs: created });
      }
    } catch (e) {
      if (fatal(e)) stopped = reasonFor(e);
      dirFailures.set(dir.join("/"), reasonFor(e));
    }
  }

  let finished = ops.filter((o) => !["pending", "doing"].includes(o.status)).length;
  opts.onProgress?.(finished, ops.length);
  const todo = ops.filter((o) => o.status === "pending" || o.status === "doing");

  await pool(
    todo,
    opts.concurrency ?? 4,
    async (op) => {
      try {
        const dirProblem = op.to && dirFailures.get(op.to.dir.join("/"));
        if (dirProblem) throw new Error(dirProblem);
        if (op.status === "doing" && (await settle(source, op)) === "done") {
          op.status = "done";
        } else if (op.kind === "flag") {
          op.status = "done";
        } else if (op.kind === "tag") {
          if (source.tag && op.tag) {
            await source.tag(op.from, op.tag);
            op.status = "done";
          } else {
            op.status = "skipped";
            op.error = "Tags are saved in Drey storage, not on this computer.";
          }
        } else {
          const want = op.to!;
          const at = await freeTarget(source, want);
          if (at.name !== want.name) op.to = at;
          op.status = "doing";
          await store.updateOp(run.id, op);
          for (let tries = 0; ; tries++) {
            try {
              if (op.kind === "copy") await source.copy(op.from, op.to!);
              else await source.move(op.from, op.to!);
              break;
            } catch (e) {
              if (!(e instanceof ClashError) || tries > 3) throw e;
              op.to = await freeTarget(source, op.to!);
              await store.updateOp(run.id, op);
            }
          }
          op.status = "done";
        }
        op.error = op.status === "skipped" ? op.error : undefined;
      } catch (e) {
        const wasDoing = op.status === "doing";
        op.status = "failed";
        op.error = reasonFor(e);
        if (fatal(e)) {
          stopped = reasonFor(e);
          op.status = wasDoing ? "doing" : "pending";
          op.error = undefined;
        }
      }
      await store.updateOp(run.id, op);
      opts.onProgress?.(++finished, ops.length);
    },
    halt,
  );

  if (!stopped && opts.stop?.()) stopped = "Stopped.";
  const left = ops.some((o) => o.status === "pending" || o.status === "doing");
  await store.updateRun(run.id, left ? { stopped: stopped ?? "Stopped." } : { state: "applied", finished: Date.now(), stopped: undefined });
  return summarise(ops, created.length, 0, left ? stopped ?? "Stopped." : null, t0);
}

export async function undoRun(
  store: JournalStore,
  source: Source,
  runId: string,
  opts: { onProgress?: Progress; stop?: () => boolean; concurrency?: number } = {},
): Promise<RunSummary> {
  const t0 = performance.now();
  const loaded = await store.getRun(runId);
  if (!loaded) throw new Error("That run isn't in the journal any more.");
  const { run, ops } = loaded;
  let stopped: string | null = null;
  const halt = () => stopped !== null || !!opts.stop?.();
  await store.updateRun(run.id, { state: "undoing", stopped: undefined });

  for (const op of ops) {
    if (op.status === "pending" || op.status === "failed") {
      op.status = op.status === "failed" ? "failed" : "skipped";
      if (op.status === "skipped") await store.updateOp(run.id, op);
    }
  }
  const todo = ops.filter((o) => o.status === "done" || o.status === "undoing" || o.status === "doing").reverse();
  let finished = ops.length - todo.length;
  opts.onProgress?.(finished, ops.length);

  await pool(
    todo,
    opts.concurrency ?? 4,
    async (op) => {
      try {
        if (op.status === "doing" && (await settle(source, op)) === "redo") {
          op.status = "undone";
        } else if (op.kind === "flag") {
          op.status = "undone";
        } else if (op.kind === "tag") {
          if (source.untag && op.tag) await source.untag(op.from, op.tag);
          op.status = "undone";
        } else if (op.kind === "copy") {
          const now = await source.stat(op.to!);
          if (now?.kind === "file" && now.size === op.size) {
            await source.removeOurs(op.to!, op.size);
            op.status = "undone";
          } else if (!now) {
            op.status = "undone";
          } else {
            op.status = "kept";
            op.error = "The copy was changed after it was made, so it was kept.";
          }
        } else {
          const back = op.backName ? { dir: op.from.dir, name: op.backName } : null;
          const there = await source.stat(op.to!);
          const atBack = op.status === "undoing" && back ? await source.stat(back) : null;
          if (atBack?.kind === "file" && !there) {
            op.status = "undone";
          } else if (atBack?.kind === "file" && there?.kind === "file" && atBack.size === there.size && there.size === op.size) {
            await source.removeOurs(op.to!, op.size);
            op.status = "undone";
          } else if (there?.kind !== "file") {
            op.status = "kept";
            op.error = "It was moved or removed after organising, so it was left where it is.";
          } else {
            const target = await freeTarget(source, back ?? op.from);
            op.backName = target.name;
            op.status = "undoing";
            await store.updateOp(run.id, op);
            await source.move(op.to!, target);
            op.status = "undone";
          }
        }
      } catch (e) {
        const wasUndoing = op.status === "undoing";
        op.status = "kept";
        op.error = reasonFor(e);
        if (fatal(e)) {
          stopped = reasonFor(e);
          op.status = wasUndoing ? "undoing" : "done";
          op.error = undefined;
        }
      }
      await store.updateOp(run.id, op);
      opts.onProgress?.(++finished, ops.length);
    },
    halt,
  );

  if (!stopped && opts.stop?.()) stopped = "Stopped.";
  const left = ops.some((o) => o.status === "done" || o.status === "undoing" || o.status === "doing");
  let removed = 0;
  const leftFolders: Failure[] = [];
  if (!left) {
    for (const dir of run.createdDirs.slice().sort((a, b) => b.length - a.length)) {
      try {
        if (await source.removeIfEmpty(dir)) removed++;
      } catch (e) {
        leftFolders.push({ name: dir.join("/"), reason: `This empty folder was left in place: ${reasonFor(e).toLowerCase()}` });
      }
    }
  }
  await store.updateRun(run.id, left ? { stopped: stopped ?? "Stopped." } : { state: "undone", finished: Date.now(), stopped: undefined });
  const summary = summarise(ops, 0, removed, left ? stopped ?? "Stopped." : null, t0);
  summary.failed.push(...leftFolders);
  return summary;
}

function summarise(ops: JournalOp[], foldersMade: number, foldersRemoved: number, stopped: string | null, t0: number): RunSummary {
  const failed: Failure[] = [];
  const skipped: Failure[] = [];
  let done = 0;
  let renamed = 0;
  for (const op of ops) {
    if (op.status === "done" && op.kind !== "rename" && op.to && op.to.name !== op.from.name) renamed++;
    if (op.status === "done" || op.status === "undone") done++;
    else if (op.status === "failed" || op.status === "kept") failed.push({ name: op.from.name, reason: op.error ?? "Something went wrong." });
    else if (op.status === "skipped" && op.error) skipped.push({ name: op.from.name, reason: op.error });
  }
  return { done, failed, skipped, renamed, foldersMade, foldersRemoved, stopped, ms: performance.now() - t0 };
}

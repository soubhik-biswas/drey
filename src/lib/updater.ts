import { spawn, type ChildProcess } from "node:child_process";
import { getDb, now } from "./db";
import { conflict, HttpError, notFound } from "./errors";
import { getSettings } from "./settings";
import { logActivity } from "./activity";

export const OUTPUT_LIMIT = 64 * 1024;
export const UPDATE_TIMEOUT_MS = 30 * 60_000;
export const NIGHT_HOUR = 2;
export const LATE_LIMIT_MS = 2 * 3600_000;

export type UpdateRunRow = {
  id: number;
  state: "scheduled" | "running" | "done" | "failed" | "cancelled" | "restarted";
  run_at: number;
  started_at: number | null;
  finished_at: number | null;
  exit_code: number | null;
  output: string;
  requested_by: number | null;
  created_at: number;
};

export function updateCommand(): string | null {
  const cmd = process.env.DREY_UPDATE_COMMAND?.trim();
  return cmd ? cmd : null;
}

type Live = { id: number; child: ChildProcess; output: string; flushed: number; timer: NodeJS.Timeout; done: Promise<void> };
const g = globalThis as typeof globalThis & { __dreyUpdate?: Live | null };

function zoneParts(ms: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), min: get("minute") };
}

function zoned(y: number, m: number, d: number, h: number, timeZone: string): number {
  let t = Date.UTC(y, m - 1, d, h, 0);
  for (let i = 0; i < 2; i++) {
    const p = zoneParts(t, timeZone);
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
    t += Date.UTC(y, m - 1, d, h, 0) - shown;
  }
  return t;
}

export function nextNight(at = now(), timeZone = getSettings().timeZone, hour = NIGHT_HOUR): number {
  const p = zoneParts(at, timeZone);
  const today = zoned(p.y, p.m, p.d, hour, timeZone);
  return today > at ? today : zoned(p.y, p.m, p.d + 1, hour, timeZone);
}

function row(id: number): UpdateRunRow {
  const r = getDb().prepare("select * from update_runs where id = ?").get(id) as UpdateRunRow | undefined;
  if (!r) throw notFound("That update isn't here any more.");
  return r;
}

// The command usually restarts Drey, so a run this process didn't start ended with that restart.
function settle(r: UpdateRunRow): UpdateRunRow {
  if (r.state !== "running" || g.__dreyUpdate?.id === r.id) return r;
  getDb().prepare("update update_runs set state = 'restarted', finished_at = coalesce(finished_at, ?) where id = ? and state = 'running'").run(now(), r.id);
  return { ...r, state: "restarted", finished_at: r.finished_at ?? now() };
}

export function publicRun(r: UpdateRunRow | null) {
  if (!r) return null;
  const live = g.__dreyUpdate?.id === r.id ? g.__dreyUpdate : null;
  return {
    id: r.id,
    state: r.state,
    runAt: r.run_at,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    exitCode: r.exit_code,
    output: live ? live.output : r.output,
    createdAt: r.created_at,
  };
}

export function scheduledRun(): UpdateRunRow | null {
  return (getDb().prepare("select * from update_runs where state = 'scheduled' order by run_at limit 1").get() as UpdateRunRow | undefined) ?? null;
}

export function lastRun(): UpdateRunRow | null {
  const r = getDb().prepare("select * from update_runs where state <> 'scheduled' order by coalesce(started_at, created_at) desc, id desc limit 1").get() as UpdateRunRow | undefined;
  return r ? settle(r) : null;
}

export function updateState() {
  return { configured: !!updateCommand(), run: publicRun(lastRun()), scheduled: publicRun(scheduledRun()), night: nextNight() };
}

function requireCommand(): string {
  const cmd = updateCommand();
  if (!cmd) throw new HttpError(404, "No update command is set on the server, so Drey can't update itself. Set DREY_UPDATE_COMMAND, or update by hand.", "update_off");
  return cmd;
}

function tail(text: string): string {
  return text.length > OUTPUT_LIMIT ? `…\n${text.slice(text.length - OUTPUT_LIMIT)}` : text;
}

function launch(id: number, cmd: string) {
  const db = getDb();
  db.prepare("update update_runs set state = 'running', started_at = ?, output = '' where id = ?").run(now(), id);
  let resolve: () => void = () => {};
  const done = new Promise<void>((r) => (resolve = r));
  let child: ChildProcess;
  try {
    child = spawn(cmd, { shell: true, cwd: process.cwd(), env: { ...process.env, DREY_UPDATING: "1" }, stdio: ["ignore", "pipe", "pipe"] });
  } catch (err) {
    db.prepare("update update_runs set state = 'failed', finished_at = ?, output = ? where id = ?").run(now(), `Couldn't start the update command: ${(err as Error).message}`, id);
    return;
  }
  const live: Live = {
    id,
    child,
    output: "",
    flushed: 0,
    done,
    timer: setTimeout(() => {
      live.output = tail(`${live.output}\nStopped: the update took longer than ${UPDATE_TIMEOUT_MS / 60_000} minutes.\n`);
      child.kill("SIGTERM");
    }, UPDATE_TIMEOUT_MS),
  };
  live.timer.unref?.();
  g.__dreyUpdate = live;
  const take = (chunk: Buffer) => {
    live.output = tail(live.output + chunk.toString("utf8"));
    if (now() - live.flushed > 1000) {
      live.flushed = now();
      db.prepare("update update_runs set output = ? where id = ?").run(live.output, id);
    }
  };
  child.stdout?.on("data", take);
  child.stderr?.on("data", take);
  let ended = false;
  const end = (code: number | null, error?: Error) => {
    if (ended) return;
    ended = true;
    clearTimeout(live.timer);
    if (error) live.output = tail(`${live.output}\nCouldn't run the update command: ${error.message}\n`);
    const ok = code === 0 && !error;
    db.prepare("update update_runs set state = ?, exit_code = ?, finished_at = ?, output = ? where id = ?").run(ok ? "done" : "failed", code, now(), live.output, id);
    logActivity(null, ok ? "drey.update-done" : "drey.update-failed", null, null, { exitCode: code });
    g.__dreyUpdate = null;
    resolve();
  };
  child.on("error", (err) => end(null, err));
  child.on("close", (code) => end(code));
}

export function runUpdateNow(userId: number): UpdateRunRow {
  const cmd = requireCommand();
  if (g.__dreyUpdate) throw conflict("An update is already running. Wait for it to finish.", "update_running");
  const at = now();
  getDb().prepare("update update_runs set state = 'cancelled', finished_at = ?, output = ? where state = 'scheduled'").run(at, "Not needed: an update was started by hand first.");
  const r = getDb().prepare("insert into update_runs (state, run_at, requested_by, created_at) values ('running', ?, ?, ?)").run(at, userId, at);
  const id = Number(r.lastInsertRowid);
  launch(id, cmd);
  return row(id);
}

export function scheduleUpdate(userId: number, at = nextNight()): UpdateRunRow {
  requireCommand();
  const db = getDb();
  db.prepare("update update_runs set state = 'cancelled', finished_at = ? where state = 'scheduled'").run(now());
  const r = db.prepare("insert into update_runs (state, run_at, requested_by, created_at) values ('scheduled', ?, ?, ?)").run(at, userId, now());
  return row(Number(r.lastInsertRowid));
}

export function cancelScheduled(): boolean {
  const r = getDb().prepare("update update_runs set state = 'cancelled', finished_at = ? where state = 'scheduled'").run(now());
  return Number(r.changes) > 0;
}

export function runDueUpdate(at = now()): number | null {
  const due = scheduledRun();
  if (!due || due.run_at > at || g.__dreyUpdate) return null;
  const cmd = updateCommand();
  if (!cmd) {
    getDb().prepare("update update_runs set state = 'cancelled', finished_at = ?, output = ? where id = ?").run(now(), "Skipped: the update command was removed from the server settings.", due.id);
    return null;
  }
  // A night update that Drey slept through shouldn't restart it in the middle of someone's day.
  if (at - due.run_at > LATE_LIMIT_MS) {
    getDb().prepare("update update_runs set state = 'cancelled', finished_at = ?, output = ? where id = ?").run(now(), "Skipped: Drey wasn't running at the scheduled time. Schedule it again or update now.", due.id);
    return null;
  }
  launch(due.id, cmd);
  logActivity(null, "drey.update-start", null, null, { scheduled: true });
  return due.id;
}

export function updateFinished(): Promise<void> {
  return g.__dreyUpdate?.done ?? Promise.resolve();
}

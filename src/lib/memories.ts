import { getDb, now } from "./db";
import { badRequest } from "./errors";

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function memoryDay(date: unknown): string {
  const m = typeof date === "string" ? DATE.exec(date) : null;
  if (!m) throw badRequest("Say which day with a date like 2026-11-21.");
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (t.getUTCMonth() !== +m[2] - 1 || t.getUTCDate() !== +m[3]) throw badRequest("That isn't a real date.");
  return `${m[2]}-${m[3]}`;
}

export function memoryYear(v: unknown, date: string): number {
  const today = Number(date.slice(0, 4));
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1800 || v >= today) throw badRequest("Pick a memory from an earlier year.");
  return v;
}

export function memoriesOff(userId: number): boolean {
  const row = getDb().prepare("select off from memory_prefs where user_id = ?").get(userId) as { off: number } | undefined;
  return !!row?.off;
}

export function setMemoriesOff(userId: number, off: boolean) {
  getDb()
    .prepare("insert into memory_prefs (user_id, off, updated_at) values (?, ?, ?) on conflict(user_id) do update set off = excluded.off, updated_at = excluded.updated_at")
    .run(userId, off ? 1 : 0, now());
}

export function hiddenYears(userId: number, day: string): Set<number> {
  const rows = getDb().prepare("select year from hidden_memories where user_id = ? and day = ?").all(userId, day) as { year: number }[];
  return new Set(rows.map((r) => r.year));
}

export function setMemoryHidden(userId: number, day: string, year: number, hidden: boolean) {
  const d = getDb();
  if (hidden) d.prepare("insert into hidden_memories (user_id, day, year, hidden_at) values (?, ?, ?, ?) on conflict do nothing").run(userId, day, year, now());
  else d.prepare("delete from hidden_memories where user_id = ? and day = ? and year = ?").run(userId, day, year);
}

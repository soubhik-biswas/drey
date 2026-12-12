import { installTimeZone } from "./settings";

const formats = new Map<string, Intl.DateTimeFormat>();

// A real moment as the wall clock in a zone, in the same form camera times are stored.
export function wallClock(ms: number, timeZone: string): number {
  let f = formats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    formats.set(timeZone, f);
  }
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(new Date(ms))) p[part.type] = Number(part.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

// The real moment at which a zone's clock shows this wall time.
export function momentOf(wall: number, timeZone: string): number {
  const guess = wall - (wallClock(wall, timeZone) - wall);
  return wall - (wallClock(guess, timeZone) - guess);
}

type Dated = { kind: string; taken_at?: number | null; last_modified: number };

// Photos keep the camera's own clock; videos and files without a camera date use this Drey's time zone.
export function takenWall(o: Pick<Dated, "kind" | "taken_at">, timeZone = installTimeZone()): number | null {
  if (o.taken_at == null) return null;
  return o.kind === "video" ? wallClock(o.taken_at, timeZone) : o.taken_at;
}

export function shownAt(o: Dated, timeZone = installTimeZone()): number {
  return takenWall(o, timeZone) ?? wallClock(o.last_modified, timeZone);
}

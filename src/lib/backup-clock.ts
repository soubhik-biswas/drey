export type BackupClock = { nightly: boolean; hour: number; timeZone: string; lastAt: number | null };

const QUARTER = 15 * 60_000;
const LOOK_AHEAD = 50 * 3600_000;

function reader(timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  return (ms: number) => {
    const parts = fmt.formatToParts(new Date(ms));
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
  };
}

function dueOn(read: ReturnType<typeof reader>, c: BackupClock, lastDay: string | null, at: number): boolean {
  const today = read(at);
  return today.hour >= c.hour && lastDay !== today.day;
}

// One backup per calendar day in the saved time zone, at or after the chosen hour.
export function backupDue(c: BackupClock, at: number): boolean {
  if (!c.nightly) return false;
  const read = reader(c.timeZone);
  return dueOn(read, c, c.lastAt === null ? null : read(c.lastAt).day, at);
}

// Every zone is a whole number of quarter hours from UTC, so the chosen hour always starts on one.
export function nextBackupAt(c: BackupClock, at: number): number | null {
  if (!c.nightly) return null;
  const read = reader(c.timeZone);
  const lastDay = c.lastAt === null ? null : read(c.lastAt).day;
  if (dueOn(read, c, lastDay, at)) return at;
  for (let t = Math.ceil(at / QUARTER) * QUARTER; t <= at + LOOK_AHEAD; t += QUARTER) {
    if (dueOn(read, c, lastDay, t)) return t;
  }
  return null;
}

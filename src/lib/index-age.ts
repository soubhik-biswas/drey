import { formatRelative } from "@/client/format";

const HOUR = 3600_000;
const MINUTE = 60_000;

export type IndexAge = { tone: "ok" | "warn"; state: string; note: string; stale: boolean; showLastRead: boolean };

// "Up to date" is only true for a while after a read; later the honest thing to show is how old the read is.
export function indexAge(finishedAt: number, every: number, at: number): IndexAge {
  const age = at - finishedAt;
  if (every && age > every * 3) return { tone: "warn", state: "Out of date", note: "", stale: true, showLastRead: true };
  if (age <= Math.min(every || HOUR, HOUR)) return { tone: "ok", state: "Up to date", note: "", stale: false, showLastRead: true };
  const next = every ? finishedAt + every : null;
  const note = next === null ? "Drey reads it again only when you ask, in Settings › Storage" : next - at < MINUTE ? "The next read is due now" : `Reads again ${formatRelative(next, { now: at })}`;
  return { tone: "ok", state: `Read ${formatRelative(finishedAt, { now: at })}`, note, stale: false, showLastRead: false };
}

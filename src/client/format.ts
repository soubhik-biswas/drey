export function formatBytes(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB", "PB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

export type DateOptions = { timeZone?: string; now?: number };

// Photo dates arrive as the clock time where the photo was taken, so they are shown without a zone.
export const WALL_CLOCK: DateOptions = { timeZone: "UTC" };

type Parts = { year: number; month: number; day: number; weekday: string; monthName: string; monthShort: string; hour: string; minute: string; period: string };

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string | undefined) {
  const id = timeZone ?? "";
  let f = partsFormatters.get(id);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone,
    });
    partsFormatters.set(id, f);
  }
  return f;
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function parts(ms: number, timeZone?: string): Parts {
  const out: Record<string, string> = {};
  for (const p of formatterFor(timeZone).formatToParts(new Date(ms))) out[p.type] = p.value;
  const monthIndex = MONTH_LONG.indexOf(out.month);
  return {
    year: Number(out.year),
    month: monthIndex + 1,
    day: Number(out.day),
    weekday: out.weekday,
    monthName: out.month,
    monthShort: MONTH_SHORT[monthIndex] ?? out.month,
    hour: out.hour === "0" ? "12" : out.hour,
    minute: out.minute,
    period: (out.dayPeriod ?? "").toUpperCase(),
  };
}

function dayNumber(p: Parts) {
  return Math.round(Date.UTC(p.year, p.month - 1, p.day) / 86400_000);
}

// Whole calendar days from `now` to `ms` in the given zone: 0 today, 1 tomorrow, -1 yesterday.
export function calendarDayOffset(ms: number, opts: DateOptions = {}): number {
  return dayNumber(parts(ms, opts.timeZone)) - dayNumber(parts(opts.now ?? Date.now(), opts.timeZone));
}

function relativeDayWord(offset: number): string | null {
  if (offset === 0) return "today";
  if (offset === 1) return "tomorrow";
  if (offset === -1) return "yesterday";
  return null;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function formatDay(ms: number, opts: DateOptions & { relative?: boolean } = {}): string {
  const p = parts(ms, opts.timeZone);
  if (opts.relative) {
    const word = relativeDayWord(calendarDayOffset(ms, opts));
    if (word) return cap(word);
  }
  return `${p.weekday}, ${p.day} ${p.monthName} ${p.year}`;
}

export function formatTime(ms: number, opts: DateOptions = {}): string {
  const p = parts(ms, opts.timeZone);
  return `${p.hour}:${p.minute}\u00a0${p.period}`;
}

export function formatWhen(ms: number, opts: DateOptions & { relative?: boolean; style?: "label" | "sentence" } = {}): string {
  const relative = opts.relative ?? true;
  const word = relative ? relativeDayWord(calendarDayOffset(ms, opts)) : null;
  const time = formatTime(ms, opts);
  if (opts.style === "sentence") return `${word ?? formatDay(ms, opts)} at ${time}`;
  return `${word ? cap(word) : formatDay(ms, opts)} · ${time}`;
}

const timeOrDay = (ms: number, opts: DateOptions) => (calendarDayOffset(ms, opts) === 0 ? formatTime(ms, opts) : formatWhen(ms, { ...opts, style: "sentence" }));

// One folder compared with the storage: "Folder checked 5:17 PM", with the day once it is no longer today.
export function formatChecked(ms: number, opts: DateOptions = {}): string {
  return `Folder checked ${timeOrDay(ms, opts)}`;
}

// The whole storage read from end to end, which is what Photos is built from. A different fact from one folder's check.
export function formatStorageRead(ms: number, opts: DateOptions = {}): string {
  return `Whole storage read ${timeOrDay(ms, opts)}`;
}

// Time left for a count that is going down; null until it has moved.
export function timeLeft(start: { n: number; at: number }, now: { n: number; at: number }): string | null {
  const done = start.n - now.n;
  const elapsed = now.at - start.at;
  if (done <= 0 || elapsed <= 0 || now.n <= 0) return null;
  const minutes = Math.ceil((now.n * elapsed) / done / 60_000);
  if (minutes <= 1) return "Less than a minute left";
  if (minutes < 60) return `About ${minutes} minutes left`;
  const hours = Math.round(minutes / 60);
  return `About ${hours} ${hours === 1 ? "hour" : "hours"} left`;
}

const relativeFmt = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" });

export function formatRelative(ms: number, opts: { now?: number } = {}): string {
  const diff = ms - (opts.now ?? Date.now());
  const abs = Math.abs(diff);
  if (abs < 45_000) return "just now";
  const steps: [number, Intl.RelativeTimeFormatUnit, number][] = [
    [2_700_000, "minute", 60_000],
    [79_200_000, "hour", 3_600_000],
    [518_400_000, "day", 86_400_000],
    [2_246_400_000, "week", 604_800_000],
    [28_927_800_000, "month", 2_629_800_000],
  ];
  const [, unit, size] = steps.find(([limit]) => abs < limit) ?? [0, "year", 31_557_600_000];
  return relativeFmt.format(Math.round(diff / size), unit);
}

export function formatEnds(ms: number, opts: DateOptions & { relative?: boolean } = {}): string {
  const now = opts.now ?? Date.now();
  const verb = ms <= now ? "Ended" : "Ends";
  return `${verb} ${formatWhen(ms, { ...opts, now, style: "sentence", relative: opts.relative ?? true })}`;
}

export function formatRange(start: number, end: number, opts: DateOptions & { withDay?: boolean } = {}): string {
  const span = calendarDayOffset(end, { timeZone: opts.timeZone, now: start });
  let tail = formatTime(end, opts);
  if (span === 1) tail += " tomorrow";
  else if (span > 1 || span < 0) tail = `${formatDay(end, opts)} · ${tail}`;
  const head = opts.withDay ? `${formatDay(start, { ...opts, relative: true })} · ${formatTime(start, opts)}` : formatTime(start, opts);
  return `${head} – ${tail}`;
}

export function formatShortDate(ms: number, opts: DateOptions = {}): string {
  const p = parts(ms, opts.timeZone);
  return `${p.day} ${p.monthShort} ${p.year}`;
}

export function formatDate(ms: number | null | undefined, opts: DateOptions = {}): string {
  if (!ms) return "—";
  return formatShortDate(ms, opts);
}

export function formatDateTime(ms: number | null | undefined, opts: DateOptions = {}): string {
  if (!ms) return "—";
  return formatWhen(ms, { ...opts, relative: false });
}

export function endsIn(ms: number): string {
  const days = Math.round((ms - Date.now()) / 86400_000);
  if (ms <= Date.now()) return "ended";
  if (days < 1) return "ends today";
  if (days === 1) return "ends tomorrow";
  return `ends in ${days} days`;
}

export function toDateInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromDateInput(value: string): number {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d, 23, 59, 59).getTime();
}

export function monthLabel(ms: number, opts: DateOptions = {}): string {
  const p = parts(ms, opts.timeZone);
  return `${p.monthName} ${p.year}`;
}

// "1 file", "9 files", "1,204 files": never "file(s)".
export const plural = (n: number, one: string, many = `${one}s`) => `${Math.round(n).toLocaleString("en-GB")} ${n === 1 ? one : many}`;

export const ROLE_LABEL: Record<string, string> = { viewer: "Viewer", uploader: "Uploader", editor: "Editor", owner: "Owner" };
export const ROLE_TEXT: Record<string, string> = {
  viewer: "Sees and downloads.",
  uploader: "Adds files, can't change or remove anything.",
  editor: "Adds, renames, moves and deletes.",
};

export function encodePath(key: string): string {
  return key
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
}

export function folderHref(bucketName: string, prefix: string) {
  return `/b/${encodeURIComponent(bucketName)}${prefix ? "/" + encodePath(prefix) : ""}`;
}

export function fileHref(bucketName: string, key: string) {
  return `/v/${encodeURIComponent(bucketName)}/${encodePath(key)}`;
}

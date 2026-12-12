import { getDb } from "./db";
import { scopesOf, type Principal } from "./access";
import { rangeEnd, storageRead, type ObjectRow } from "./indexer";
import { getSettings, installTimeZone } from "./settings";
import { ARCHIVED } from "./files";
import { badRequest } from "./errors";
import { momentOf, shownAt, takenWall } from "./wall-clock";

const WHEN = "coalesce(taken_at, last_modified)";
const CAMERA = "trim(case when instr(camera, ' · ') > 0 then substr(camera, 1, instr(camera, ' · ') - 1) else camera end)";

type Scope = { sql: string; args: (string | number)[] } | null;

export function scopeWhere(p: Principal): Scope {
  const scopes = scopesOf(p);
  if (scopes === "all") return { sql: "1", args: [] };
  if (!scopes.length) return null;
  const parts: string[] = [];
  const args: (string | number)[] = [];
  for (const s of scopes) {
    if (s.type === "bucket") (parts.push("bucket_id = ?"), args.push(s.bucketId));
    else if (s.type === "folder") (parts.push("(bucket_id = ? and key >= ? and key < ?)"), args.push(s.bucketId, s.target, rangeEnd(s.target)));
    else (parts.push("(bucket_id = ? and key = ?)"), args.push(s.bucketId, s.target));
  }
  return { sql: "(" + parts.join(" or ") + ")", args };
}

export function bucketNames(): Map<number, string> {
  return new Map((getDb().prepare("select id, name from buckets").all() as { id: number; name: string }[]).map((b) => [b.id, b.name]));
}

export function cameraOf(camera: string | null | undefined): string | null {
  const c = camera?.split(" · ")[0]?.trim();
  return c || null;
}

export function photoJson(o: ObjectRow, names: Map<number, string>) {
  return {
    key: o.key,
    name: o.name,
    kind: o.kind,
    size: o.size,
    at: shownAt(o),
    takenAt: takenWall(o),
    camera: cameraOf(o.camera),
    thumb: !!o.thumb && !["fail", "none"].includes(o.thumb),
    archived: ARCHIVED.has(o.storage_class ?? ""),
    bucketId: o.bucket_id,
    bucketName: names.get(o.bucket_id) ?? "",
  };
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDay(v: string, label: string): { y: number; m: number; d: number } {
  const m = DAY.exec(v);
  if (!m) throw badRequest(`${label} must be a date like 2026-11-21.`);
  const y = +m[1];
  const mo = +m[2];
  const d = +m[3];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) throw badRequest(`${label} isn't a real date.`);
  return { y, m: mo, d };
}

function partsIn(ms: number, timeZone: string): { y: number; m: number; d: number } {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
  const get = (t: string) => Number(f.find((p) => p.type === t)?.value);
  return { y: get("year"), m: get("month"), d: get("day") };
}

// EXIF dates have no zone and were stored as server-local wall clock, so read them back the same way.
function calendarOf(o: Pick<ObjectRow, "kind" | "taken_at" | "last_modified">, timeZone: string) {
  const t = new Date(shownAt(o, timeZone));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

const pad = (n: number) => String(n).padStart(2, "0");

export type MemoryGroup = { year: number; yearsAgo: number; count: number; items: ReturnType<typeof photoJson>[] };

function memoryToday(date?: string) {
  return date ? parseDay(date, "The date") : partsIn(Date.now(), getSettings().timeZone);
}

export function memoryDate(date?: string): string {
  const t = memoryToday(date);
  return `${t.y}-${pad(t.m)}-${pad(t.d)}`;
}

export function memories(p: Principal, opts: { date?: string; perYear?: number } = {}): { date: string; groups: MemoryGroup[] } {
  const tz = getSettings().timeZone;
  const today = memoryToday(opts.date);
  const date = `${today.y}-${pad(today.m)}-${pad(today.d)}`;
  const scope = scopeWhere(p);
  if (!scope) return { date, groups: [] };
  // Leap and common years put the neighbouring days on different dates, so take both.
  const around = [
    ...new Set(
      [2023, 2024].flatMap((y) =>
        [-1, 0, 1].map((n) => {
          const t = new Date(Date.UTC(y, today.m - 1, today.d + n));
          return `${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
        }),
      ),
    ),
  ];
  const before = Date.UTC(today.y, 0, 1) + 86400_000;
  const rows = getDb()
    .prepare(
      `select * from objects where kind in ('image', 'video') and ${scope.sql}
       and (place_id is null or place_id not in (select id from places where hidden = 1))
       and ${WHEN} < ? and strftime('%m-%d', ${WHEN} / 1000, 'unixepoch') in (${around.map(() => "?").join(", ")})
       order by ${WHEN} desc limit 5000`,
    )
    .all(...scope.args, before, ...around) as ObjectRow[];
  const names = bucketNames();
  const perYear = Math.min(Math.max(opts.perYear ?? 60, 1), 200);
  const byYear = new Map<number, MemoryGroup>();
  for (const o of rows) {
    const c = calendarOf(o, tz);
    if (c.m !== today.m || c.d !== today.d || c.y >= today.y) continue;
    const g = byYear.get(c.y) ?? { year: c.y, yearsAgo: today.y - c.y, count: 0, items: [] };
    g.count++;
    if (g.items.length < perYear) g.items.push(photoJson(o, names));
    byYear.set(c.y, g);
  }
  for (const g of byYear.values()) g.items.reverse();
  return { date, groups: [...byYear.values()].sort((a, b) => b.year - a.year) };
}

function likeEscape(s: string) {
  return s.replace(/[\\%_]/g, (c) => "\\" + c);
}

export type PhotoSearch = { q?: string; from?: string; to?: string; camera?: string; bucketId?: number; folder?: string; kind?: string; offset?: number; limit?: number };

export function searchPhotos(p: Principal, f: PhotoSearch) {
  const empty = { items: [], total: 0, next: null as number | null, cameras: [] as string[] };
  const scope = scopeWhere(p);
  if (!scope) return empty;
  if (f.kind && f.kind !== "image" && f.kind !== "video") throw badRequest("Kind must be photos or videos.");
  if (f.folder && !f.bucketId) throw badRequest("Pick a storage before a folder.");
  const where = ["kind in ('image', 'video')", scope.sql];
  const args: (string | number)[] = [...scope.args];
  if (f.bucketId) (where.push("bucket_id = ?"), args.push(f.bucketId));
  const folder = f.folder?.replace(/^\/+/, "");
  if (folder) {
    const prefix = folder.endsWith("/") ? folder : folder + "/";
    where.push("key >= ? and key < ?");
    args.push(prefix, rangeEnd(prefix));
  }
  const facetWhere = where.join(" and ");
  const facetArgs = [...args];
  if (f.kind) (where.push("kind = ?"), args.push(f.kind));
  const terms = (f.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 8);
  for (const t of terms) (where.push("name like ? escape '\\'"), args.push(`%${likeEscape(t)}%`));
  const tz = installTimeZone();
  // Camera times are compared as wall clocks; everything else as a moment in this Drey's time zone.
  const bound = (wall: number, op: ">=" | "<") => {
    where.push(`(case when taken_at is not null and kind != 'video' then taken_at ${op} ? else ${WHEN} ${op} ? end)`);
    args.push(wall, momentOf(wall, tz));
  };
  let fromMs: number | null = null;
  if (f.from) {
    const d = parseDay(f.from, "The start date");
    fromMs = Date.UTC(d.y, d.m - 1, d.d);
    bound(fromMs, ">=");
  }
  if (f.to) {
    const d = parseDay(f.to, "The end date");
    const toMs = Date.UTC(d.y, d.m - 1, d.d + 1);
    if (fromMs != null && toMs <= fromMs) throw badRequest("The end date is before the start date.");
    bound(toMs, "<");
  }
  if (f.camera) (where.push(`${CAMERA} = ?`), args.push(f.camera.trim()));
  const sql = where.join(" and ");
  const limit = Math.min(Math.max(f.limit ?? 200, 1), 300);
  const offset = Math.max(f.offset ?? 0, 0);
  const d = getDb();
  const rows = d.prepare(`select * from objects where ${sql} order by ${WHEN} desc, key limit ? offset ?`).all(...args, limit, offset) as ObjectRow[];
  const total = (d.prepare(`select count(*) as n from objects where ${sql}`).get(...args) as { n: number }).n;
  const cameras = (
    d.prepare(`select distinct ${CAMERA} as c from objects where ${facetWhere} and camera is not null and camera != '' order by c collate nocase limit 100`).all(...facetArgs) as { c: string | null }[]
  )
    .map((r) => r.c)
    .filter((c): c is string => !!c);
  const names = bucketNames();
  return { items: rows.map((o) => photoJson(o, names)), total, next: offset + rows.length < total ? offset + rows.length : null, cameras };
}

export function cleanupFile(o: ObjectRow, names: Map<number, string>) {
  return {
    bucketId: o.bucket_id,
    bucketName: names.get(o.bucket_id) ?? "",
    key: o.key,
    name: o.name,
    size: o.size,
    kind: o.kind,
    lastModified: o.last_modified,
    archived: ARCHIVED.has(o.storage_class ?? ""),
    thumb: !!o.thumb && !["fail", "none"].includes(o.thumb),
  };
}

export function recoverableBuckets(): Record<number, boolean> {
  const out: Record<number, boolean> = {};
  for (const b of getDb().prepare("select id, versioning from buckets").all() as { id: number; versioning: string | null }[]) out[b.id] = b.versioning === "Enabled";
  return out;
}

export function duplicates(opts: { bucketId?: number; limit?: number } = {}) {
  const d = getDb();
  const bucketSql = opts.bucketId ? " and bucket_id = ?" : "";
  const bucketArgs = opts.bucketId ? [opts.bucketId] : [];
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 500);
  const keys = d
    .prepare(
      `select size, etag, count(*) as n from objects
       where etag is not null and etag != '' and size > 0${bucketSql}
       group by size, etag having count(*) > 1
       order by size * (count(*) - 1) desc limit ?`,
    )
    .all(...bucketArgs, limit) as { size: number; etag: string; n: number }[];
  const summary = d
    .prepare(
      `select count(*) as groups, coalesce(sum(size * (n - 1)), 0) as wasted, coalesce(sum(n - 1), 0) as extra from
       (select size, count(*) as n from objects where etag is not null and etag != '' and size > 0${bucketSql} group by size, etag having count(*) > 1)`,
    )
    .get(...bucketArgs) as { groups: number; wasted: number; extra: number };
  const names = bucketNames();
  const copies = d.prepare(`select * from objects where size = ? and etag = ?${bucketSql} order by last_modified asc, length(key) asc, key asc`);
  const groups = keys.map((k) => {
    const files = (copies.all(k.size, k.etag, ...bucketArgs) as ObjectRow[]).map((o) => cleanupFile(o, names));
    return { id: `${k.size}:${k.etag}`, size: k.size, count: files.length, wasted: k.size * (files.length - 1), files };
  });
  const read = storageRead(opts.bucketId);
  return { groups, totalGroups: summary.groups, wasted: summary.wasted, extraCopies: summary.extra, scanned: !!read.at && !read.running, recoverable: recoverableBuckets() };
}

export const LARGE_SIZES = [100, 250, 500, 1024, 5120].map((mb) => mb * 1024 ** 2);

export function largeFiles(opts: { min: number; bucketId?: number; limit?: number }) {
  if (!Number.isFinite(opts.min) || opts.min < 1024 ** 2) throw badRequest("Pick a size of at least 1 MB.");
  const d = getDb();
  const bucketSql = opts.bucketId ? " and bucket_id = ?" : "";
  const bucketArgs = opts.bucketId ? [opts.bucketId] : [];
  const limit = Math.min(Math.max(opts.limit ?? 300, 1), 500);
  const rows = d.prepare(`select * from objects where size >= ?${bucketSql} order by size desc, key limit ?`).all(opts.min, ...bucketArgs, limit) as ObjectRow[];
  const sum = d.prepare(`select count(*) as n, coalesce(sum(size), 0) as bytes from objects where size >= ?${bucketSql}`).get(opts.min, ...bucketArgs) as { n: number; bytes: number };
  const names = bucketNames();
  return { min: opts.min, files: rows.map((o) => cleanupFile(o, names)), total: sum.n, bytes: sum.bytes, recoverable: recoverableBuckets() };
}

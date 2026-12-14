import { getDb, now, tx } from "./db";
import type { Principal } from "./access";
import { scopeSql } from "./search";
import { badRequest, notFound } from "./errors";
import { validCoords } from "./exif";
import type { ObjectRow } from "./indexer";
import { distanceKm } from "./distance";
import { townName } from "./towns";

export const PLACE_RADIUS_KM = 1;
export const PLACE_NAME_MAX = 80;
const WHEN = "coalesce(o.taken_at, o.last_modified)";
const THUMB_OK = "(o.thumb is not null and o.thumb not in ('fail', 'none'))";

type PlaceRow = { id: number; lat: number; lon: number; members: number; name: string | null; hidden: number; created_at: number; updated_at: number | null };

export type PlaceSummary = {
  id: number;
  name: string;
  autoName: string;
  autoFrom: "town" | "folder" | "position";
  renamed: boolean;
  hidden: boolean;
  count: number;
  from: number;
  to: number;
  cover: { bucketId: number; key: string; name: string; thumb: boolean } | null;
};

export function setLocation(bucketId: number, key: string, lat: number, lon: number) {
  if (!validCoords(lat, lon)) return;
  getDb()
    .prepare("update objects set place_id = case when lat is ? and lon is ? then place_id else null end, lat = ?, lon = ? where bucket_id = ? and key = ?")
    .run(lat, lon, lat, lon, bucketId, key);
}

export function assignPlaces(batch = 2000): number {
  const d = getDb();
  const pending = d.prepare("select bucket_id, key, lat, lon from objects where lat is not null and place_id is null order by coalesce(taken_at, last_modified), key limit ?");
  let total = 0;
  for (;;) {
    const rows = pending.all(batch) as { bucket_id: number; key: string; lat: number; lon: number }[];
    if (!rows.length) return total;
    tx(() => {
      const places = d.prepare("select id, lat, lon, members from places").all() as Pick<PlaceRow, "id" | "lat" | "lon" | "members">[];
      const assign = d.prepare("update objects set place_id = ? where bucket_id = ? and key = ?");
      const create = d.prepare("insert into places (lat, lon, members, created_at) values (?, ?, 0, ?)");
      const touched = new Set<(typeof places)[number]>();
      for (const r of rows) {
        let best: (typeof places)[number] | null = null;
        let bestKm = PLACE_RADIUS_KM;
        for (const p of places) {
          if (Math.abs(p.lat - r.lat) > 0.02) continue;
          const km = distanceKm(p, r);
          if (km <= bestKm) (best = p), (bestKm = km);
        }
        if (!best) {
          const id = Number(create.run(r.lat, r.lon, now()).lastInsertRowid);
          best = { id, lat: r.lat, lon: r.lon, members: 0 };
          places.push(best);
        }
        best.lat = (best.lat * best.members + r.lat) / (best.members + 1);
        best.lon = (best.lon * best.members + r.lon) / (best.members + 1);
        best.members++;
        touched.add(best);
        assign.run(best.id, r.bucket_id, r.key);
      }
      const move = d.prepare("update places set lat = ?, lon = ?, members = ? where id = ?");
      for (const p of touched) move.run(p.lat, p.lon, p.members, p.id);
    });
    total += rows.length;
  }
}

const GENERIC = new Set([
  "dcim",
  "camera",
  "camera roll",
  "camera uploads",
  "photos",
  "pictures",
  "images",
  "img",
  "screenshots",
  "phone backup",
  "backup",
  "uploads",
  "upload",
  "misc",
  "new folder",
  "untitled folder",
  "whatsapp images",
]);

function isGeneric(name: string) {
  const n = name.trim().toLowerCase();
  if (!n || GENERIC.has(n)) return true;
  if (/^\d+$/.test(n) || /^\d{3}[a-z_]+$/i.test(n)) return true;
  return /^\d{4}[-_. ]\d{1,2}([-_. ]\d{1,2})?$/.test(n);
}

export function folderLabel(parent: string): string | null {
  const parts = parent.split("/").filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) if (!isGeneric(parts[i])) return parts[i];
  return null;
}

export function nameFromFolders(parents: { parent: string; n: number }[]): string | null {
  const counts = new Map<string, number>();
  for (const { parent, n } of parents) {
    const label = folderLabel(parent);
    if (label) counts.set(label, (counts.get(label) ?? 0) + n);
  }
  let best: string | null = null;
  let most = 0;
  for (const [label, n] of counts) if (n > most || (n === most && best !== null && label.localeCompare(best) < 0)) (best = label), (most = n);
  return best;
}

export function coordLabel(lat: number, lon: number): string {
  const f = (v: number, pos: string, neg: string) => `${Math.abs(v).toFixed(3)}° ${v >= 0 ? pos : neg}`;
  return `Near ${f(lat, "N", "S")}, ${f(lon, "E", "W")}`;
}

export function townOrFolder(town: string | null, folder: string | null, spot: { lat: number; lon: number }): Pick<PlaceSummary, "autoName" | "autoFrom"> {
  if (town) return { autoName: town, autoFrom: "town" };
  if (folder) return { autoName: folder, autoFrom: "folder" };
  return { autoName: coordLabel(spot.lat, spot.lon), autoFrom: "position" };
}

// Two places in one town would read the same, so each also carries its folder's name.
export function withFolder(town: string, folder: string | null): string {
  if (!folder || town.toLowerCase().includes(folder.toLowerCase())) return town;
  return `${town} · ${folder}`;
}

function scoped(p: Principal) {
  const s = scopeSql(p, "o.key");
  if (!s) return null;
  return { sql: s.sql.replace(/\bbucket_id\b/g, "o.bucket_id"), args: s.args };
}

export function listPlaces(p: Principal, opts: { hidden?: boolean } = {}): { places: PlaceSummary[]; hidden: number; located: number; reading: number; photos: number } {
  assignPlaces();
  const owner = p.type === "owner";
  const scope = scoped(p);
  if (!scope) return { places: [], hidden: 0, located: 0, reading: 0, photos: 0 };
  const d = getDb();
  const groups = d
    .prepare(
      `select o.place_id as id, count(*) as n, min(${WHEN}) as first, max(${WHEN}) as last from objects o
       where o.place_id is not null and o.kind in ('image', 'video') and ${scope.sql} group by o.place_id`,
    )
    .all(...scope.args) as { id: number; n: number; first: number; last: number }[];
  const reading = (
    d.prepare(`select count(*) as n from objects o where o.kind = 'image' and o.meta_state is null and o.storage_class not in ('GLACIER', 'DEEP_ARCHIVE') and ${scope.sql}`).get(...scope.args) as { n: number }
  ).n;
  const photos = (d.prepare(`select count(*) as n from objects o where o.kind in ('image', 'video') and ${scope.sql}`).get(...scope.args) as { n: number }).n;
  if (!groups.length) return { places: [], hidden: 0, located: 0, reading, photos };
  const rows = new Map((d.prepare("select * from places").all() as PlaceRow[]).map((r) => [r.id, r]));
  const folders = new Map<number, { parent: string; n: number }[]>();
  for (const f of d
    .prepare(`select o.place_id as id, o.parent, count(*) as n from objects o where o.place_id is not null and o.kind in ('image', 'video') and ${scope.sql} group by o.place_id, o.parent`)
    .all(...scope.args) as { id: number; parent: string; n: number }[]) {
    folders.set(f.id, [...(folders.get(f.id) ?? []), { parent: f.parent, n: f.n }]);
  }
  const covers = new Map<number, PlaceSummary["cover"]>();
  for (const c of d
    .prepare(
      `select id, bucket_id, key, name, ok from (
         select o.place_id as id, o.bucket_id, o.key, o.name, ${THUMB_OK} as ok,
           row_number() over (partition by o.place_id order by ${THUMB_OK} desc, ${WHEN} desc, o.key) as rn
         from objects o where o.place_id is not null and o.kind = 'image' and ${scope.sql}
       ) where rn = 1`,
    )
    .all(...scope.args) as { id: number; bucket_id: number; key: string; name: string; ok: number }[]) {
    covers.set(c.id, { bucketId: c.bucket_id, key: c.key, name: c.name, thumb: !!c.ok });
  }
  const autos = new Map<number, Pick<PlaceSummary, "autoName" | "autoFrom">>();
  const shared = new Map<string, number>();
  for (const g of groups) {
    const row = rows.get(g.id);
    if (!row) continue;
    const town = townName(row.lat, row.lon);
    const folder = nameFromFolders(folders.get(g.id) ?? []);
    autos.set(g.id, townOrFolder(town, folder, row));
    if (town) shared.set(town, (shared.get(town) ?? 0) + 1);
  }
  let hidden = 0;
  let located = 0;
  const places: PlaceSummary[] = [];
  for (const g of groups) {
    const row = rows.get(g.id);
    if (!row) continue;
    if (row.hidden) {
      if (owner) hidden++;
      if (!owner || !opts.hidden) continue;
    }
    located += g.n;
    const auto = autos.get(g.id)!;
    const autoName = auto.autoFrom === "town" && shared.get(auto.autoName)! > 1 ? withFolder(auto.autoName, nameFromFolders(folders.get(g.id) ?? [])) : auto.autoName;
    const renamed = owner && !!row.name;
    places.push({
      id: g.id,
      name: renamed ? row.name! : autoName,
      autoName,
      autoFrom: auto.autoFrom,
      renamed,
      hidden: !!row.hidden,
      count: g.n,
      from: g.first,
      to: g.last,
      cover: covers.get(g.id) ?? null,
    });
  }
  places.sort((a, b) => b.count - a.count || b.to - a.to || a.id - b.id);
  return { places, hidden, located, reading, photos };
}

export function getPlace(p: Principal, id: number): PlaceSummary {
  const found = listPlaces(p, { hidden: true }).places.find((x) => x.id === id);
  if (!found || (found.hidden && p.type !== "owner")) throw notFound("This place isn't here any more.");
  return found;
}

export type PhotoCursor = { before: number; bucket: number; key: string };

export function placePhotos(p: Principal, id: number, cursor: PhotoCursor | null = null, limit = 300) {
  const scope = scoped(p);
  if (!scope) return { rows: [] as ObjectRow[], next: null as PhotoCursor | null };
  const page = cursor
    ? { sql: `and (${WHEN} < ? or (${WHEN} = ? and (o.bucket_id > ? or (o.bucket_id = ? and o.key > ?))))`, args: [cursor.before, cursor.before, cursor.bucket, cursor.bucket, cursor.key] }
    : { sql: "", args: [] };
  const rows = getDb()
    .prepare(`select o.* from objects o where o.place_id = ? and o.kind in ('image', 'video') and ${scope.sql} ${page.sql} order by ${WHEN} desc, o.bucket_id, o.key limit ?`)
    .all(id, ...scope.args, ...page.args, limit) as ObjectRow[];
  const last = rows[rows.length - 1];
  return { rows, next: rows.length === limit ? { before: last.taken_at ?? last.last_modified, bucket: last.bucket_id, key: last.key } : null };
}

export function cleanPlaceName(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") throw badRequest("A place name must be text.");
  const name = v.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (!name) return null;
  if (name.length > PLACE_NAME_MAX) throw badRequest(`Keep the name to ${PLACE_NAME_MAX} characters or fewer.`);
  return name;
}

export function updatePlace(id: number, change: { name?: string | null; hidden?: boolean }) {
  const d = getDb();
  if (!d.prepare("select 1 from places where id = ?").get(id)) throw notFound("This place isn't here any more.");
  if (change.name !== undefined) d.prepare("update places set name = ?, updated_at = ? where id = ?").run(change.name, now(), id);
  if (change.hidden !== undefined) d.prepare("update places set hidden = ?, updated_at = ? where id = ?").run(change.hidden ? 1 : 0, now(), id);
}

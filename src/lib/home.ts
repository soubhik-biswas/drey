import { getDb, now } from "./db";
import { roleAt, sharesOf, type Principal } from "./access";
import { passkeyCount, type User } from "./auth";
import { estimate } from "./cost";
import { badRequest, notFound } from "./errors";
import { mailEnabled } from "./mail";
import { nameOf } from "./paths";
import { scopeWhere } from "./photo-tools";
import { placeOf } from "./storage-classes";

export const HOME_TILES = ["cover", "actions", "continue", "pinned", "memory", "suggestion", "storage"] as const;
export type HomeTile = (typeof HOME_TILES)[number];
export type HomeLayout = { order: HomeTile[]; hidden: HomeTile[]; custom: boolean };

const DAY = 86400_000;
const ENDING_WINDOW = 7 * DAY;
const DUPLICATES_SNOOZE = 30 * DAY;
const MAX_DISMISSED = 200;

type LayoutRow = { user_id: number; tiles: string; hidden: string; dismissed: string; updated_at: number };

export function tilesFor(user: User): HomeTile[] {
  return user.role === "owner" ? [...HOME_TILES] : HOME_TILES.filter((t) => t !== "storage");
}

function row(userId: number): LayoutRow | undefined {
  return getDb().prepare("select * from home_layouts where user_id = ?").get(userId) as LayoutRow | undefined;
}

function parseList(text: string | undefined): string[] {
  try {
    const v = JSON.parse(text ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function parseDismissed(text: string | undefined): Record<string, number> {
  try {
    const v = JSON.parse(text ?? "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter(([, until]) => typeof until === "number")) as Record<string, number>;
  } catch {
    return {};
  }
}

// These two opened Home before they could be moved, so a layout saved back then keeps them on top.
const ON_TOP: HomeTile[] = ["cover", "actions"];

// Anything else a saved layout doesn't mention shows up at the end instead of staying invisible.
function complete(allowed: HomeTile[], order: string[], hidden: string[]): { order: HomeTile[]; hidden: HomeTile[] } {
  const known = (t: string): t is HomeTile => (allowed as string[]).includes(t);
  const seen = [...new Set(order.filter(known))];
  const missing = allowed.filter((t) => !seen.includes(t));
  return {
    order: [...missing.filter((t) => ON_TOP.includes(t)), ...seen, ...missing.filter((t) => !ON_TOP.includes(t))],
    hidden: [...new Set(hidden.filter(known))],
  };
}

export function getHomeLayout(user: User): HomeLayout {
  const r = row(user.id);
  const allowed = tilesFor(user);
  const order = parseList(r?.tiles);
  const hidden = parseList(r?.hidden);
  if (!order.length && !hidden.length) return { order: allowed, hidden: [], custom: false };
  return { ...complete(allowed, order, hidden), custom: true };
}

function tileList(raw: unknown, label: string, allowed: HomeTile[]): HomeTile[] {
  if (!Array.isArray(raw) || raw.length > HOME_TILES.length * 2) throw badRequest(`Send the ${label} as a list of tiles.`);
  for (const t of raw) if (typeof t !== "string" || !(allowed as string[]).includes(t)) throw badRequest("One of those tiles isn't on Home.");
  if (new Set(raw).size !== raw.length) throw badRequest("Each tile can only appear once.");
  return raw as HomeTile[];
}

export function saveHomeLayout(user: User, input: { order?: unknown; hidden?: unknown }): HomeLayout {
  const allowed = tilesFor(user);
  const current = getHomeLayout(user);
  const order = input.order === undefined ? current.order : tileList(input.order, "order", allowed);
  const hidden = input.hidden === undefined ? current.hidden : tileList(input.hidden, "hidden tiles", allowed);
  const next = complete(allowed, order, hidden);
  getDb()
    .prepare(
      `insert into home_layouts (user_id, tiles, hidden, dismissed, updated_at) values (?, ?, ?, '{}', ?)
       on conflict(user_id) do update set tiles = excluded.tiles, hidden = excluded.hidden, updated_at = excluded.updated_at`,
    )
    .run(user.id, JSON.stringify(next.order), JSON.stringify(next.hidden), now());
  return { ...next, custom: true };
}

export function resetHomeLayout(user: User): HomeLayout {
  const r = row(user.id);
  // Keep "Not now" answers, so resetting the tiles doesn't bring back dismissed suggestions.
  if (r) getDb().prepare("update home_layouts set tiles = '[]', hidden = '[]', updated_at = ? where user_id = ?").run(now(), user.id);
  return { order: tilesFor(user), hidden: [], custom: false };
}

export type Suggestion =
  | {
      id: string;
      kind: "share-ending";
      shareId: number;
      shareKind: "user" | "link";
      who: string | null;
      bucketId: number;
      bucketName: string;
      target: string;
      targetType: "bucket" | "folder" | "file";
      targetName: string;
      endsAt: number;
      until: number;
    }
  | {
      id: string;
      kind: "access-ending";
      shareId: number;
      bucketId: number;
      bucketName: string;
      target: string;
      targetType: "bucket" | "folder" | "file";
      targetName: string;
      endsAt: number;
      until: number;
    }
  | { id: string; kind: "duplicates"; extraCopies: number; wasted: number; until: number };

type EndingRow = {
  id: number;
  kind: "user" | "link";
  bucket_id: number;
  bucket_name: string;
  target: string;
  target_type: "bucket" | "folder" | "file";
  ends_at: number;
  user_name: string | null;
  invite_email: string | null;
};

const targetName = (bucketName: string, target: string) => (target ? nameOf(target) : bucketName);

function ownerCandidates(skip?: (id: string) => boolean): Suggestion[] {
  const at = now();
  const ending = getDb()
    .prepare(
      `select s.id, s.kind, s.bucket_id, b.name as bucket_name, s.target, s.target_type, s.ends_at, u.name as user_name, s.invite_email
       from shares s join buckets b on b.id = s.bucket_id left join users u on u.id = s.user_id
       where s.stopped_at is null and s.paused_at is null and s.ends_at > ? and s.ends_at <= ?
       order by s.ends_at, s.id limit 20`,
    )
    .all(at, at + ENDING_WINDOW) as EndingRow[];
  const out: Suggestion[] = ending.map((s) => ({
    id: `share-ending:${s.id}:${s.ends_at}`,
    kind: "share-ending",
    shareId: s.id,
    shareKind: s.kind,
    who: s.kind === "user" ? (s.user_name ?? s.invite_email) : null,
    bucketId: s.bucket_id,
    bucketName: s.bucket_name,
    target: s.target,
    targetType: s.target_type,
    targetName: targetName(s.bucket_name, s.target),
    endsAt: s.ends_at,
    until: s.ends_at,
  }));
  // Counting copies scans every file, so skip it when an earlier suggestion wins or it was put off.
  if (skip && (skip("duplicates") || out.some((c) => !skip(c.id)))) return out;
  const dup = getDb()
    .prepare(
      `select coalesce(sum(size * (n - 1)), 0) as wasted, coalesce(sum(n - 1), 0) as extra from
       (select size, count(*) as n from objects where etag is not null and etag != '' and size > 0 group by size, etag having count(*) > 1)`,
    )
    .get() as { wasted: number; extra: number };
  if (dup.extra > 0) out.push({ id: "duplicates", kind: "duplicates", extraCopies: dup.extra, wasted: dup.wasted, until: at + DUPLICATES_SNOOZE });
  return out;
}

function guestCandidates(p: Principal): Suggestion[] {
  const at = now();
  const names = new Map((getDb().prepare("select id, name from buckets").all() as { id: number; name: string }[]).map((b) => [b.id, b.name]));
  return sharesOf(p)
    .filter((s) => s.kind === "user" && !s.stopped_at && s.ends_at > at && s.ends_at <= at + ENDING_WINDOW && names.has(s.bucket_id))
    .sort((a, b) => a.ends_at - b.ends_at || a.id - b.id)
    .map((s) => ({
      id: `access-ending:${s.id}:${s.ends_at}`,
      kind: "access-ending" as const,
      shareId: s.id,
      bucketId: s.bucket_id,
      bucketName: names.get(s.bucket_id)!,
      target: s.target,
      targetType: s.target_type,
      targetName: targetName(names.get(s.bucket_id)!, s.target),
      endsAt: s.ends_at,
      until: s.ends_at,
    }));
}

function candidates(p: Principal, user: User, skip?: (id: string) => boolean): Suggestion[] {
  return user.role === "owner" ? ownerCandidates(skip) : guestCandidates(p);
}

export function currentSuggestion(p: Principal, user: User): Suggestion | null {
  const dismissed = parseDismissed(row(user.id)?.dismissed);
  const at = now();
  const skip = (id: string) => dismissed[id] > at;
  return candidates(p, user, skip).find((c) => !skip(c.id)) ?? null;
}

export function dismissSuggestion(p: Principal, user: User, rawId: unknown): Suggestion | null {
  const id = typeof rawId === "string" ? rawId : "";
  if (!id || id.length > 200) throw badRequest("Pick a suggestion to put off.");
  const found = candidates(p, user).find((c) => c.id === id);
  if (!found) throw notFound("That suggestion isn't there any more.");
  const r = row(user.id);
  const at = now();
  const kept = Object.entries(parseDismissed(r?.dismissed))
    .filter(([, until]) => until > at)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_DISMISSED - 1);
  putOff(user, [...kept, [id, found.until]]);
  return currentSuggestion(p, user);
}

function putOff(user: User, entries: [string, number][]) {
  getDb()
    .prepare(
      `insert into home_layouts (user_id, tiles, hidden, dismissed, updated_at) values (?, '[]', '[]', ?, ?)
       on conflict(user_id) do update set dismissed = excluded.dismissed`,
    )
    .run(user.id, JSON.stringify(Object.fromEntries(entries)), now());
}

const START_HIDDEN = "getting-started";
export type StartStep = { id: "passkey" | "email" | "deleted" | "invite" | "album"; done: boolean };

export function gettingStarted(user: User): StartStep[] | null {
  if (user.role !== "owner" || parseDismissed(row(user.id)?.dismissed)[START_HIDDEN] > now()) return null;
  const has = (sql: string, ...args: number[]) => !!getDb().prepare(sql).get(...args);
  // Cloudflare R2 can't keep deleted files, so only Amazon buckets are asked to.
  const r2Only = has("select 1 from buckets limit 1") && !has("select 1 from buckets where endpoint is null limit 1");
  const steps: StartStep[] = [
    { id: "passkey", done: passkeyCount(user.id) > 0 },
    { id: "email", done: mailEnabled() },
    ...(r2Only
      ? []
      : [{ id: "deleted" as const, done: has("select 1 from buckets limit 1") && !has("select 1 from buckets where endpoint is null and coalesce(versioning, '') != 'Enabled' limit 1") }]),
    { id: "invite", done: has("select 1 from users where id != ? limit 1", user.id) },
    { id: "album", done: has("select 1 from albums limit 1") },
  ];
  return steps.every((s) => s.done) ? null : steps;
}

export function hideGettingStarted(user: User) {
  const at = now();
  const kept = Object.entries(parseDismissed(row(user.id)?.dismissed)).filter(([id, until]) => until > at && id !== START_HIDDEN);
  putOff(user, [...kept, [START_HIDDEN, at + 20 * 365 * DAY]]);
}

export type StorageGlance = { bytes: number; ready: number; archive: number; freeze: number; other: number; usd: number; storages: number };

export function storageGlance(): StorageGlance {
  const rows = getDb().prepare("select storage_class, coalesce(sum(size), 0) as bytes from objects group by storage_class").all() as {
    storage_class: string | null;
    bytes: number;
  }[];
  const out: StorageGlance = { bytes: 0, ready: 0, archive: 0, freeze: 0, other: 0, usd: estimate().usd, storages: 0 };
  for (const r of rows) {
    out.bytes += r.bytes;
    out[placeOf(r.storage_class)] += r.bytes;
  }
  out.storages = (getDb().prepare("select count(*) as n from buckets").get() as { n: number }).n;
  return out;
}

const COVER_PICTURES = 4;
const ALBUMS_TRIED = 12;
const ALBUM_ROWS = 20_000;
const FOLDERS_TRIED = 60;
const MEDIA = "kind in ('image', 'video')";
const HAS_PREVIEW = "thumb is not null and thumb not in ('fail', 'none')";

type CoverPicture = { bucketId: number; key: string };
type CoverRow = { bucket_id: number; key: string };
type CoverCount = { photos: number; videos: number; at: number; pictures: CoverPicture[] };
export type HomeCover =
  | ({ kind: "album"; albumId: number; name: string } & CoverCount)
  | ({ kind: "folder"; bucketId: number; bucketName: string; prefix: string; name: string } & CoverCount);

type AlbumPick = { id: number; name: string; cover_bucket_id: number | null; cover_key: string | null; created_at: number };
type MediaRow = { bucket_id: number; key: string; kind: string; preview: number };
type AlbumFacts = { photos: number; videos: number; pictures: CoverPicture[] };

const ALBUM_MEDIA = `from album_items ai join objects o on o.bucket_id = ai.bucket_id and o.key = ai.key where ai.album_id = ? and ${MEDIA}`;
const sameFile = (a: { bucket_id: number; key: string }, b: { bucket_id: number; key: string }) => a.bucket_id === b.bucket_id && a.key === b.key;

// The owner can open every file, so the counting and the picking stay in the database.
function ownerAlbumFacts(a: AlbumPick): AlbumFacts | null {
  const d = getDb();
  const first = d.prepare(`select ai.bucket_id, ai.key ${ALBUM_MEDIA} and ${HAS_PREVIEW} order by ai.position, ai.id limit ?`).all(a.id, COVER_PICTURES) as CoverRow[];
  if (!first.length) return null;
  const chosen =
    a.cover_bucket_id !== null && a.cover_key !== null
      ? (d.prepare(`select ai.bucket_id, ai.key ${ALBUM_MEDIA} and ${HAS_PREVIEW} and ai.bucket_id = ? and ai.key = ?`).get(a.id, a.cover_bucket_id, a.cover_key) as CoverRow | undefined)
      : undefined;
  const count = d.prepare(`select coalesce(sum(kind = 'image'), 0) as photos, coalesce(sum(kind = 'video'), 0) as videos ${ALBUM_MEDIA}`).get(a.id) as { photos: number; videos: number };
  const rows = chosen ? [chosen, ...first.filter((r) => !sameFile(r, chosen))] : first;
  return { ...count, pictures: rows.slice(0, COVER_PICTURES).map((r) => ({ bucketId: r.bucket_id, key: r.key })) };
}

// Anyone else is asked about file by file, because a share can end while the album keeps the file.
function guestAlbumFacts(p: Principal, a: AlbumPick): AlbumFacts | null {
  const media = getDb().prepare(`select ai.bucket_id, ai.key, kind, (${HAS_PREVIEW}) as preview ${ALBUM_MEDIA} order by ai.position, ai.id limit ?`);
  const rows = (media.all(a.id, ALBUM_ROWS) as MediaRow[]).filter((r) => roleAt(p, r.bucket_id, r.key) !== null);
  const shown = rows.filter((r) => r.preview);
  if (!shown.length) return null;
  const chosen = shown.find((r) => r.bucket_id === a.cover_bucket_id && r.key === a.cover_key);
  const pictures = (chosen ? [chosen, ...shown.filter((r) => r !== chosen)] : shown).slice(0, COVER_PICTURES);
  return {
    photos: rows.filter((r) => r.kind === "image").length,
    videos: rows.filter((r) => r.kind === "video").length,
    pictures: pictures.map((r) => ({ bucketId: r.bucket_id, key: r.key })),
  };
}

function albumCover(p: Principal, user: User): HomeCover | null {
  const albums = getDb()
    .prepare("select id, name, cover_bucket_id, cover_key, created_at from albums where user_id = ? and hidden_at is null order by created_at desc, id desc limit ?")
    .all(user.id, ALBUMS_TRIED) as AlbumPick[];
  for (const a of albums) {
    const facts = p.type === "owner" ? ownerAlbumFacts(a) : guestAlbumFacts(p, a);
    if (facts) return { kind: "album", albumId: a.id, name: a.name, at: a.created_at, ...facts };
  }
  return null;
}

function folderCover(p: Principal): HomeCover | null {
  const scope = scopeWhere(p);
  if (!scope) return null;
  const d = getDb();
  const newest = d
    .prepare(`select bucket_id, parent, last_modified from objects where kind = 'image' and ${HAS_PREVIEW} and ${scope.sql} order by last_modified desc limit ?`)
    .all(...scope.args, FOLDERS_TRIED) as { bucket_id: number; parent: string; last_modified: number }[];
  // A file shared by itself does not open the folder it sits in, so that folder is passed over.
  const found = newest.find((r) => roleAt(p, r.bucket_id, r.parent) !== null);
  if (!found) return null;
  const bucket = d.prepare("select name from buckets where id = ?").get(found.bucket_id) as { name: string } | undefined;
  if (!bucket) return null;
  // The folder's files are read once; the count and the newest few both come from that one reading.
  const rows = d
    .prepare(
      `with media as materialized (
         select key, kind, last_modified, (${HAS_PREVIEW}) as preview from objects where bucket_id = ? and parent = ? and ${MEDIA}
       )
       select null as key, 0 as at, coalesce(sum(kind = 'image'), 0) as photos, coalesce(sum(kind = 'video'), 0) as videos from media
       union all
       select * from (select key, last_modified, 0, 0 from media where preview order by last_modified desc, key limit ?)`,
    )
    .all(found.bucket_id, found.parent, COVER_PICTURES) as { key: string | null; at: number; photos: number; videos: number }[];
  const count = rows.find((r) => r.key === null) ?? { photos: 0, videos: 0 };
  const newestFirst = rows.flatMap((r) => (r.key === null ? [] : [{ key: r.key, at: r.at }])).sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : 1));
  return {
    kind: "folder",
    bucketId: found.bucket_id,
    bucketName: bucket.name,
    prefix: found.parent,
    name: found.parent ? nameOf(found.parent) : bucket.name,
    photos: count.photos,
    videos: count.videos,
    at: found.last_modified,
    pictures: newestFirst.map((r) => ({ bucketId: found.bucket_id, key: r.key })),
  };
}

// What Home opens on: the newest album with photos, or else the folder photos were last added to.
export function homeCover(p: Principal, user: User): HomeCover | null {
  return albumCover(p, user) ?? folderCover(p);
}

export function homeData(p: Principal, user: User) {
  return {
    layout: getHomeLayout(user),
    tiles: tilesFor(user),
    suggestion: currentSuggestion(p, user),
    storage: user.role === "owner" ? storageGlance() : null,
    started: gettingStarted(user),
    cover: homeCover(p, user),
    can: { share: user.role === "owner" },
  };
}

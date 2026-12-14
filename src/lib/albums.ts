import { getDb, now, tx } from "./db";
import { hashPassword, randomToken, sha256, sign, unsign, verifyPassword } from "./crypto";
import { badRequest, forbidden, HttpError, notFound, unauthorized } from "./errors";
import { principalForUser, roleAt, type Principal } from "./access";
import { getUser, type User } from "./auth";
import { isScanning, rangeEnd } from "./indexer";
import { validateEndsAt } from "./shares";
import { FILES_GONE } from "./share-target";
import { shownAt } from "./wall-clock";

export const ALBUM_NAME_MAX = 120;
export const ALBUM_ITEMS_MAX = 20_000;
const ADD_BATCH_MAX = 2_000;
const ARCHIVED = new Set(["GLACIER", "DEEP_ARCHIVE"]);

export type AlbumRow = {
  id: number;
  user_id: number;
  name: string;
  cover_bucket_id: number | null;
  cover_key: string | null;
  created_at: number;
  updated_at: number;
  hidden_at: number | null;
  add_bucket_id: number | null;
  add_prefix: string | null;
  adding_off_at: number | null;
};

export type AlbumLinkRow = {
  id: number;
  album_id: number;
  token: string;
  password_hash: string | null;
  allow_download: number;
  ends_at: number;
  paused_at: number | null;
  stopped_at: number | null;
  opens: number;
  last_used_at: number | null;
  created_by: number;
  created_at: number;
  allow_add: number;
};

type ItemJoin = {
  id: number;
  bucket_id: number;
  key: string;
  position: number;
  added_at: number;
  added_by: number | null;
  added_by_name: string | null;
  contributor_id: number | null;
  contributor_name: string | null;
  bucket_name: string;
  scan_state: string;
  name: string | null;
  kind: string | null;
  thumb: string | null;
  storage_class: string | null;
  size: number | null;
  taken_at: number | null;
  last_modified: number | null;
};

export type AlbumItem = {
  id: number;
  bucketId: number;
  bucketName: string;
  key: string;
  name: string;
  kind: "image" | "video";
  at: number;
  thumb: boolean;
  archived: boolean;
  size: number;
  addedAt: number;
  addedBy: string | null;
  contributorId: number | null;
};

export function validateAlbumName(raw: unknown): string {
  const name = (typeof raw === "string" ? raw : "").replace(/\s+/g, " ").trim();
  if (!name) throw badRequest("Give the album a name.");
  if (name.length > ALBUM_NAME_MAX) throw badRequest(`Keep the name under ${ALBUM_NAME_MAX} characters.`);
  return name;
}

export function albumRow(id: number): AlbumRow | null {
  return (getDb().prepare("select * from albums where id = ?").get(id) as AlbumRow | undefined) ?? null;
}

export function albumFor(user: User, id: number): AlbumRow {
  const a = Number.isInteger(id) && id > 0 ? albumRow(id) : null;
  if (!a || a.user_id !== user.id) throw notFound("That album doesn't exist.");
  return a;
}

function touch(albumId: number) {
  getDb().prepare("update albums set updated_at = ? where id = ?").run(now(), albumId);
}

// Only a finished scan proves a file is gone; a running or failed one may have left the index partial.
function indexSettled(bucketId: number, state: string) {
  return state === "done" && !isScanning(bucketId);
}

export function visibleItems(albumId: number, viewer: Principal): AlbumItem[] {
  const d = getDb();
  const rows = d
    .prepare(
      `select ai.id, ai.bucket_id, ai.key, ai.position, ai.added_at, ai.added_by, u.name as added_by_name, ai.contributor_id, c.name as contributor_name, b.name as bucket_name, b.scan_state,
              o.name, o.kind, o.thumb, o.storage_class, o.size, o.taken_at, o.last_modified
       from album_items ai join buckets b on b.id = ai.bucket_id
       left join objects o on o.bucket_id = ai.bucket_id and o.key = ai.key
       left join users u on u.id = ai.added_by
       left join album_contributors c on c.id = ai.contributor_id
       where ai.album_id = ? order by ai.position, ai.id`,
    )
    .all(albumId) as ItemJoin[];
  const gone: number[] = [];
  const out: AlbumItem[] = [];
  for (const r of rows) {
    if (r.name === null) {
      if (indexSettled(r.bucket_id, r.scan_state)) gone.push(r.id);
      continue;
    }
    if (r.kind !== "image" && r.kind !== "video") continue;
    if (viewer.type !== "owner" && !roleAt(viewer, r.bucket_id, r.key)) continue;
    out.push({
      id: r.id,
      bucketId: r.bucket_id,
      bucketName: r.bucket_name,
      key: r.key,
      name: r.name,
      kind: r.kind,
      at: shownAt({ kind: r.kind, taken_at: r.taken_at, last_modified: r.last_modified ?? r.added_at }),
      thumb: !!r.thumb && r.thumb !== "fail" && r.thumb !== "none",
      archived: ARCHIVED.has(r.storage_class ?? ""),
      size: r.size ?? 0,
      addedAt: r.added_at,
      addedBy: r.contributor_name ?? r.added_by_name,
      contributorId: r.contributor_id,
    });
  }
  if (gone.length) {
    const del = d.prepare("delete from album_items where id = ?");
    tx(() => gone.forEach((id) => del.run(id)));
  }
  return out;
}

function coverOf(a: AlbumRow, items: AlbumItem[]): AlbumItem | null {
  return items.find((i) => i.bucketId === a.cover_bucket_id && i.key === a.cover_key) ?? items[0] ?? null;
}

export function linkState(l: AlbumLinkRow, at = now()): "active" | "paused" | "ended" | "stopped" {
  if (l.stopped_at) return "stopped";
  if (l.ends_at <= at) return "ended";
  if (l.paused_at) return "paused";
  return "active";
}

export function publicLink(l: AlbumLinkRow, origin: string) {
  return {
    id: l.id,
    url: `${origin}/a/${l.token}`,
    state: linkState(l),
    endsAt: l.ends_at,
    hasPassword: !!l.password_hash,
    allowDownload: !!l.allow_download,
    paused: !!l.paused_at,
    allowAdd: !!l.allow_add,
    opens: l.opens,
    lastUsedAt: l.last_used_at,
    createdAt: l.created_at,
  };
}

function linksOf(albumId: number): AlbumLinkRow[] {
  return getDb().prepare("select * from album_links where album_id = ? and stopped_at is null order by created_at desc").all(albumId) as AlbumLinkRow[];
}

export function albumSummary(a: AlbumRow, items: AlbumItem[], origin: string) {
  const cover = coverOf(a, items);
  const previews = cover ? [cover, ...items.filter((i) => i.id !== cover.id).slice(0, 2)] : [];
  const times = items.map((i) => i.at);
  const links = linksOf(a.id).map((l) => publicLink(l, origin));
  return {
    id: a.id,
    name: a.name,
    count: items.length,
    photos: items.filter((i) => i.kind === "image").length,
    videos: items.filter((i) => i.kind === "video").length,
    cover,
    previews,
    from: times.length ? Math.min(...times) : null,
    to: times.length ? Math.max(...times) : null,
    createdAt: a.created_at,
    updatedAt: a.updated_at,
    sharedLinks: links.filter((l) => l.state === "active").length,
    sharedPeople: (getDb().prepare("select count(*) as n from album_people where album_id = ?").get(a.id) as { n: number }).n,
    hidden: !!a.hidden_at,
  };
}

export function listAlbums(user: User, viewer: Principal, origin: string, contains?: { bucketId: number; key: string }) {
  const rows = getDb().prepare("select * from albums where user_id = ? order by updated_at desc, id desc").all(user.id) as AlbumRow[];
  const has = contains ? getDb().prepare("select 1 from album_items where album_id = ? and bucket_id = ? and key = ?") : null;
  return rows.map((a) => ({
    ...albumSummary(a, visibleItems(a.id, viewer), origin),
    ...(has && contains ? { contains: !!has.get(a.id, contains.bucketId, contains.key) } : {}),
  }));
}

export function albumDetail(user: User, viewer: Principal, id: number, origin: string) {
  const a = albumFor(user, id);
  const items = visibleItems(a.id, viewer);
  return {
    album: albumSummary(a, items, origin),
    items,
    links: viewer.type === "owner" ? linksOf(a.id).map((l) => publicLink(l, origin)) : [],
    canShare: viewer.type === "owner",
  };
}

export function createAlbum(user: User, rawName: unknown): AlbumRow {
  const name = validateAlbumName(rawName);
  const at = now();
  const r = getDb().prepare("insert into albums (user_id, name, created_at, updated_at) values (?, ?, ?, ?)").run(user.id, name, at, at);
  return albumRow(Number(r.lastInsertRowid))!;
}

export function renameAlbum(user: User, id: number, rawName: unknown): AlbumRow {
  const a = albumFor(user, id);
  getDb().prepare("update albums set name = ?, updated_at = ? where id = ?").run(validateAlbumName(rawName), now(), a.id);
  return albumRow(a.id)!;
}

export function setHidden(user: User, id: number, hidden: unknown) {
  const a = albumFor(user, id);
  if (typeof hidden !== "boolean") throw badRequest("Say whether to hide the album.");
  getDb().prepare("update albums set hidden_at = ? where id = ?").run(hidden ? now() : null, a.id);
}

export function deleteAlbum(user: User, id: number) {
  const a = albumFor(user, id);
  getDb().prepare("delete from albums where id = ?").run(a.id);
  return a;
}

export type ItemRef = { bucketId: number; key: string };

export function parseItemRefs(raw: unknown): ItemRef[] {
  if (!Array.isArray(raw) || !raw.length) throw badRequest("Pick some photos or videos to add.");
  if (raw.length > ADD_BATCH_MAX) throw badRequest(`Add up to ${ADD_BATCH_MAX.toLocaleString("en-GB")} at a time.`);
  return raw.map((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const bucketId = Number(o.bucket ?? o.bucketId);
    const key = typeof o.key === "string" ? o.key : "";
    if (!Number.isInteger(bucketId) || bucketId < 1 || !key || key.endsWith("/")) throw badRequest("Each item needs a storage and a file path.");
    return { bucketId, key };
  });
}

export function addItems(user: User, viewer: Principal, id: number, refs: ItemRef[]) {
  const a = albumFor(user, id);
  const d = getDb();
  const kindOf = d.prepare("select kind from objects where bucket_id = ? and key = ?");
  const exists = d.prepare("select 1 from album_items where album_id = ? and bucket_id = ? and key = ?");
  const total = (d.prepare("select count(*) as n from album_items where album_id = ?").get(a.id) as { n: number }).n;
  const accepted: ItemRef[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const ref of refs) {
    const id2 = `${ref.bucketId}\0${ref.key}`;
    if (seen.has(id2)) continue;
    seen.add(id2);
    if (viewer.type !== "owner" && !roleAt(viewer, ref.bucketId, ref.key)) throw forbidden("You don't have access to one of these files.");
    const row = kindOf.get(ref.bucketId, ref.key) as { kind: string } | undefined;
    if (!row) throw notFound(FILES_GONE);
    if (row.kind !== "image" && row.kind !== "video") {
      skipped++;
      continue;
    }
    if (exists.get(a.id, ref.bucketId, ref.key)) {
      skipped++;
      continue;
    }
    accepted.push(ref);
  }
  if (total + accepted.length > ALBUM_ITEMS_MAX) throw badRequest(`An album holds up to ${ALBUM_ITEMS_MAX.toLocaleString("en-GB")} photos and videos.`);
  tx(() => {
    const max = (d.prepare("select coalesce(max(position), 0) as p from album_items where album_id = ?").get(a.id) as { p: number }).p;
    const ins = d.prepare("insert into album_items (album_id, bucket_id, key, position, added_by, added_at) values (?, ?, ?, ?, ?, ?)");
    accepted.forEach((r, n) => ins.run(a.id, r.bucketId, r.key, max + n + 1, user.id, now()));
    if (accepted.length) touch(a.id);
  });
  return { album: a, added: accepted.length, skipped };
}

function idList(raw: unknown): number[] {
  if (!Array.isArray(raw)) throw badRequest("Expected a list of album items.");
  return raw.map(Number).filter((n) => Number.isInteger(n) && n > 0);
}

export function removeItems(user: User, id: number, rawIds: unknown) {
  const a = albumFor(user, id);
  const ids = idList(rawIds);
  if (!ids.length) throw badRequest("Pick something to remove.");
  const d = getDb();
  let removed = 0;
  tx(() => {
    const del = d.prepare("delete from album_items where album_id = ? and id = ?");
    for (const i of ids) removed += Number(del.run(a.id, i).changes);
    if (removed) touch(a.id);
  });
  return { album: a, removed };
}

export function reorderItems(user: User, id: number, rawIds: unknown) {
  const a = albumFor(user, id);
  const ids = idList(rawIds);
  const d = getDb();
  const current = (d.prepare("select id from album_items where album_id = ? order by position, id").all(a.id) as { id: number }[]).map((r) => r.id);
  const known = new Set(current);
  const front = [...new Set(ids.filter((i) => known.has(i)))];
  const placed = new Set(front);
  const order = [...front, ...current.filter((i) => !placed.has(i))];
  tx(() => {
    const set = d.prepare("update album_items set position = ? where id = ?");
    order.forEach((i, n) => set.run(n + 1, i));
    touch(a.id);
  });
  return { album: a, order };
}

export function setCover(user: User, id: number, itemId: unknown) {
  const a = albumFor(user, id);
  const d = getDb();
  if (itemId === null) {
    d.prepare("update albums set cover_bucket_id = null, cover_key = null, updated_at = ? where id = ?").run(now(), a.id);
    return;
  }
  const item = d.prepare("select bucket_id, key from album_items where album_id = ? and id = ?").get(a.id, Number(itemId)) as { bucket_id: number; key: string } | undefined;
  if (!item) throw notFound("That photo isn't in this album.");
  d.prepare("update albums set cover_bucket_id = ?, cover_key = ?, updated_at = ? where id = ?").run(item.bucket_id, item.key, now(), a.id);
}

// Album items point at paths, so a move or rename inside Drey carries them along.
export function albumsFollowMove(bucketId: number, from: string, to: string) {
  const d = getDb();
  const folder = from.endsWith("/");
  // Paths are rewritten here, not with SQL substr, which counts characters where JS counts UTF-16 units.
  const swap = (key: string) => to + key.slice(from.length);
  tx(() => {
    const rows = (folder
      ? d.prepare("select id, key from album_items where bucket_id = ? and key >= ? and key < ?").all(bucketId, from, rangeEnd(from))
      : d.prepare("select id, key from album_items where bucket_id = ? and key = ?").all(bucketId, from)) as { id: number; key: string }[];
    const move = d.prepare("update or ignore album_items set key = ? where id = ?");
    const drop = d.prepare("delete from album_items where id = ? and key = ?");
    for (const r of rows) {
      if (!Number(move.run(swap(r.key), r.id).changes)) drop.run(r.id, r.key);
    }
    const covers = (folder
      ? d.prepare("select id, cover_key as key from albums where cover_bucket_id = ? and cover_key >= ? and cover_key < ?").all(bucketId, from, rangeEnd(from))
      : d.prepare("select id, cover_key as key from albums where cover_bucket_id = ? and cover_key = ?").all(bucketId, from)) as { id: number; key: string }[];
    const cover = d.prepare("update albums set cover_key = ? where id = ?");
    for (const c of covers) cover.run(swap(c.key), c.id);
    const targets = (folder
      ? d.prepare("select id, add_prefix as key from albums where add_bucket_id = ? and add_prefix >= ? and add_prefix < ?").all(bucketId, from, rangeEnd(from))
      : []) as { id: number; key: string }[];
    const target = d.prepare("update albums set add_prefix = ? where id = ?");
    for (const t of targets) target.run(swap(t.key), t.id);
  });
}

export function albumsDropKeys(bucketId: number, keys: string[]) {
  const d = getDb();
  tx(() => {
    for (const k of keys) {
      if (k.endsWith("/")) d.prepare("delete from album_items where bucket_id = ? and key >= ? and key < ?").run(bucketId, k, rangeEnd(k));
      else d.prepare("delete from album_items where bucket_id = ? and key = ?").run(bucketId, k);
    }
  });
}

function linkRow(albumId: number, linkId: number): AlbumLinkRow {
  const l = getDb().prepare("select * from album_links where id = ? and album_id = ?").get(linkId, albumId) as AlbumLinkRow | undefined;
  if (!l || l.stopped_at) throw notFound("That link doesn't exist.");
  return l;
}

export function createAlbumLink(owner: User, albumId: number, input: { endsAt: unknown; password?: string; allowDownload?: boolean }) {
  const a = albumFor(owner, albumId);
  const endsAt = validateEndsAt(input.endsAt);
  const pw = input.password?.trim() ? hashPassword(input.password.trim()) : null;
  const r = getDb()
    .prepare("insert into album_links (album_id, token, password_hash, allow_download, ends_at, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?)")
    .run(a.id, randomToken(24), pw, input.allowDownload === false ? 0 : 1, endsAt, owner.id, now());
  return { album: a, link: getDb().prepare("select * from album_links where id = ?").get(Number(r.lastInsertRowid)) as AlbumLinkRow };
}

export function updateAlbumLink(owner: User, albumId: number, linkId: number, patch: { endsAt?: unknown; password?: string | null; allowDownload?: boolean; paused?: boolean }) {
  const a = albumFor(owner, albumId);
  const l = linkRow(a.id, linkId);
  const d = getDb();
  if (patch.endsAt !== undefined) d.prepare("update album_links set ends_at = ? where id = ?").run(validateEndsAt(patch.endsAt), l.id);
  if (patch.allowDownload !== undefined) d.prepare("update album_links set allow_download = ? where id = ?").run(patch.allowDownload ? 1 : 0, l.id);
  if (patch.paused !== undefined) d.prepare("update album_links set paused_at = ? where id = ?").run(patch.paused ? now() : null, l.id);
  if (patch.password !== undefined) d.prepare("update album_links set password_hash = ? where id = ?").run(patch.password?.trim() ? hashPassword(patch.password.trim()) : null, l.id);
  return { album: a, link: linkRow(a.id, l.id) };
}

export function stopAlbumLink(owner: User, albumId: number, linkId: number) {
  const a = albumFor(owner, albumId);
  const l = linkRow(a.id, linkId);
  getDb().prepare("update album_links set stopped_at = ? where id = ?").run(now(), l.id);
  return { album: a, link: l };
}

export const albumCookieName = (linkId: number) => `drey_album_${linkId}`;
const unlockValue = (l: AlbumLinkRow) => `album:${l.id}:${sha256(l.password_hash ?? "")}`;

export function linkByToken(token: string): AlbumLinkRow | null {
  if (!token || token.length > 100) return null;
  return (getDb().prepare("select * from album_links where token = ?").get(token) as AlbumLinkRow | undefined) ?? null;
}

export function isUnlocked(l: AlbumLinkRow, cookie: string | undefined) {
  return !l.password_hash || (!!cookie && unsign(cookie) === unlockValue(l));
}

export function creatorPrincipal(a: AlbumRow): Principal {
  const u = getUser(a.user_id);
  return u ? principalForUser(u) : { type: "anon" };
}

export function publicItem(i: AlbumItem) {
  return { id: i.id, name: i.name, kind: i.kind, at: i.at, thumb: i.thumb, archived: i.archived, size: i.size, addedBy: i.contributorId ? i.addedBy : null, contributorId: i.contributorId };
}

export function albumLinkInfo(token: string, cookie: (name: string) => string | undefined) {
  const l = linkByToken(token);
  if (!l) return { state: "unknown" as const };
  const a = albumRow(l.album_id)!;
  const owner = getUser(a.user_id);
  const state = linkState(l);
  const base = { state, albumName: a.name, ownerName: owner?.name ?? null, endsAt: l.ends_at };
  if (state !== "active") return base;
  const unlocked = isUnlocked(l, cookie(albumCookieName(l.id)));
  if (!unlocked) return { ...base, needsPassword: true, unlocked: false };
  const items = visibleItems(a.id, creatorPrincipal(a));
  const cover = coverOf(a, items);
  if (!l.last_used_at || now() - l.last_used_at > 30 * 60_000) getDb().prepare("update album_links set opens = opens + 1, last_used_at = ? where id = ?").run(now(), l.id);
  const times = items.map((i) => i.at);
  return {
    ...base,
    needsPassword: !!l.password_hash,
    unlocked: true,
    allowDownload: !!l.allow_download,
    coverId: cover?.id ?? null,
    from: times.length ? Math.min(...times) : null,
    to: times.length ? Math.max(...times) : null,
    items: items.map(publicItem),
  };
}

const unlockTries = new Map<string, { count: number; until: number }>();
const UNLOCK_TRIES = 8;
const UNLOCK_WINDOW = 15 * 60_000;

export function unlockAlbumLink(token: string, password: string, ip = "local") {
  const l = linkByToken(token);
  if (!l || linkState(l) !== "active") throw forbidden("This link isn't open right now.");
  const tryKey = `${ip}|${l.token}`;
  const tries = unlockTries.get(tryKey);
  if (tries && tries.until > now() && tries.count >= UNLOCK_TRIES) throw new HttpError(429, "Too many tries. Wait 15 minutes and try again.", "rate_limited");
  if (l.password_hash && !verifyPassword(password.trim(), l.password_hash)) {
    if (!tries || tries.until < now()) unlockTries.set(tryKey, { count: 1, until: now() + UNLOCK_WINDOW });
    else tries.count++;
    throw unauthorized("That password isn't right.");
  }
  unlockTries.delete(tryKey);
  const a = albumRow(l.album_id)!;
  return { cookieName: albumCookieName(l.id), value: sign(unlockValue(l)), link: l, album: a };
}

export function albumLinkItem(token: string, itemId: number, cookie: (name: string) => string | undefined) {
  const l = linkByToken(token);
  if (!l || linkState(l) !== "active") throw notFound("This link isn't open right now.");
  if (!isUnlocked(l, cookie(albumCookieName(l.id)))) throw unauthorized("Enter the link's password first.");
  const a = albumRow(l.album_id)!;
  const viewer = creatorPrincipal(a);
  const row = getDb().prepare("select bucket_id, key from album_items where album_id = ? and id = ?").get(a.id, itemId) as { bucket_id: number; key: string } | undefined;
  if (!row || (viewer.type !== "owner" && !roleAt(viewer, row.bucket_id, row.key))) throw notFound("That photo isn't in this album any more.");
  return { link: l, album: a, bucketId: row.bucket_id, key: row.key };
}

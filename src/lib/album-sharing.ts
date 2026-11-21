import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getDb, now, tx } from "./db";
import { randomToken, sha256, sign, unsign } from "./crypto";
import { badRequest, forbidden, HttpError, notFound } from "./errors";
import { principalForUser, roleAt, type Principal } from "./access";
import { createGuest, dreyName, getOwner, getUser, getUserByEmail, validateEmail, type User } from "./auth";
import { getBucket, listBuckets } from "./buckets";
import { getObjectRow, unindexKeys } from "./indexer";
import { isHidden, kindOf, validateKey, validateName } from "./paths";
import { s3 } from "./s3";
import { mailEnabled, sendMail } from "./mail";
import { checkUploadBudget } from "./cost";
import { checkUploadCap, recordUploadCap } from "./usage";
import { abortUpload, completeUpload, getUpload, listUploadedParts, signParts, startUpload, type UploadRow } from "./uploads";
import { searchPhotos, type PhotoSearch } from "./photo-tools";
import {
  ALBUM_ITEMS_MAX,
  addItems,
  albumDetail,
  albumFor,
  albumRow,
  albumSummary,
  createAlbum,
  creatorPrincipal,
  deleteAlbum,
  isUnlocked,
  linkByToken,
  linkState,
  albumCookieName,
  publicItem,
  visibleItems,
  type AlbumItem,
  type AlbumLinkRow,
  type AlbumRow,
  type ItemRef,
} from "./albums";

export const PEOPLE_MAX = 50;
export const NOTE_MAX = 280;
const UPLOAD_MAX = 20 * 1024 ** 3;
const FROM_SEARCH_MAX = 2_000;
const BATCH_WINDOW = 2 * 3600_000;
export const CONTRIBUTORS_MAX = 500;
const JOIN_TRIES = 20;
const JOIN_WINDOW = 15 * 60_000;
const ADDER_COOKIE_AGE = 400 * 86400;

export type AlbumPersonRow = {
  id: number;
  album_id: number;
  user_id: number | null;
  email: string;
  invite_token_hash: string | null;
  can_add: number;
  created_by: number;
  created_at: number;
};

export type ContributorRow = {
  id: number;
  album_id: number;
  link_id: number | null;
  user_id: number | null;
  name: string;
  created_at: number;
  last_added_at: number | null;
  blocked_at: number | null;
};

export type AlbumAccess = { album: AlbumRow; mine: boolean; person: AlbumPersonRow | null };

const db = () => getDb();

function personFor(albumId: number, user: User): AlbumPersonRow | null {
  const row = db()
    .prepare("select * from album_people where album_id = ? and (user_id = ? or (user_id is null and email = ?))")
    .get(albumId, user.id, user.email.toLowerCase()) as AlbumPersonRow | undefined;
  if (row && row.user_id === null) {
    db().prepare("update album_people set user_id = ?, invite_token_hash = null where id = ?").run(user.id, row.id);
    return { ...row, user_id: user.id, invite_token_hash: null };
  }
  return row ?? null;
}

export function albumAccess(user: User, id: number): AlbumAccess {
  const a = Number.isInteger(id) && id > 0 ? albumRow(id) : null;
  if (!a) throw notFound("That album doesn't exist.");
  if (a.user_id === user.id) return { album: a, mine: true, person: null };
  const person = personFor(a.id, user);
  if (!person) throw notFound("That album doesn't exist.");
  return { album: a, mine: false, person };
}

function folderOf(a: AlbumRow) {
  if (!a.add_bucket_id || a.add_prefix === null) return null;
  const b = db().prepare("select id, name from buckets where id = ?").get(a.add_bucket_id) as { id: number; name: string } | undefined;
  return b ? { bucketId: b.id, bucketName: b.name, prefix: a.add_prefix } : null;
}

export function cleanPersonName(raw: unknown, max = 80): string {
  return String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

export function cleanFolder(raw: unknown): string {
  const parts = String(raw ?? "")
    .split("/")
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (!parts.length) throw badRequest("Pick a folder for the new photos.", "folder_required");
  return validateKey(parts.map(validateName).join("/") + "/");
}

function defaultFolderName(a: AlbumRow) {
  const safe = a.name.replace(/[\u0000-\u001f\u007f/\\]/g, " ").replace(/\s+/g, " ").trim() || "Album";
  return `Albums/${safe === "." || safe === ".." ? "Album" : safe}/`;
}

function ensureFolder(a: AlbumRow): AlbumRow {
  if (folderOf(a)) return a;
  const first = listBuckets()[0];
  if (!first) throw badRequest("Connect storage first, so new photos have somewhere to go.", "no_storage");
  db().prepare("update albums set add_bucket_id = ?, add_prefix = ? where id = ?").run(first.id, defaultFolderName(a), a.id);
  return albumRow(a.id)!;
}

export function setAdding(owner: User, albumId: number, input: { bucket?: unknown; folder?: unknown; off?: unknown }) {
  const a = albumFor(owner, albumId);
  if (input.folder !== undefined || input.bucket !== undefined) {
    const bucketId = Number(input.bucket ?? a.add_bucket_id);
    if (!Number.isInteger(bucketId) || bucketId < 1) throw badRequest("Pick a storage for the new photos.");
    const bucket = getBucket(bucketId);
    const prefix = cleanFolder(input.folder ?? a.add_prefix ?? "");
    db().prepare("update albums set add_bucket_id = ?, add_prefix = ? where id = ?").run(bucket.id, prefix, a.id);
  }
  if (input.off !== undefined) {
    if (typeof input.off !== "boolean") throw badRequest("Say whether adding is on or off.");
    if (!input.off) ensureFolder(albumRow(a.id)!);
    db().prepare("update albums set adding_off_at = ? where id = ?").run(input.off ? now() : null, a.id);
  }
  return albumRow(a.id)!;
}

export function setLinkAdding(owner: User, albumId: number, linkId: number, on: unknown) {
  const a = albumFor(owner, albumId);
  if (typeof on !== "boolean") throw badRequest("Say whether people can add photos.");
  const l = db().prepare("select * from album_links where id = ? and album_id = ? and stopped_at is null").get(linkId, a.id) as AlbumLinkRow | undefined;
  if (!l) throw notFound("That link doesn't exist.");
  if (on) ensureFolder(a);
  db().prepare("update album_links set allow_add = ? where id = ?").run(on ? 1 : 0, l.id);
}

function publicPerson(p: AlbumPersonRow) {
  const u = p.user_id ? getUser(p.user_id) : null;
  return { id: p.id, name: u?.name ?? null, email: p.email, pending: !p.user_id, canAdd: !!p.can_add, addedAt: p.created_at };
}

function peopleOf(albumId: number): AlbumPersonRow[] {
  return db().prepare("select * from album_people where album_id = ? order by created_at, id").all(albumId) as AlbumPersonRow[];
}

function personRow(albumId: number, personId: number): AlbumPersonRow {
  const p = db().prepare("select * from album_people where id = ? and album_id = ?").get(personId, albumId) as AlbumPersonRow | undefined;
  if (!p) throw notFound("That person isn't on this album.");
  return p;
}

export const albumInviteUrl = (origin: string, token: string) => `${origin}/a/join/${token}`;

export async function addPerson(owner: User, albumId: number, input: { email: unknown; canAdd?: unknown }, origin: string) {
  const a = albumFor(owner, albumId);
  const email = validateEmail(input.email);
  if (email === owner.email.toLowerCase()) throw badRequest("That's your own email. You already have this album.");
  const user = getUserByEmail(email);
  if (user?.role === "owner") throw badRequest("That's the owner's email.");
  const canAdd = input.canAdd === true;
  const existing = db().prepare("select * from album_people where album_id = ? and email = ?").get(a.id, email) as AlbumPersonRow | undefined;
  if (!existing && peopleOf(a.id).length >= PEOPLE_MAX) throw badRequest(`An album can be shared with up to ${PEOPLE_MAX} people.`);
  if (canAdd) ensureFolder(a);
  const token = user ? null : randomToken(24);
  let id: number;
  if (existing) {
    id = existing.id;
    db()
      .prepare("update album_people set can_add = ?, user_id = coalesce(user_id, ?), invite_token_hash = ? where id = ?")
      .run(canAdd ? 1 : 0, user?.id ?? null, existing.user_id || !token ? null : sha256(token), existing.id);
  } else {
    const r = db()
      .prepare("insert into album_people (album_id, user_id, email, invite_token_hash, can_add, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?)")
      .run(a.id, user?.id ?? null, email, token ? sha256(token) : null, canAdd ? 1 : 0, owner.id, now());
    id = Number(r.lastInsertRowid);
  }
  const row = personRow(a.id, id);
  const url = row.user_id ? `${origin}/albums/${a.id}` : albumInviteUrl(origin, token!);
  const emailed = await sendMail(
    email,
    `${owner.name} shared the album “${a.name}” with you`,
    [
      `${owner.name} shared the album “${a.name}” on ${dreyName()} with you.`,
      canAdd ? "You can look at the photos and add your own." : "You can look at the photos and videos in it.",
      "",
      row.user_id ? `Sign in to see it: ${url}` : `Set up your guest account to see it: ${url}`,
    ].join("\n"),
  );
  return { album: a, person: publicPerson(row), url, emailed };
}

export function updatePerson(owner: User, albumId: number, personId: number, patch: { canAdd?: unknown }) {
  const a = albumFor(owner, albumId);
  const p = personRow(a.id, personId);
  if (patch.canAdd !== undefined) {
    if (typeof patch.canAdd !== "boolean") throw badRequest("Say whether this person can add photos.");
    if (patch.canAdd) ensureFolder(a);
    db().prepare("update album_people set can_add = ? where id = ?").run(patch.canAdd ? 1 : 0, p.id);
    if (patch.canAdd && p.user_id) db().prepare("update album_contributors set blocked_at = null where album_id = ? and user_id = ? and link_id is null").run(a.id, p.user_id);
  }
  return { album: a, person: publicPerson(personRow(a.id, p.id)) };
}

export function removePerson(owner: User, albumId: number, personId: number) {
  const a = albumFor(owner, albumId);
  const p = personRow(a.id, personId);
  db().prepare("delete from album_people where id = ?").run(p.id);
  return { album: a, person: p };
}

function inviteRow(token: string): AlbumPersonRow | null {
  if (!token || token.length > 100) return null;
  return (db().prepare("select * from album_people where invite_token_hash = ?").get(sha256(token)) as AlbumPersonRow | undefined) ?? null;
}

export function albumInviteInfo(token: string) {
  const p = inviteRow(token);
  const owner = getOwner();
  const base = { dreyName: dreyName(), ownerName: owner?.name ?? "The owner" };
  if (!p) return { ...base, state: "unknown" as const };
  const a = albumRow(p.album_id)!;
  const items = visibleItems(a.id, creatorPrincipal(a));
  const photos = items.filter((i) => i.kind === "image").length;
  return { ...base, state: "ok" as const, albumName: a.name, email: p.email, canAdd: !!p.can_add, photos, videos: items.length - photos };
}

export function acceptAlbumInvite(token: string, input: { name: unknown; password: unknown }) {
  const p = inviteRow(token);
  if (!p || p.user_id) throw badRequest("This invitation isn't valid any more. Ask for a new one.", "invite_unknown");
  if (getUserByEmail(p.email)) throw new HttpError(409, "There's already an account for this email. Sign in to see the album.", "exists");
  return tx(() => {
    const user = createGuest({ email: p.email, name: String(input.name ?? "").slice(0, 120), password: String(input.password ?? "") });
    db().prepare("update album_people set user_id = ?, invite_token_hash = null where user_id is null and email = ?").run(user.id, p.email);
    return { user, albumId: p.album_id };
  });
}

const memberItemOut = (i: AlbumItem) => ({ ...publicItem(i), addedAt: i.addedAt });

function memberSummary(a: AlbumRow, items: AlbumItem[], origin: string) {
  const s = albumSummary(a, items, origin);
  return { ...s, cover: s.cover ? memberItemOut(s.cover) : null, previews: s.previews.map(memberItemOut) };
}

export function albumsSharedWith(user: User, origin: string) {
  const ids = db()
    .prepare("select album_id from album_people where user_id = ? or (user_id is null and email = ?) order by created_at desc")
    .all(user.id, user.email.toLowerCase()) as { album_id: number }[];
  const out = [];
  for (const { album_id } of ids) {
    const a = albumRow(album_id);
    if (!a || a.user_id === user.id) continue;
    const owner = getUser(a.user_id);
    out.push({ ...memberSummary(a, visibleItems(a.id, creatorPrincipal(a)), origin), sharedBy: owner?.name ?? null });
  }
  return out;
}

function contributorRow(albumId: number, id: number): ContributorRow | null {
  return (db().prepare("select * from album_contributors where id = ? and album_id = ?").get(id, albumId) as ContributorRow | undefined) ?? null;
}

const contributorCookie = (linkId: number) => `drey_album_add_${linkId}`;

function addingOpen(a: AlbumRow) {
  return !a.adding_off_at && !!folderOf(a);
}

function assertAdding(a: AlbumRow, allowed: boolean, c: ContributorRow | null) {
  if (!addingOpen(a) || !allowed) throw forbidden("Adding photos is turned off for this album.");
  if (c?.blocked_at) throw forbidden("The owner stopped new photos from you in this album.");
}

type LinkCookies = (name: string) => string | undefined;

function openLink(token: string, cookie: LinkCookies) {
  const l = linkByToken(token);
  if (!l || linkState(l) !== "active") throw notFound("This link isn't open right now.");
  if (!isUnlocked(l, cookie(albumCookieName(l.id)))) throw new HttpError(401, "Enter the link's password first.", "unauthorized");
  return { link: l, album: albumRow(l.album_id)! };
}

function linkVisitor(l: AlbumLinkRow, cookie: LinkCookies): ContributorRow | null {
  const raw = cookie(contributorCookie(l.id));
  const value = raw ? unsign(raw) : null;
  const m = value?.match(/^albumc:(\d+)$/);
  if (!m) return null;
  const c = contributorRow(l.album_id, Number(m[1]));
  return c && c.link_id === l.id ? c : null;
}

const joinTries = new Map<string, { count: number; until: number }>();

function throttleJoin(key: string) {
  const at = now();
  const t = joinTries.get(key);
  if (!t || t.until < at) {
    if (joinTries.size > 10_000) joinTries.clear();
    joinTries.set(key, { count: 1, until: at + JOIN_WINDOW });
    return;
  }
  if (++t.count > JOIN_TRIES) throw new HttpError(429, "Too many tries from here. Wait 15 minutes and try again.", "rate_limited");
}

export function joinAlbumLink(token: string, cookie: LinkCookies, rawName: unknown, ip = "local") {
  const { link, album } = openLink(token, cookie);
  assertAdding(album, !!link.allow_add, null);
  const name = cleanPersonName(rawName);
  if (!name) throw badRequest("Add your name so everyone knows who added the photos.", "name_required");
  const existing = linkVisitor(link, cookie);
  let id: number;
  if (existing) {
    if (existing.blocked_at) throw forbidden("The owner stopped new photos from you in this album.");
    id = existing.id;
    db().prepare("update album_contributors set name = ? where id = ?").run(name, id);
  } else {
    throttleJoin(`${ip}|${link.token}`);
    const n = (db().prepare("select count(*) as n from album_contributors where album_id = ?").get(album.id) as { n: number }).n;
    if (n >= CONTRIBUTORS_MAX) throw badRequest(`Up to ${CONTRIBUTORS_MAX} people can add to one album, and this one is full.`, "too_many_people");
    const r = db().prepare("insert into album_contributors (album_id, link_id, name, created_at) values (?, ?, ?, ?)").run(album.id, link.id, name, now());
    id = Number(r.lastInsertRowid);
  }
  // The cookie only works while the link is open, so it can outlive the current end date if the owner extends it.
  return { cookieName: contributorCookie(link.id), value: sign(`albumc:${id}`), maxAge: ADDER_COOKIE_AGE, contributor: contributorRow(album.id, id)! };
}

export type Adder = { album: AlbumRow; contributor: ContributorRow; via: "link" | "person"; allowed: boolean };

export function linkAdder(token: string, cookie: LinkCookies, anyState = false): Adder {
  const { link, album } = openLink(token, cookie);
  const c = linkVisitor(link, cookie);
  if (!c) throw new HttpError(401, "Add your name before adding photos.", "name_required");
  const adder: Adder = { album, contributor: c, via: "link", allowed: !!link.allow_add };
  if (!anyState) assertAdding(album, adder.allowed, c);
  return adder;
}

export function memberAdder(user: User, albumId: number, anyState = false): Adder {
  const { album, mine, person } = albumAccess(user, albumId);
  if (mine) throw badRequest("Add your own photos with Add photos. They're already in your storage.");
  const allowed = !!person?.can_add;
  let c = db().prepare("select * from album_contributors where album_id = ? and user_id = ? and link_id is null").get(album.id, user.id) as ContributorRow | undefined;
  if (!anyState) assertAdding(album, allowed, c ?? null);
  if (!c) {
    const r = db().prepare("insert into album_contributors (album_id, user_id, name, created_at) values (?, ?, ?, ?)").run(album.id, user.id, user.name, now());
    c = contributorRow(album.id, Number(r.lastInsertRowid))!;
  } else if (c.name !== user.name) {
    db().prepare("update album_contributors set name = ? where id = ?").run(user.name, c.id);
  }
  return { album, contributor: c, via: "person", allowed };
}

const uploadPrincipal = (c: ContributorRow) => `album:${c.album_id}:${c.id}`;
const isMedia = (name: string) => {
  const k = kindOf(name);
  return k === "image" || k === "video";
};

export async function startAdderUpload(adder: Adder, input: { path: unknown; size: unknown; type?: unknown }) {
  const { album, contributor } = adder;
  const size = Number(input.size);
  if (!Number.isFinite(size) || size < 0) throw badRequest("Unknown file size.");
  if (size > UPLOAD_MAX) throw new HttpError(413, "This file is over the 20 GB limit for albums.", "too_large");
  const name = validateName(String(input.path ?? "").split("/").filter(Boolean).pop() ?? "");
  if (!isMedia(name)) throw badRequest("Only photos and videos can go in an album.", "not_media");
  const total = (db().prepare("select count(*) as n from album_items where album_id = ?").get(album.id) as { n: number }).n;
  if (total >= ALBUM_ITEMS_MAX) throw badRequest(`This album is full. It holds up to ${ALBUM_ITEMS_MAX.toLocaleString("en-GB")} photos and videos.`);
  const folder = folderOf(album)!;
  checkUploadBudget({ type: "anon" }, size);
  checkUploadCap(`album:${album.id}`, `Album “${album.name}”`, size, `album:${album.id}:%`);
  const bucket = getBucket(folder.bucketId);
  const type = typeof input.type === "string" ? input.type : undefined;
  const result = await startUpload(bucket, "uploader", uploadPrincipal(contributor), { prefix: folder.prefix, path: name, size, type, onConflict: "keepBoth", exactLength: true });
  return { ...result, key: name };
}

function adderUpload(adder: Adder, id: string) {
  const upload = getUpload(id, uploadPrincipal(adder.contributor));
  return { upload, bucket: getBucket(upload.bucket_id) };
}

export function signAdderParts(adder: Adder, id: string, partNumbers: unknown) {
  if (!Array.isArray(partNumbers)) throw badRequest("Expected a list of part numbers.");
  const { bucket, upload } = adderUpload(adder, id);
  return signParts(bucket, upload, partNumbers.map(Number));
}

export async function adderParts(adder: Adder, id: string) {
  const { bucket, upload } = adderUpload(adder, id);
  return { size: upload.size, partSize: upload.part_size, parts: await listUploadedParts(bucket, upload) };
}

export async function abortAdderUpload(adder: Adder, id: string) {
  const { bucket, upload } = adderUpload(adder, id);
  await abortUpload(bucket, upload);
}

async function removeUploaded(bucket: ReturnType<typeof getBucket>, upload: UploadRow, versionId: string | null) {
  await s3(bucket)
    .send(new DeleteObjectCommand({ Bucket: bucket.name, Key: upload.key, VersionId: versionId ?? undefined }))
    .catch(() => {});
  unindexKeys(bucket.id, [upload.key]);
}

function recordEvent(albumId: number, contributorId: number) {
  const at = now();
  const open = db()
    .prepare("select id from album_events where album_id = ? and contributor_id = ? and closed = 0 and at > ? order by at desc limit 1")
    .get(albumId, contributorId, at - BATCH_WINDOW) as { id: number } | undefined;
  if (open) db().prepare("update album_events set count = count + 1, at = ? where id = ?").run(at, open.id);
  else db().prepare("insert into album_events (album_id, contributor_id, count, at) values (?, ?, 1, ?)").run(albumId, contributorId, at);
}

export async function completeAdderUpload(adder: Adder, id: string, parts?: { PartNumber: number; ETag: string }[]) {
  const { album, contributor } = adder;
  const { bucket, upload } = adderUpload(adder, id);
  const fresh = albumRow(album.id);
  const stillOpen = !!fresh && addingOpen(fresh) && adder.allowed && !contributorRow(album.id, contributor.id)?.blocked_at;
  if (upload.upload_id && !stillOpen) {
    await abortUpload(bucket, upload);
    throw forbidden("Adding photos was turned off while this was uploading.");
  }
  const head = await completeUpload(bucket, upload, parts, { label: contributor.name, via: "album" });
  if (!stillOpen) {
    await removeUploaded(bucket, upload, head.versionId);
    throw forbidden("Adding photos was turned off while this was uploading.");
  }
  if (head.size !== upload.size) {
    await removeUploaded(bucket, upload, head.versionId);
    throw badRequest("The file that arrived isn't the size that was announced. Add it again.");
  }
  const row = getObjectRow(bucket.id, upload.key);
  if (!row || (row.kind !== "image" && row.kind !== "video")) {
    await removeUploaded(bucket, upload, head.versionId);
    throw badRequest("Only photos and videos can go in an album.", "not_media");
  }
  const added = tx(() => {
    const max = (db().prepare("select coalesce(max(position), 0) as p from album_items where album_id = ?").get(album.id) as { p: number }).p;
    const r = db()
      .prepare("insert or ignore into album_items (album_id, bucket_id, key, position, added_by, added_at, contributor_id) values (?, ?, ?, ?, ?, ?, ?)")
      .run(album.id, bucket.id, upload.key, max + 1, contributor.user_id, now(), contributor.id);
    if (!Number(r.changes)) return false;
    db().prepare("update album_contributors set last_added_at = ? where id = ?").run(now(), contributor.id);
    db().prepare("update albums set updated_at = ? where id = ?").run(now(), album.id);
    recordEvent(album.id, contributor.id);
    return true;
  });
  recordUploadCap(`album:${album.id}`, head.size);
  return { added };
}

export function finishAdding(adder: Adder, rawNote: unknown) {
  const note = cleanPersonName(String(rawNote ?? "").slice(0, NOTE_MAX * 2), NOTE_MAX) || null;
  const open = db()
    .prepare("select * from album_events where album_id = ? and contributor_id = ? and closed = 0 order by at desc limit 1")
    .get(adder.album.id, adder.contributor.id) as { id: number; count: number } | undefined;
  if (!open) return { added: 0 };
  db().prepare("update album_events set closed = 1, note = coalesce(?, note) where id = ?").run(note, open.id);
  db()
    .prepare("insert into activity (at, user_id, actor, action, bucket_id, key, detail, source) values (?, ?, ?, 'album.contribute', ?, ?, ?, 'album')")
    .run(now(), adder.contributor.user_id, adder.contributor.name, folderOf(adder.album)?.bucketId ?? null, folderOf(adder.album)?.prefix ?? null, JSON.stringify({ album: adder.album.name, files: open.count, note }));
  void notifyOwner(adder, open.count, note);
  return { added: open.count };
}

async function notifyOwner(adder: Adder, count: number, note: string | null) {
  const owner = getUser(adder.album.user_id);
  if (!owner || !mailEnabled()) return;
  await sendMail(
    owner.email,
    `${adder.contributor.name} added ${count} to “${adder.album.name}”`,
    [`${adder.contributor.name} added ${count} photo${count === 1 ? "" : "s"} or video${count === 1 ? "" : "s"} to your album “${adder.album.name}”.`, note ? `\n“${note}”\n` : ""].join("\n"),
  ).catch(() => false);
}

export function removeContributorPhotos(owner: User, albumId: number, contributorId: number, stop: unknown) {
  const a = albumFor(owner, albumId);
  const c = contributorRow(a.id, contributorId);
  if (!c) throw notFound("That person hasn't added photos here.");
  return tx(() => {
    const removed = Number(db().prepare("delete from album_items where album_id = ? and contributor_id = ?").run(a.id, c.id).changes);
    db().prepare("delete from album_events where contributor_id = ?").run(c.id);
    if (stop === true) {
      db().prepare("update album_contributors set blocked_at = ? where id = ?").run(now(), c.id);
      if (c.user_id) db().prepare("update album_people set can_add = 0 where album_id = ? and user_id = ?").run(a.id, c.user_id);
    }
    if (removed) db().prepare("update albums set updated_at = ? where id = ?").run(now(), a.id);
    return { album: a, contributor: c, removed };
  });
}

export function setContributorBlocked(owner: User, albumId: number, contributorId: number, blocked: unknown) {
  const a = albumFor(owner, albumId);
  const c = contributorRow(a.id, contributorId);
  if (!c) throw notFound("That person hasn't added photos here.");
  if (typeof blocked !== "boolean") throw badRequest("Say whether this person can add photos.");
  tx(() => {
    db().prepare("update album_contributors set blocked_at = ? where id = ?").run(blocked ? now() : null, c.id);
    if (c.user_id) db().prepare("update album_people set can_add = ? where album_id = ? and user_id = ?").run(blocked ? 0 : 1, a.id, c.user_id);
  });
  if (!blocked) ensureFolder(a);
  return { album: a, contributor: c };
}

function contributorsOf(a: AlbumRow, items: AlbumItem[], forOwner: boolean) {
  const counts = new Map<number, number>();
  for (const i of items) if (i.contributorId) counts.set(i.contributorId, (counts.get(i.contributorId) ?? 0) + 1);
  const rows = db().prepare("select * from album_contributors where album_id = ? order by coalesce(last_added_at, created_at) desc").all(a.id) as ContributorRow[];
  return rows
    .filter((c) => counts.has(c.id) || (forOwner && c.blocked_at))
    .map((c) => ({ id: c.id, name: c.name, via: c.link_id ? ("link" as const) : ("person" as const), count: counts.get(c.id) ?? 0, lastAddedAt: c.last_added_at, stopped: forOwner && !!c.blocked_at }));
}

function latestOf(a: AlbumRow) {
  return (
    db()
      .prepare(
        "select e.id, e.contributor_id, e.count, e.note, e.at, c.name from album_events e join album_contributors c on c.id = e.contributor_id where e.album_id = ? order by e.at desc limit 5",
      )
      .all(a.id) as { id: number; contributor_id: number; count: number; note: string | null; at: number; name: string }[]
  ).map((e) => ({ id: e.id, contributorId: e.contributor_id, name: e.name, count: e.count, note: e.note, at: e.at }));
}

function addingSummary(a: AlbumRow) {
  const links = db().prepare("select ends_at from album_links where album_id = ? and allow_add = 1 and stopped_at is null and paused_at is null and ends_at > ?").all(a.id, now()) as { ends_at: number }[];
  const people = (db().prepare("select count(*) as n from album_people where album_id = ? and can_add = 1").get(a.id) as { n: number }).n;
  const folder = folderOf(a);
  const open = addingOpen(a) && (links.length > 0 || people > 0);
  return {
    open,
    live: open,
    off: !!a.adding_off_at,
    folder,
    linkUntil: links.length ? Math.max(...links.map((l) => l.ends_at)) : null,
    people,
  };
}

export function albumView(user: User, viewer: Principal, id: number, origin: string) {
  const { album: a, mine, person } = albumAccess(user, id);
  const adding = addingSummary(a);
  const people = peopleOf(a.id);
  if (mine) {
    const detail = albumDetail(user, viewer, a.id, origin);
    return {
      ...detail,
      role: "owner" as const,
      canAdd: false,
      adding,
      contributors: contributorsOf(a, detail.items, true),
      latest: latestOf(a),
      people: viewer.type === "owner" ? people.map(publicPerson) : [],
    };
  }
  const items = visibleItems(a.id, creatorPrincipal(a));
  const me = db().prepare("select blocked_at from album_contributors where album_id = ? and user_id = ? and link_id is null").get(a.id, user.id) as { blocked_at: number | null } | undefined;
  const open = adding.open && !!person?.can_add;
  return {
    album: memberSummary(a, items, origin),
    items: items.map(memberItemOut),
    links: [],
    canShare: false,
    role: "member" as const,
    sharedBy: getUser(a.user_id)?.name ?? null,
    canAdd: open && !me?.blocked_at,
    adding: { open, live: adding.live, off: adding.off, folder: null, linkUntil: null, people: adding.people },
    contributors: contributorsOf(a, items, false),
    latest: latestOf(a),
    people: people.filter((p) => p.user_id).map((p) => ({ id: p.id, name: getUser(p.user_id!)?.name ?? "", email: null, pending: false, canAdd: !!p.can_add, addedAt: p.created_at })),
  };
}

export function linkAddingInfo(token: string, cookie: LinkCookies) {
  const l = linkByToken(token);
  if (!l || linkState(l) !== "active" || !isUnlocked(l, cookie(albumCookieName(l.id)))) return {};
  const a = albumRow(l.album_id)!;
  const items = visibleItems(a.id, creatorPrincipal(a));
  const me = linkVisitor(l, cookie);
  const canAdd = !!l.allow_add && addingOpen(a) && !me?.blocked_at;
  return {
    canAdd,
    me: me ? { id: me.id, name: me.name, stopped: !!me.blocked_at } : null,
    contributors: contributorsOf(a, items, false),
    latest: latestOf(a),
  };
}

export function memberItem(user: User, albumId: number, itemId: number) {
  const { album: a, mine } = albumAccess(user, albumId);
  const viewer = mine ? principalForUser(user) : creatorPrincipal(a);
  const row = db().prepare("select bucket_id, key from album_items where album_id = ? and id = ?").get(a.id, itemId) as { bucket_id: number; key: string } | undefined;
  if (!row || (viewer.type !== "owner" && (isHidden(row.key) || !roleAt(viewer, row.bucket_id, row.key)))) throw notFound("That photo isn't in this album any more.");
  return { album: a, item: { bucketId: row.bucket_id, key: row.key } };
}

export function albumFromSearch(user: User, viewer: Principal, rawName: unknown, filters: Omit<PhotoSearch, "offset" | "limit">) {
  const refs: ItemRef[] = [];
  let offset = 0;
  let total = 0;
  while (refs.length < FROM_SEARCH_MAX) {
    const page = searchPhotos(viewer, { ...filters, offset, limit: 300 });
    total = page.total;
    for (const i of page.items as { bucketId: number; key: string }[]) if (refs.length < FROM_SEARCH_MAX) refs.push({ bucketId: i.bucketId, key: i.key });
    if (page.next === null) break;
    offset = page.next;
  }
  if (!refs.length) throw badRequest("Nothing matches this search, so there's nothing to put in an album.", "no_matches");
  const album = createAlbum(user, rawName);
  try {
    const r = addItems(user, viewer, album.id, refs);
    return { album, added: r.added, total, capped: total > refs.length };
  } catch (err) {
    deleteAlbum(user, album.id);
    throw err;
  }
}

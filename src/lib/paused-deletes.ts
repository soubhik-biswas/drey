import { DeleteObjectsCommand } from "@aws-sdk/client-s3";
import { getDb, now, tx } from "./db";
import { conflict, HttpError, notFound } from "./errors";
import { getOwner, getUser } from "./auth";
import { notify } from "./notifications";
import { logActivity } from "./activity";
import { getProtection, type DeleteSize } from "./cost";
import { deleteFilesKeepingMeta, deleteItems, syncObject } from "./files";
import { dropFileTags } from "./tags";
import { dropStars } from "./stars";
import { albumsDropKeys } from "./albums";
import { assertUnlocked } from "./storage-classes";
import { isActive, principalForUser, principalKey, principalLabel, principalUser, requireRole, type Principal, type ShareRow } from "./access";
import { isFolderKey, nameOf, parentOf } from "./paths";
import { rangeEnd } from "./indexer";
import { pool } from "./pool";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { plural } from "@/client/format";

// Even with a very high limit, at most this many files go to Recently deleted before the owner decides.
export const EARLY_MAX = 1000;

type Row = {
  id: number;
  bucket_id: number;
  user_id: number | null;
  actor: string;
  principal: string;
  keys: string;
  groups: string;
  place: string;
  files: number;
  bytes: number;
  created_at: number;
  decided_at: number | null;
  decision: "approved" | "declined" | null;
  decided_by: string | null;
  deleted: number | null;
  early: number;
  restored: number | null;
};

export type Group = { name: string; folder: boolean; files: number };

const MAX_OPEN = 20;

export function shouldPause(p: Principal, size: DeleteSize): boolean {
  if (p.type !== "guest" && !(p.type === "link" && !p.byOwner)) return false;
  const prot = getProtection();
  return prot.pauseGuestDeletes && size.files > prot.guestDeleteFiles;
}

function groupsOf(bucketId: number, keys: string[]): Group[] {
  const under = getDb().prepare("select count(*) as n from objects where bucket_id = ? and key >= ? and key < ?");
  const folders: Group[] = [];
  let loose = 0;
  for (const k of new Set(keys)) {
    if (isFolderKey(k)) folders.push({ name: nameOf(k), folder: true, files: (under.get(bucketId, k, rangeEnd(k)) as { n: number }).n });
    else loose++;
  }
  folders.sort((a, b) => b.files - a.files);
  const shown = folders.slice(0, 8);
  const rest = folders.slice(8).reduce((a, g) => a + g.files, 0);
  if (rest) shown.push({ name: `${folders.length - 8} more folders`, folder: true, files: rest });
  if (loose) shown.push({ name: loose === 1 ? "1 loose file" : `${loose.toLocaleString("en-GB")} loose files`, folder: false, files: loose });
  return shown;
}

function placeOfKeys(bucket: BucketRow, keys: string[]): string {
  const parents = new Set(keys.map((k) => parentOf(k)));
  if (parents.size !== 1) return bucket.name;
  const parent = [...parents][0];
  return parent ? nameOf(parent) : bucket.name;
}

export function json(r: Row) {
  const versioning = getDb().prepare("select versioning from buckets where id = ?").get(r.bucket_id) as { versioning: string | null } | undefined;
  return {
    id: r.id,
    bucketId: r.bucket_id,
    recoverable: versioning?.versioning === "Enabled",
    byLink: r.principal.startsWith("link:"),
    actor: r.actor,
    place: r.place,
    files: r.files,
    bytes: r.bytes,
    groups: JSON.parse(r.groups) as Group[],
    createdAt: r.created_at,
    state: r.decision ?? ("waiting" as const),
    decidedAt: r.decided_at,
    decidedBy: r.decided_by,
    deleted: r.deleted,
    early: r.early ?? 0,
    restored: r.restored ?? null,
  };
}

function firstFiles(bucketId: number, keys: string[], limit: number): string[] {
  const d = getDb();
  const one = d.prepare("select 1 from objects where bucket_id = ? and key = ?");
  const under = d.prepare("select key from objects where bucket_id = ? and key >= ? and key < ? order by key limit ?");
  const out = new Set<string>();
  for (const k of keys) {
    if (out.size >= limit) break;
    if (isFolderKey(k)) {
      for (const r of under.all(bucketId, k, rangeEnd(k), limit - out.size) as { key: string }[]) out.add(r.key);
    } else if (one.get(bucketId, k)) out.add(k);
  }
  return [...out].slice(0, limit);
}

// With version history on, the first files go to Recently deleted straight away; only the rest wait for the owner.
async function deleteEarly(p: Principal, bucket: BucketRow, row: Row, keys: string[]): Promise<number> {
  if (bucket.versioning !== "Enabled") return 0;
  const limit = Math.min(getProtection().guestDeleteFiles, EARLY_MAX);
  const early = firstFiles(bucket.id, keys, limit);
  if (!early.length) return 0;
  const { markers, error } = await deleteFilesKeepingMeta(bucket, early);
  if (error) console.error("[drey] early delete:", (error as Error).message);
  if (!markers.length) return 0;
  tx(() => {
    const insert = getDb().prepare("insert or replace into paused_delete_early (paused_id, key, marker) values (?, ?, ?)");
    for (const m of markers) insert.run(row.id, m.key, m.marker);
    getDb().prepare("update paused_deletes set early = ? where id = ?").run(markers.length, row.id);
  });
  logActivity(p, "file.delete", bucket.id, null, { keys: markers.slice(0, 50).map((m) => m.key), count: markers.length, paused: row.id, early: true });
  return markers.length;
}

function earlyRows(id: number): { key: string; marker: string }[] {
  return getDb().prepare("select key, marker from paused_delete_early where paused_id = ? order by key").all(id) as { key: string; marker: string }[];
}

async function restoreEarly(bucket: BucketRow, id: number): Promise<number> {
  const rows = earlyRows(id);
  if (!rows.length) return 0;
  try {
    for (let i = 0; i < rows.length; i += 1000) {
      const chunk = rows.slice(i, i + 1000);
      const r = await s3(bucket).send(
        new DeleteObjectsCommand({ Bucket: bucket.name, Delete: { Objects: chunk.map((m) => ({ Key: m.key, VersionId: m.marker })), Quiet: true } }),
      );
      if (r.Errors?.length) throw new HttpError(502, `Your storage couldn't bring back ${plural(r.Errors.length, "file")}: ${r.Errors[0].Message ?? r.Errors[0].Code}`, "s3_error");
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  // The files are back in storage by now; a file the index misses shows up on the next refresh.
  await pool(rows, 8, (m) => syncObject(bucket, m.key).catch(() => null));
  return rows.length;
}

function rowById(id: number): Row {
  const r = getDb().prepare("select * from paused_deletes where id = ?").get(id) as Row | undefined;
  if (!r) throw notFound("That paused deletion isn't here any more.");
  return r;
}

const overlaps = (a: string, b: string) => a === b || (isFolderKey(a) && b.startsWith(a)) || (isFolderKey(b) && a.startsWith(b));

// Asking again returns the waiting deletion; deleting part of it in smaller pieces waits for the owner too.
export function waitingPauseFor(p: Principal, bucketId: number, keys: string[]) {
  if (p.type !== "guest" && !(p.type === "link" && !p.byOwner)) return null;
  const rows = getDb().prepare("select * from paused_deletes where bucket_id = ? and principal = ? and decided_at is null").all(bucketId, principalKey(p)) as Row[];
  if (!rows.length) return null;
  const sig = JSON.stringify([...new Set(keys)].sort());
  const same = rows.find((r) => r.keys === sig);
  if (same) return json(same);
  for (const r of rows) {
    const held = JSON.parse(r.keys) as string[];
    if (keys.some((k) => held.some((h) => overlaps(k, h)))) {
      throw conflict(`Some of these files are part of a big deletion that’s waiting for the owner. Wait until they decide on it.`, "waiting_for_owner", { pausedId: r.id });
    }
  }
  return null;
}

export async function pauseDelete(p: Principal, bucket: BucketRow, keys: string[], size: DeleteSize) {
  const who = principalKey(p);
  const sorted = [...new Set(keys)].sort();
  const sig = JSON.stringify(sorted);
  const same = getDb()
    .prepare("select * from paused_deletes where bucket_id = ? and principal = ? and keys = ? and decided_at is null")
    .get(bucket.id, who, sig) as Row | undefined;
  if (same) return json(same);
  const open = getDb().prepare("select count(*) as n from paused_deletes where principal = ? and decided_at is null").get(who) as { n: number };
  if (open.n >= MAX_OPEN) throw conflict(`${MAX_OPEN} big deletions are already waiting for the owner. Wait until they decide on those.`, "too_many_paused");
  const r = getDb()
    .prepare(
      `insert into paused_deletes (bucket_id, user_id, actor, principal, keys, groups, place, files, bytes, created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(bucket.id, principalUser(p)?.id ?? null, principalLabel(p), who, sig, JSON.stringify(groupsOf(bucket.id, sorted)), placeOfKeys(bucket, sorted), size.files, size.bytes, now());
  const inserted = rowById(Number(r.lastInsertRowid));
  logActivity(p, "delete.paused", bucket.id, sorted.length === 1 ? sorted[0] : null, { keys: sorted.slice(0, 50), count: size.files, id: inserted.id });
  const early = await deleteEarly(p, bucket, inserted, sorted);
  const row = rowById(inserted.id);
  const owner = getOwner();
  if (owner) notify(owner.id, "guard", { kind: "paused_delete", pausedId: row.id, actor: row.actor, files: row.files, early, place: row.place, bucketId: bucket.id });
  return json(row);
}

export function listPaused(opts: { open?: boolean; principal?: string } = {}) {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.open) where.push("decided_at is null");
  if (opts.principal) (where.push("principal = ?"), args.push(opts.principal));
  const rows = getDb()
    .prepare(`select * from paused_deletes ${where.length ? `where ${where.join(" and ")}` : ""} order by created_at desc limit 100`)
    .all(...args) as Row[];
  return rows.map(json);
}

export function getPaused(id: number) {
  return json(rowById(id));
}

export function pausedVisibleTo(p: Principal, id: number) {
  const r = rowById(id);
  if (p.type !== "owner" && r.principal !== principalKey(p)) throw notFound("That paused deletion isn't here any more.");
  return json(r);
}

function tellGuest(r: Row, approved: boolean, deleted: number, restored = 0) {
  if (!r.user_id) return;
  notify(r.user_id, "guard", {
    kind: approved ? "delete_approved" : "delete_declined",
    pausedId: r.id,
    files: approved ? deleted : r.files,
    restored,
    place: r.place,
    bucketId: r.bucket_id,
  });
}

function claim(r: Row, owner: Principal, decision: "approved" | "declined") {
  const res = getDb()
    .prepare("update paused_deletes set decided_at = ?, decision = ?, decided_by = ? where id = ? and decided_at is null")
    .run(now(), decision, principalLabel(owner), r.id);
  if (!res.changes) throw conflict("Someone already decided on this one.", "already_decided");
}

function actorOf(r: Row): Principal | null {
  if (r.principal.startsWith("user:")) {
    const user = r.user_id ? getUser(r.user_id) : null;
    return user && user.role !== "owner" ? principalForUser(user) : null;
  }
  if (r.principal.startsWith("link:")) {
    const share = getDb().prepare("select * from shares where id = ? and kind = 'link'").get(Number(r.principal.slice(5))) as ShareRow | undefined;
    return share && isActive(share) ? { type: "link", share, unlocked: true } : null;
  }
  return null;
}

export async function approvePaused(owner: Principal, bucket: BucketRow, id: number) {
  const r = rowById(id);
  if (r.decided_at) throw conflict("Someone already decided on this one.", "already_decided");
  const keys = JSON.parse(r.keys) as string[];
  // The guest's access may have ended while the deletion waited; check it again before deleting.
  const actor = actorOf(r);
  try {
    if (!actor) throw new Error("gone");
    for (const k of keys) requireRole(actor, bucket.id, k, "modify");
  } catch {
    throw conflict(`${r.actor} can no longer change these files, so this deletion can't go ahead. Keep the files instead.`, "access_ended");
  }
  assertUnlocked(bucket.id, keys);
  claim(r, owner, "approved");
  const early = new Set(earlyRows(r.id).map((e) => e.key));
  const rest = keys.filter((k) => isFolderKey(k) || !early.has(k));
  let deleted = r.early ?? 0;
  try {
    if (rest.length) deleted += (await deleteItems(bucket, rest.map((key) => ({ key })))).deleted;
  } catch (err) {
    getDb().prepare("update paused_deletes set decided_at = null, decision = null, decided_by = null where id = ?").run(r.id);
    throw err;
  }
  if (early.size) {
    const gone = [...early];
    dropFileTags(bucket.id, gone);
    dropStars(bucket.id, gone);
    albumsDropKeys(bucket.id, gone);
  }
  getDb().prepare("update paused_deletes set deleted = ? where id = ?").run(deleted, r.id);
  logActivity(actor, "file.delete", bucket.id, keys.length === 1 ? keys[0] : null, { keys: keys.slice(0, 50), count: deleted, approvedBy: principalLabel(owner) });
  logActivity(owner, "delete.approved", bucket.id, null, { id: r.id, actor: r.actor, count: deleted });
  tellGuest(r, true, deleted);
  return getPaused(r.id);
}

export async function declinePaused(owner: Principal, bucket: BucketRow, id: number) {
  const r = rowById(id);
  if (r.decided_at) throw conflict("Someone already decided on this one.", "already_decided");
  claim(r, owner, "declined");
  let restored = 0;
  try {
    restored = await restoreEarly(bucket, r.id);
  } catch (err) {
    getDb().prepare("update paused_deletes set decided_at = null, decision = null, decided_by = null where id = ?").run(r.id);
    throw err;
  }
  getDb().prepare("update paused_deletes set restored = ? where id = ?").run(restored, r.id);
  logActivity(owner, "delete.declined", r.bucket_id, null, { id: r.id, actor: r.actor, count: r.files, restored });
  tellGuest(r, false, 0, restored);
  return getPaused(r.id);
}

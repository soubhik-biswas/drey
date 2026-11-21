import { getDb, now } from "./db";
import { conflict, notFound } from "./errors";
import { getOwner, getUser } from "./auth";
import { notify } from "./notifications";
import { logActivity } from "./activity";
import { getProtection, type DeleteSize } from "./cost";
import { deleteItems } from "./files";
import { assertUnlocked } from "./storage-classes";
import { isActive, principalForUser, principalKey, principalLabel, principalUser, requireRole, type Principal, type ShareRow } from "./access";
import { isFolderKey, nameOf, parentOf } from "./paths";
import { rangeEnd } from "./indexer";
import type { BucketRow } from "./s3";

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
  };
}

function rowById(id: number): Row {
  const r = getDb().prepare("select * from paused_deletes where id = ?").get(id) as Row | undefined;
  if (!r) throw notFound("That paused deletion isn't here any more.");
  return r;
}

export function pauseDelete(p: Principal, bucket: BucketRow, keys: string[], size: DeleteSize) {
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
  const row = rowById(Number(r.lastInsertRowid));
  logActivity(p, "delete.paused", bucket.id, sorted.length === 1 ? sorted[0] : null, { keys: sorted.slice(0, 50), count: size.files, id: row.id });
  const owner = getOwner();
  if (owner) notify(owner.id, "guard", { kind: "paused_delete", pausedId: row.id, actor: row.actor, files: row.files, place: row.place, bucketId: bucket.id });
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

function tellGuest(r: Row, approved: boolean, deleted: number) {
  if (!r.user_id) return;
  notify(r.user_id, "guard", { kind: approved ? "delete_approved" : "delete_declined", pausedId: r.id, files: approved ? deleted : r.files, place: r.place, bucketId: r.bucket_id });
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
  let deleted = 0;
  try {
    deleted = (await deleteItems(bucket, keys.map((key) => ({ key })))).deleted;
  } catch (err) {
    getDb().prepare("update paused_deletes set decided_at = null, decision = null, decided_by = null where id = ?").run(r.id);
    throw err;
  }
  getDb().prepare("update paused_deletes set deleted = ? where id = ?").run(deleted, r.id);
  logActivity(actor, "file.delete", bucket.id, keys.length === 1 ? keys[0] : null, { keys: keys.slice(0, 50), count: deleted, approvedBy: principalLabel(owner) });
  logActivity(owner, "delete.approved", bucket.id, null, { id: r.id, actor: r.actor, count: deleted });
  tellGuest(r, true, deleted);
  return getPaused(r.id);
}

export function declinePaused(owner: Principal, id: number) {
  const r = rowById(id);
  if (r.decided_at) throw conflict("Someone already decided on this one.", "already_decided");
  claim(r, owner, "declined");
  logActivity(owner, "delete.declined", r.bucket_id, null, { id: r.id, actor: r.actor, count: r.files });
  tellGuest(r, false, 0);
  return getPaused(r.id);
}

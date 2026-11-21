import { getDb, now, tx } from "./db";
import { can, principalUser, roleAt, type Principal } from "./access";
import { forbidden, notFound, unauthorized } from "./errors";
import { folderExists, getObjectRow, rangeEnd, type ObjectRow } from "./indexer";
import { isFolderKey, parentOf, validateKey } from "./paths";
import type { User } from "./auth";

export const STAR_LIMIT = 5000;

export function requireStarUser(p: Principal): User {
  const user = principalUser(p);
  if (user) return user;
  if (p.type === "anon") throw unauthorized();
  throw forbidden("Sign in to star files.");
}

export function itemExists(bucketId: number, key: string): boolean {
  return isFolderKey(key) ? folderExists(bucketId, key) : !!getObjectRow(bucketId, key);
}

function starCount(userId: number): number {
  return (getDb().prepare("select count(*) as n from stars where user_id = ?").get(userId) as { n: number }).n;
}

function pruneHidden(userId: number, visible: (bucketId: number, key: string) => boolean): void {
  const d = getDb();
  const rows = d.prepare("select bucket_id, key from stars where user_id = ?").all(userId) as { bucket_id: number; key: string }[];
  const del = d.prepare("delete from stars where user_id = ? and bucket_id = ? and key = ?");
  tx(() => {
    for (const r of rows) if (!itemExists(r.bucket_id, r.key) || !visible(r.bucket_id, r.key)) del.run(userId, r.bucket_id, r.key);
  });
}

export function addStar(userId: number, bucketId: number, key: string, visible: (bucketId: number, key: string) => boolean = () => true): void {
  validateKey(key);
  if (!itemExists(bucketId, key)) throw notFound("This isn't in your storage any more.");
  const d = getDb();
  const already = d.prepare("select 1 from stars where user_id = ? and bucket_id = ? and key = ?").get(userId, bucketId, key);
  if (already) return;
  // Stars that no longer show (deleted elsewhere or unshared) shouldn't use up the limit.
  if (starCount(userId) >= STAR_LIMIT) pruneHidden(userId, visible);
  if (starCount(userId) >= STAR_LIMIT) throw forbidden(`You can star up to ${STAR_LIMIT.toLocaleString("en-GB")} things. Unstar a few first.`);
  d.prepare("insert or ignore into stars (user_id, bucket_id, key, created_at) values (?, ?, ?, ?)").run(userId, bucketId, key, now());
}

export function removeStar(userId: number, bucketId: number, key: string): void {
  getDb().prepare("delete from stars where user_id = ? and bucket_id = ? and key = ?").run(userId, bucketId, key);
}

export function isStarred(userId: number, bucketId: number, key: string): boolean {
  return !!getDb().prepare("select 1 from stars where user_id = ? and bucket_id = ? and key = ?").get(userId, bucketId, key);
}

export function starredKeys(userId: number, bucketId: number, parent: string): Set<string> {
  const rows = getDb()
    .prepare("select key from stars where user_id = ? and bucket_id = ? and key >= ? and key < ?")
    .all(userId, bucketId, parent, rangeEnd(parent)) as { key: string }[];
  return new Set(rows.map((r) => r.key).filter((k) => parentOf(k) === parent));
}

export function moveStars(bucketId: number, from: string, to: string): void {
  const d = getDb();
  if (!isFolderKey(from)) {
    d.prepare("update or replace stars set key = ? where bucket_id = ? and key = ?").run(to, bucketId, from);
    return;
  }
  const rows = d.prepare("select distinct key from stars where bucket_id = ? and key >= ? and key < ?").all(bucketId, from, rangeEnd(from)) as { key: string }[];
  if (!rows.length) return;
  const update = d.prepare("update or replace stars set key = ? where bucket_id = ? and key = ?");
  tx(() => {
    for (const r of rows) update.run(to + r.key.slice(from.length), bucketId, r.key);
  });
}

export function dropStars(bucketId: number, keys: string[]): void {
  if (!keys.length) return;
  const d = getDb();
  const one = d.prepare("delete from stars where bucket_id = ? and key = ?");
  const under = d.prepare("delete from stars where bucket_id = ? and key >= ? and key < ?");
  tx(() => {
    for (const k of keys) {
      if (isFolderKey(k)) under.run(bucketId, k, rangeEnd(k));
      else one.run(bucketId, k);
    }
  });
}

type StarRow = { bucket_id: number; key: string; created_at: number; bucket_name: string };

export type FolderStats = { items: number; bytes: number; lastModified: number | null };

export type StarEntry = { bucketId: number; bucketName: string; key: string; starredAt: number } & (
  | { file: ObjectRow; folder?: undefined }
  | { folder: FolderStats; file?: undefined }
);

export function listStars(p: Principal): StarEntry[] {
  const user = requireStarUser(p);
  const d = getDb();
  const rows = d
    .prepare(
      "select s.bucket_id, s.key, s.created_at, b.name as bucket_name from stars s join buckets b on b.id = s.bucket_id where s.user_id = ? order by s.created_at desc, s.key",
    )
    .all(user.id) as StarRow[];
  const stat = d.prepare("select count(*) as items, coalesce(sum(size), 0) as bytes, max(last_modified) as last from objects where bucket_id = ? and key >= ? and key < ?");
  const out: StarEntry[] = [];
  for (const r of rows) {
    if (!can(roleAt(p, r.bucket_id, r.key), "read")) continue;
    const base = { bucketId: r.bucket_id, bucketName: r.bucket_name, key: r.key, starredAt: r.created_at };
    if (isFolderKey(r.key)) {
      if (!folderExists(r.bucket_id, r.key)) continue;
      const s = stat.get(r.bucket_id, r.key, rangeEnd(r.key)) as { items: number; bytes: number; last: number | null };
      out.push({ ...base, folder: { items: s.items, bytes: s.bytes, lastModified: s.last } });
      continue;
    }
    const file = getObjectRow(r.bucket_id, r.key);
    if (file) out.push({ ...base, file });
  }
  return out;
}

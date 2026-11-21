import { getDb, now, tx } from "./db";
import { badRequest, forbidden, notFound } from "./errors";
import { validateKey, validateName } from "./paths";

export type FolderMode = "mute" | "always";
export const FOLDER_RULES_MAX = 100;

// These still arrive for a muted folder, the same way they get through quiet hours.
const ALWAYS_THROUGH: readonly string[] = ["storage", "big_delete", "guard", "budget"];

type Row = { id: number; user_id: number; bucket_id: number; prefix: string; mode: FolderMode; created_at: number };
type User = { id: number; role: "owner" | "guest" };

const db = () => getDb();
const isMode = (m: unknown): m is FolderMode => m === "mute" || m === "always";
const upper = (prefix: string) => prefix + "\u{10FFFF}";

function requireOwnerUser(user: User) {
  if (user.role !== "owner") throw forbidden("Only the owner can do this.");
}

export function cleanFolderPath(raw: unknown): string {
  if (raw !== undefined && raw !== null && typeof raw !== "string") throw badRequest("Send the folder as a path, like Family/Wedding.");
  const parts = String(raw ?? "")
    .split("/")
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return "";
  return validateKey(parts.map(validateName).join("/") + "/");
}

function rowJson(r: Row & { bucket_name: string }) {
  const found = r.prefix === "" || !!db().prepare("select 1 from objects where bucket_id = ? and key >= ? and key < ? limit 1").get(r.bucket_id, r.prefix, upper(r.prefix));
  return { id: r.id, bucketId: r.bucket_id, bucketName: r.bucket_name, prefix: r.prefix, mode: r.mode, createdAt: r.created_at, found };
}

export function listFolderRules(user: User) {
  requireOwnerUser(user);
  const rows = db()
    .prepare(
      `select f.*, b.name as bucket_name from notification_folders f join buckets b on b.id = f.bucket_id
       where f.user_id = ? order by b.name, f.prefix`,
    )
    .all(user.id) as (Row & { bucket_name: string })[];
  return rows.map(rowJson);
}

export function folderRuleCount(userId: number): number {
  return (db().prepare("select count(*) as n from notification_folders where user_id = ?").get(userId) as { n: number }).n;
}

export function setFolderRule(user: User, input: { bucket: unknown; folder: unknown; mode: unknown }) {
  requireOwnerUser(user);
  const bucketId = Number(input.bucket);
  if (!Number.isInteger(bucketId) || bucketId < 1) throw badRequest("Pick a storage for the folder.");
  if (!db().prepare("select 1 from buckets where id = ?").get(bucketId)) throw notFound("That storage isn't connected.");
  if (!isMode(input.mode)) throw badRequest("Choose mute or always.");
  const prefix = cleanFolderPath(input.folder);
  const mode = input.mode;
  return tx(() => {
    const existing = db().prepare("select id from notification_folders where user_id = ? and bucket_id = ? and prefix = ?").get(user.id, bucketId, prefix) as { id: number } | undefined;
    if (existing) {
      db().prepare("update notification_folders set mode = ? where id = ?").run(mode, existing.id);
      return existing.id;
    }
    if (folderRuleCount(user.id) >= FOLDER_RULES_MAX) throw badRequest(`You can set up to ${FOLDER_RULES_MAX} folders. Remove one you no longer need first.`);
    const r = db()
      .prepare("insert into notification_folders (user_id, bucket_id, prefix, mode, created_at) values (?, ?, ?, ?, ?)")
      .run(user.id, bucketId, prefix, mode, now());
    return Number(r.lastInsertRowid);
  });
}

function ruleFor(user: User, id: number): Row {
  const row = Number.isInteger(id) && id > 0 ? (db().prepare("select * from notification_folders where id = ? and user_id = ?").get(id, user.id) as Row | undefined) : undefined;
  if (!row) throw notFound("That folder setting isn't here any more.");
  return row;
}

export function changeFolderRule(user: User, id: number, mode: unknown) {
  requireOwnerUser(user);
  const row = ruleFor(user, id);
  if (!isMode(mode)) throw badRequest("Choose mute or always.");
  db().prepare("update notification_folders set mode = ? where id = ?").run(mode, row.id);
}

export function removeFolderRule(user: User, id: number) {
  requireOwnerUser(user);
  const row = ruleFor(user, id);
  db().prepare("delete from notification_folders where id = ?").run(row.id);
}

// The closest folder wins, so a muted folder can still have one sub-folder that always shows.
export function folderModeFor(userId: number, bucketId: number, key: string): FolderMode | null {
  const rows = db().prepare("select prefix, mode from notification_folders where user_id = ? and bucket_id = ?").all(userId, bucketId) as Pick<Row, "prefix" | "mode">[];
  let best: Pick<Row, "prefix" | "mode"> | null = null;
  for (const r of rows) {
    if (!key.startsWith(r.prefix)) continue;
    if (!best || r.prefix.length > best.prefix.length) best = r;
  }
  return best?.mode ?? null;
}

export function folderModeForPayload(userId: number, type: string, payload: Record<string, unknown>): FolderMode | null {
  if (ALWAYS_THROUGH.includes(type)) return null;
  const bucketId = payload.bucketId;
  if (typeof bucketId !== "number" || !Number.isInteger(bucketId)) return null;
  const key = typeof payload.lastKey === "string" ? payload.lastKey : typeof payload.target === "string" ? payload.target : null;
  if (key === null) return null;
  return folderModeFor(userId, bucketId, key);
}

export function folderRulesFollowMove(bucketId: number, from: string, to: string) {
  if (!from.endsWith("/") || !to.endsWith("/")) return;
  const d = db();
  tx(() => {
    const rows = d.prepare("select id, user_id, prefix from notification_folders where bucket_id = ? and prefix >= ? and prefix < ?").all(bucketId, from, upper(from)) as Pick<Row, "id" | "user_id" | "prefix">[];
    const move = d.prepare("update or ignore notification_folders set prefix = ? where id = ?");
    const drop = d.prepare("delete from notification_folders where id = ? and prefix = ?");
    for (const r of rows) {
      if (!Number(move.run(to + r.prefix.slice(from.length), r.id).changes)) drop.run(r.id, r.prefix);
    }
  });
}

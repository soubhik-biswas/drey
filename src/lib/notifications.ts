import { getDb, now } from "./db";
import { getOwner, getUserByEmail, type User } from "./auth";
import { can, covers, principalUser, roleAt, sharesOf, type Principal, type ShareRow } from "./access";
import { badRequest, HttpError, notFound } from "./errors";
import { nameOf, parentOf } from "./paths";
import { getSettings } from "./settings";
import { emailChoice, emailOffered, getQuietHours, inQuietHours, queueEmail, setEmailChoice, setQuietHours, URGENT_TYPES } from "./notification-mail";
import { mailEnabled } from "./mail";
import { sha256 } from "./crypto";
import type { RequestRow } from "./access-review";
import { folderModeForPayload } from "./notification-folders";

type Audience = "owner" | "guest";

export const NOTIFICATION_TYPES = {
  share_received: { label: "Someone shares with me", description: "A folder or file is shared with you.", for: ["guest"] },
  upload: { label: "Someone adds to my folder", description: "People add files through something you shared, or send them through a file request.", for: ["owner"] },
  album_add: { label: "Someone adds to my album", description: "People add photos or videos to an album you shared.", for: ["owner"] },
  invite_accepted: { label: "Someone accepts my invite", description: "A person you invited sets up their account.", for: ["owner"] },
  share_ending: { label: "A share is ending soon", description: "A day before a share or link ends.", for: ["owner", "guest"] },
  access_request: { label: "Someone asks for access", description: "A person asks to see a folder or file you haven't shared with them.", for: ["owner"] },
  storage: { label: "Storage needs attention", description: "Your storage can't be reached or a scan stops.", for: ["owner"] },
  budget: { label: "Budget warning", description: "This month's storage estimate gets near or goes over your budget.", for: ["owner"] },
  big_delete: { label: "Big deletion paused", description: "Someone tries to delete more than your limit, so Drey stops to check.", for: ["owner"] },
  guard: { label: "A guard steps in", description: "A big deletion, upload or storage move waits for an OK, or the owner decides on one.", for: ["owner", "guest"] },
} as const satisfies Record<string, { label: string; description: string; for: readonly Audience[] }>;

export type NotificationType = keyof typeof NOTIFICATION_TYPES;

const isType = (t: unknown): t is NotificationType => typeof t === "string" && Object.hasOwn(NOTIFICATION_TYPES, t);
const typesFor = (role: Audience) => (Object.keys(NOTIFICATION_TYPES) as NotificationType[]).filter((t) => (NOTIFICATION_TYPES[t].for as readonly Audience[]).includes(role));

const KEEP_PER_USER = 300;
const HOUR = 3600_000;
const DAY = 24 * HOUR;

type Row = { id: number; user_id: number; type: string; payload: string; dedupe: string | null; created_at: number; read_at: number | null };
type Payload = Record<string, unknown>;

export function wantsInApp(userId: number, type: NotificationType): boolean {
  const row = getDb().prepare("select in_app from notification_prefs where user_id = ? and type = ?").get(userId, type) as { in_app: number } | undefined;
  return row ? row.in_app === 1 : true;
}

export function notify(
  userId: number,
  type: NotificationType,
  payload: Payload,
  opts: { dedupe?: string; within?: number; merge?: (old: Payload) => Payload; email?: boolean } = {},
): number | null {
  const folder = folderModeForPayload(userId, type, payload);
  if (folder === "mute") return null;
  try {
    if (opts.email !== false) queueEmail(userId, type, payload, opts);
  } catch (err) {
    console.error("[drey] notification email:", (err as Error).message);
  }
  if (folder !== "always" && !wantsInApp(userId, type)) return null;
  const d = getDb();
  if (opts.dedupe) {
    const since = now() - (opts.within ?? DAY);
    const prior = d
      .prepare(`select * from notifications where user_id = ? and dedupe = ? and created_at > ? ${opts.merge ? "and read_at is null" : ""} order by id desc limit 1`)
      .get(userId, opts.dedupe, since) as Row | undefined;
    if (prior && opts.merge) {
      // Reinsert so the list, ordered and paged by id, puts the merged item back on top.
      payload = opts.merge(JSON.parse(prior.payload));
      d.prepare("delete from notifications where id = ?").run(prior.id);
    } else if (prior) return null;
  }
  const r = d
    .prepare("insert into notifications (user_id, type, payload, dedupe, created_at) values (?, ?, ?, ?, ?)")
    .run(userId, type, JSON.stringify(payload), opts.dedupe ?? null, now());
  d.prepare(
    "delete from notifications where user_id = ? and id <= (select id from notifications where user_id = ? order by id desc limit 1 offset ?)",
  ).run(userId, userId, KEEP_PER_USER);
  return Number(r.lastInsertRowid);
}

function bucketName(bucketId: number): string {
  const row = getDb().prepare("select name from buckets where id = ?").get(bucketId) as { name: string } | undefined;
  return row?.name ?? "";
}

function targetInfo(bucketId: number, target: string) {
  const name = bucketName(bucketId);
  return { bucketId, bucketName: name, target, targetName: target === "" ? name : nameOf(target) };
}

function bestUploadShare(p: Principal, bucketId: number, key: string): ShareRow | null {
  let best: ShareRow | null = null;
  for (const s of sharesOf(p)) {
    if (s.bucket_id !== bucketId || !covers(s, key) || !can(s.role, "upload")) continue;
    if (!best || s.target.length > best.target.length) best = s;
  }
  return best;
}

function onUpload(p: Principal, bucketId: number, key: string) {
  if (p.type !== "guest" && p.type !== "link") return;
  const share = bestUploadShare(p, bucketId, key);
  if (!share) return;
  const uploader = principalUser(p);
  if (uploader && uploader.id === share.created_by) return;
  const actor = uploader?.name ?? null;
  const fileName = nameOf(key);
  notify(
    share.created_by,
    "upload",
    { ...targetInfo(bucketId, share.target), shareId: share.id, actor, count: 1, lastKey: key, lastName: fileName, folder: parentOf(key) },
    {
      dedupe: `upload:${share.id}:${uploader ? `user:${uploader.id}` : "link"}`,
      within: 2 * HOUR,
      merge: (old) => ({ ...old, count: Number(old.count ?? 1) + 1, lastKey: key, lastName: fileName }),
    },
  );
}

// One notice for everything a person sends in a visit; the request's own email already goes out when they finish.
export function notifyRequestUpload(req: { id: number; bucket_id: number; target: string; title: string; created_by: number }, visit: { id: string; name: string | null }, key: string) {
  const fileName = nameOf(key);
  notify(
    req.created_by,
    "upload",
    { ...targetInfo(req.bucket_id, req.target), fileRequestId: req.id, fileRequestTitle: req.title, batch: sha256(visit.id).slice(0, 16), actor: visit.name, count: 1, lastKey: key, lastName: fileName, folder: parentOf(key) },
    {
      dedupe: `request-upload:${req.id}:${visit.id}`,
      within: 2 * HOUR,
      email: false,
      merge: (old) => ({ ...old, count: Number(old.count ?? 1) + 1, lastKey: key, lastName: fileName }),
    },
  );
}

function onInviteAccepted(p: Principal, bucketId: number, target: string) {
  if (p.type !== "guest") return;
  const share = p.shares.find((s) => s.bucket_id === bucketId && s.target === target);
  if (!share) return;
  notify(share.created_by, "invite_accepted", { ...targetInfo(bucketId, target), shareId: share.id, actor: p.user.name }, { dedupe: `accepted:${share.id}`, within: DAY });
}

function onInvite(p: Principal, bucketId: number, target: string, detail: unknown) {
  const owner = principalUser(p);
  const email = (detail as { email?: unknown } | undefined)?.email;
  if (!owner || typeof email !== "string") return;
  const guest = getUserByEmail(email);
  if (!guest || guest.role !== "guest") return;
  const share = getDb()
    .prepare("select * from shares where kind = 'user' and user_id = ? and bucket_id = ? and target = ? and stopped_at is null order by id desc limit 1")
    .get(guest.id, bucketId, target) as ShareRow | undefined;
  if (!share) return;
  notify(
    guest.id,
    "share_received",
    { ...targetInfo(bucketId, target), targetType: share.target_type, shareId: share.id, actor: owner.name, role: share.role, endsAt: share.ends_at },
    { dedupe: `received:${share.id}:${share.ends_at}:${share.role}`, within: 30 * DAY },
  );
}

function storagePayload(bucketId: number, reason: "unreachable" | "scan", error: unknown) {
  return { bucketId, bucketName: bucketName(bucketId), reason, error: typeof error === "string" ? error.slice(0, 300) : null };
}

export function notifyStorage(bucketId: number, reason: "unreachable" | "scan", error?: string | null) {
  const owner = getOwner();
  if (!owner) return;
  notify(owner.id, "storage", storagePayload(bucketId, reason, error), { dedupe: `storage:${bucketId}`, within: 6 * HOUR });
}

function notifyBudget(level: "near" | "over", detail: unknown) {
  const owner = getOwner();
  if (!owner) return;
  const d = (detail ?? {}) as { usd?: unknown; budget?: unknown };
  const usd = typeof d.usd === "number" ? d.usd : null;
  const budget = typeof d.budget === "number" ? d.budget : null;
  if (usd === null || budget === null) return;
  notify(owner.id, "budget", { level, usd, budget });
}

export function notifyAccessRequest(req: RequestRow) {
  const owner = getOwner();
  if (!owner) return null;
  return notify(owner.id, "access_request", {
    ...targetInfo(req.bucket_id, req.target),
    targetType: req.target_type,
    requestId: req.id,
    name: req.name,
    email: req.email,
    message: req.message,
    guest: req.user_id !== null,
    viaLink: req.via_share_id !== null,
  });
}

export function notifyBigDeletePaused(p: Principal, bucketId: number, keys: string[], err: unknown) {
  if (!(err instanceof HttpError) || err.code !== "confirm_mass_delete") return;
  // The owner sees the check on their own screen; tell them when someone else trips it.
  if (p.type === "owner" || (p.type === "link" && p.byOwner)) return;
  const owner = getOwner();
  if (!owner) return;
  const unique = [...new Set(keys)];
  const common = unique.length === 1 ? unique[0] : commonFolder(unique);
  const actor = p.type === "guest" ? p.user.name : p.type === "token" ? p.token.name : p.type === "link" ? "Someone with a link" : "Someone";
  const who = p.type === "guest" ? `user:${p.user.id}` : p.type === "token" ? `token:${p.token.id}` : p.type === "link" ? `link:${p.share.id}` : "anon";
  notify(
    owner.id,
    "big_delete",
    { ...targetInfo(bucketId, common), targetType: common === "" ? "bucket" : common.endsWith("/") ? "folder" : "file", actor, files: Number(err.extra?.files ?? 0), bytes: Number(err.extra?.bytes ?? 0), limitFiles: Number(err.extra?.limitFiles ?? 0) },
    { dedupe: `bigdelete:${who}:${bucketId}:${common}`, within: HOUR },
  );
}

function commonFolder(keys: string[]): string {
  let prefix = parentOf(keys[0]);
  for (const k of keys.slice(1)) {
    while (prefix && !k.startsWith(prefix)) prefix = parentOf(prefix.slice(0, -1));
  }
  return prefix;
}

export function onActivity(p: Principal | null, action: string, bucketId: number | null, key: string | null, detail: unknown) {
  if (action === "bucket.unreachable" && bucketId) {
    notifyStorage(bucketId, "unreachable", (detail as { error?: string } | undefined)?.error ?? null);
    return;
  }
  if (action === "budget.near" || action === "budget.over") {
    notifyBudget(action === "budget.over" ? "over" : "near", detail);
    return;
  }
  if (!p || !bucketId || key === null) return;
  if (action === "file.upload") onUpload(p, bucketId, key);
  else if (action === "invite.accept") onInviteAccepted(p, bucketId, key);
  else if (action === "share.invite") onInvite(p, bucketId, key, detail);
}

export function notifyEndingShares(window = DAY): number {
  const due = getDb()
    .prepare(
      `select s.*, u.name as user_name from shares s left join users u on u.id = s.user_id
       where s.stopped_at is null and s.ends_at > ? and s.ends_at <= ? and (s.kind = 'link' or s.user_id is not null or s.invite_email is not null)`,
    )
    .all(now(), now() + window) as (ShareRow & { user_name: string | null })[];
  let sent = 0;
  for (const s of due) {
    const base = { ...targetInfo(s.bucket_id, s.target), targetType: s.target_type, shareId: s.id, kind: s.kind, endsAt: s.ends_at };
    const dedupe = `ending:${s.id}:${s.ends_at}`;
    const who = s.kind === "user" ? (s.user_name ?? s.invite_email) : null;
    if (notify(s.created_by, "share_ending", { ...base, audience: "owner", who }, { dedupe, within: 60 * DAY })) sent++;
    if (s.user_id && notify(s.user_id, "share_ending", { ...base, audience: "guest" }, { dedupe, within: 60 * DAY })) sent++;
  }
  return sent;
}

export type NotificationJson = Payload & { id: number; type: NotificationType; createdAt: number; readAt: number | null };

export function listNotifications(userId: number, opts: { before?: number; after?: number; limit?: number } = {}): NotificationJson[] {
  const limit = Math.min(Math.max(opts.limit ?? 30, 1), 100);
  const where = ["user_id = ?"];
  const args: number[] = [userId];
  if (opts.before) (where.push("id < ?"), args.push(opts.before));
  if (opts.after) (where.push("id > ?"), args.push(opts.after));
  // Newer items come oldest first, so a client that falls behind catches up page by page without gaps.
  const rows = getDb()
    .prepare(`select * from notifications where ${where.join(" and ")} order by id ${opts.after ? "asc" : "desc"} limit ?`)
    .all(...args, limit) as Row[];
  if (opts.after) rows.reverse();
  const status = getDb().prepare("select status from access_requests where id = ?");
  return rows
    .filter((r) => isType(r.type))
    .map((r) => {
      let payload: Payload = {};
      try {
        payload = JSON.parse(r.payload);
      } catch {}
      const out: NotificationJson = { ...payload, id: r.id, type: r.type as NotificationType, createdAt: r.created_at, readAt: r.read_at };
      if (r.type === "access_request") out.status = (status.get(Number(payload.requestId)) as { status: string } | undefined)?.status ?? "gone";
      return out;
    });
}

export function markRequestNotificationsRead(requestId: number) {
  getDb()
    .prepare("update notifications set read_at = coalesce(read_at, ?) where type = 'access_request' and json_extract(payload, '$.requestId') = ?")
    .run(now(), requestId);
}

export function openRequestCount(user: User): number | null {
  if (user.role !== "owner") return null;
  return (getDb().prepare("select count(*) as n from access_requests where status = 'open'").get() as { n: number }).n;
}

export function unreadCount(userId: number): number {
  return (getDb().prepare("select count(*) as n from notifications where user_id = ? and read_at is null").get(userId) as { n: number }).n;
}

export function markRead(userId: number, id: number) {
  const r = getDb().prepare("update notifications set read_at = coalesce(read_at, ?) where id = ? and user_id = ?").run(now(), id, userId);
  if (!r.changes) throw notFound("That notification isn't here any more.");
}

export function markAllRead(userId: number): number {
  return Number(getDb().prepare("update notifications set read_at = ? where user_id = ? and read_at is null").run(now(), userId).changes);
}

export function notificationPrefs(user: User) {
  return typesFor(user.role).map((type) => ({
    type,
    label: NOTIFICATION_TYPES[type].label,
    description: NOTIFICATION_TYPES[type].description,
    inApp: wantsInApp(user.id, type),
    ...(emailOffered(user.role, type) ? { email: emailChoice(user.id, type), urgent: URGENT_TYPES.includes(type) } : {}),
  }));
}

export function emailSettings(user: User) {
  if (user.role !== "owner") return null;
  const quiet = getQuietHours();
  const timeZone = getSettings().timeZone;
  return { available: mailEnabled(), quiet, quietNow: inQuietHours(now(), quiet, timeZone), timeZone };
}

export function setNotificationPref(user: User, type: unknown, change: { inApp?: unknown; email?: unknown }) {
  if (!isType(type) || !typesFor(user.role).includes(type)) throw badRequest("That kind of notification doesn't exist.");
  const { inApp, email } = change;
  if (inApp === undefined && email === undefined) throw badRequest("Say whether to show it: true or false.");
  if (inApp !== undefined && typeof inApp !== "boolean") throw badRequest("Say whether to show it: true or false.");
  if (email !== undefined) {
    if (typeof email !== "boolean") throw badRequest("Say whether to email it: true or false.");
    if (!emailOffered(user.role, type)) throw badRequest("Drey doesn't email this kind of notification.");
  }
  if (typeof inApp === "boolean") {
    getDb()
      .prepare("insert into notification_prefs (user_id, type, in_app) values (?, ?, ?) on conflict(user_id, type) do update set in_app = excluded.in_app")
      .run(user.id, type, inApp ? 1 : 0);
  }
  if (typeof email === "boolean") setEmailChoice(user.id, type, email, wantsInApp(user.id, type));
}

export function setQuiet(user: User, input: unknown) {
  if (user.role !== "owner") throw badRequest("Quiet hours are for the owner's emails.");
  if (!input || typeof input !== "object" || Array.isArray(input)) throw badRequest("Send quiet hours as on, start and end.");
  return setQuietHours(input as Record<string, unknown>);
}

const KEEP_OPENS = 50;

export function recordOpen(user: User, bucketId: number, key: string) {
  const d = getDb();
  const exists = d.prepare("select 1 from objects where bucket_id = ? and key = ?").get(bucketId, key);
  if (!exists) throw notFound("This file isn't in your storage any more.");
  const last = (d.prepare("select max(opened_at) as t from file_opens where user_id = ?").get(user.id) as { t: number | null }).t ?? 0;
  // Two opens in the same millisecond still keep their order.
  const at = Math.max(now(), last + 1);
  d.prepare(
    "insert into file_opens (user_id, bucket_id, key, opened_at) values (?, ?, ?, ?) on conflict(user_id, bucket_id, key) do update set opened_at = excluded.opened_at",
  ).run(user.id, bucketId, key, at);
  d.prepare(
    `delete from file_opens where user_id = ? and opened_at < (
       select opened_at from file_opens where user_id = ? order by opened_at desc limit 1 offset ?)`,
  ).run(user.id, user.id, KEEP_OPENS - 1);
}

type OpenRow = { bucket_id: number; key: string; opened_at: number; name: string; size: number; kind: string; thumb: string | null; bucket_name: string };

export function recentOpens(p: Principal, limit = 8) {
  const user = principalUser(p);
  if (!user) return [];
  const rows = getDb()
    .prepare(
      `select f.bucket_id, f.key, f.opened_at, o.name, o.size, o.kind, o.thumb, b.name as bucket_name
       from file_opens f join objects o on o.bucket_id = f.bucket_id and o.key = f.key join buckets b on b.id = f.bucket_id
       where f.user_id = ? order by f.opened_at desc limit ?`,
    )
    .all(user.id, KEEP_OPENS) as OpenRow[];
  return rows
    .filter((r) => roleAt(p, r.bucket_id, r.key) !== null)
    .slice(0, Math.min(Math.max(limit, 1), 24))
    .map((r) => ({
      bucketId: r.bucket_id,
      bucketName: r.bucket_name,
      key: r.key,
      name: r.name,
      size: r.size,
      kind: r.kind,
      folder: parentOf(r.key),
      thumb: !!r.thumb && !["fail", "none"].includes(r.thumb),
      openedAt: r.opened_at,
    }));
}

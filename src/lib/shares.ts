import { getDb, now, tx } from "./db";
import { hashPassword, randomToken, sha256, sign, verifyPassword } from "./crypto";
import { badRequest, conflict, forbidden, linkPaused, notFound, unauthorized } from "./errors";
import { createGuest, dreyName, getOwner, getUser, getUserByEmail, validateEmail, type User } from "./auth";
import { isActive, isPaused, linkUnlockValue, shareByLinkToken, type Principal, type Role, type ShareRow } from "./access";
import { getBucket } from "./buckets";
import { folderExists, folderStats, getObjectRow } from "./indexer";
import { nameOf } from "./paths";
import { mailEnabled, sendMail } from "./mail";
import { formatInZone, getSettings } from "./settings";
import { publicUrl } from "./config";
import { FILE_GONE, FOLDER_GONE } from "./share-target";
import { SHARED_ROOT } from "./link-view";
import { emitActivity } from "./webhooks";

export const SHARE_ROLES = ["viewer", "uploader", "editor"] as const;
export type ShareRole = (typeof SHARE_ROLES)[number];

export const ROLE_TEXT: Record<ShareRole, string> = {
  viewer: "Sees and downloads.",
  uploader: "Adds files, can't change or remove anything.",
  editor: "Adds, renames, moves and deletes.",
};

export type CreateShareInput = {
  bucketId: number;
  target: string;
  kind: "user" | "link";
  email?: string;
  role: string;
  endsAt: number;
  password?: string;
  message?: string;
  allowDownload?: boolean;
};

export function validateRole(role: string): ShareRole {
  if (!SHARE_ROLES.includes(role as ShareRole)) throw badRequest("Pick Viewer, Uploader or Editor.");
  return role as ShareRole;
}

export function validateEndsAt(endsAt: unknown): number {
  const t = Number(endsAt);
  if (!Number.isFinite(t)) throw badRequest("Every share needs an end date.");
  if (t <= now() + 60_000) throw badRequest("The end date has to be in the future.");
  if (t > now() + 5 * 365 * 86400_000) throw badRequest("Pick an end date within five years.");
  return Math.floor(t);
}

export function targetTypeOf(bucketId: number, target: string): ShareRow["target_type"] {
  if (target === "") return "bucket";
  if (target.endsWith("/")) {
    if (!folderExists(bucketId, target)) throw notFound(FOLDER_GONE);
    return "folder";
  }
  if (!getObjectRow(bucketId, target)) throw notFound(FILE_GONE);
  return "file";
}

export function inviteUrl(origin: string, token: string) {
  return `${origin}/invite/${token}`;
}

export const INVITE_LINK_MS = 7 * 86400_000;

// Only the hash is kept, so a link can be handed out once and never read back.
function issueInviteLink(shareId: number, opts: { replace?: boolean } = {}): string {
  const d = getDb();
  const at = now();
  if (opts.replace) d.prepare("update invite_links set replaced_at = ? where share_id = ? and replaced_at is null").run(at, shareId);
  d.prepare("delete from invite_links where share_id = ? and expires_at < ?").run(shareId, at - 30 * 86400_000);
  const token = randomToken(24);
  d.prepare("insert into invite_links (token_hash, share_id, created_at, expires_at) values (?, ?, ?, ?)").run(sha256(token), shareId, at, at + INVITE_LINK_MS);
  return token;
}

export function inviteLinkEndsAt(s: ShareRow): number | null {
  if (s.kind !== "user" || s.user_id || s.group_id || !s.invite_email) return null;
  const row = getDb().prepare("select max(expires_at) as ends from invite_links where share_id = ? and replaced_at is null").get(s.id) as { ends: number | null };
  return row.ends === null ? null : Math.min(row.ends, s.ends_at);
}

export function linkUrl(origin: string, token: string) {
  return `${origin}/l/${token}`;
}

export async function createShare(owner: User, input: CreateShareInput, origin: string) {
  const bucket = getBucket(input.bucketId);
  const role = validateRole(input.role);
  const endsAt = validateEndsAt(input.endsAt);
  const targetType = targetTypeOf(bucket.id, input.target);
  if (role === "uploader" && targetType === "file") throw badRequest("Uploader is for folders only. Pick Viewer or Editor for a file.");
  const message = input.message?.trim().slice(0, 1000) || null;
  const d = getDb();

  if (input.kind === "link") {
    const token = randomToken(24);
    const pw = input.password?.trim() ? hashPassword(input.password.trim()) : null;
    const r = d
      .prepare(
        "insert into shares (bucket_id, target, target_type, kind, link_token, password_hash, role, message, ends_at, created_by, created_at, allow_download) values (?, ?, ?, 'link', ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(bucket.id, input.target, targetType, token, pw, role, message, endsAt, owner.id, now(), input.allowDownload === false ? 0 : 1);
    return { share: getShare(Number(r.lastInsertRowid)), url: linkUrl(origin, token), emailed: false };
  }

  const email = validateEmail(input.email);
  if (email === owner.email.toLowerCase()) throw badRequest("That's your own email. You already see everything.");
  const existingUser = getUserByEmail(email);
  if (existingUser?.role === "owner") throw badRequest("That's the owner's email.");

  const existing = d
    .prepare(
      "select * from shares where kind = 'user' and bucket_id = ? and target = ? and stopped_at is null and (user_id = ? or invite_email = ?)",
    )
    .get(bucket.id, input.target, existingUser?.id ?? -1, email) as ShareRow | undefined;
  let inviteToken: string | null = null;
  let shareId: number;
  if (existing) {
    shareId = existing.id;
    d.prepare("update shares set role = ?, ends_at = ?, reminded_at = null, ended_sent_at = null, message = coalesce(?, message) where id = ?").run(role, endsAt, message, existing.id);
    if (!existing.user_id) inviteToken = issueInviteLink(existing.id);
  } else {
    const r = d
      .prepare(
        "insert into shares (bucket_id, target, target_type, kind, user_id, invite_email, role, message, ends_at, created_by, created_at) values (?, ?, ?, 'user', ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(bucket.id, input.target, targetType, existingUser?.id ?? null, email, role, message, endsAt, owner.id, now());
    shareId = Number(r.lastInsertRowid);
    if (!existingUser) inviteToken = issueInviteLink(shareId);
  }
  const share = getShare(shareId);
  const url = inviteToken ? inviteUrl(origin, inviteToken) : `${origin}/signin`;
  const what = targetLabel(bucket.name, input.target);
  const emailed = await sendMail(
    email,
    `${owner.name} shared “${what}” with you`,
    [
      `${owner.name} shared “${what}” on ${dreyName()} with you as ${role}.`,
      `Access ends ${formatInZone(endsAt)}.`,
      message ? `\n“${message}”\n` : "",
      inviteToken ? `Set up your guest account: ${url}\nThis link works for 7 days.` : `Sign in to see it: ${url}`,
    ].join("\n"),
  );
  return { share, url, emailed };
}

export function targetLabel(bucketName: string, target: string) {
  return target === "" ? bucketName : nameOf(target);
}

export function getShare(id: number): ShareRow {
  const s = getDb().prepare("select * from shares where id = ?").get(id) as ShareRow | undefined;
  if (!s) throw notFound("That share doesn't exist.");
  return s;
}

export type ShareStatus = "active" | "pending" | "ending" | "paused" | "ended" | "stopped";

const ENDING_SOON_MS = 7 * 86400_000;

export function isEndingSoon(s: ShareRow, at = now()): boolean {
  return !s.stopped_at && !isPaused(s) && s.ends_at > at && s.ends_at - at < ENDING_SOON_MS;
}

export function shareStatus(s: ShareRow, at = now()): ShareStatus {
  if (s.stopped_at) return "stopped";
  if (s.ends_at <= at) return "ended";
  if (isPaused(s)) return "paused";
  if (s.kind === "user" && !s.user_id && !s.group_id) return "pending";
  if (isEndingSoon(s, at)) return "ending";
  return "active";
}

type ShareListRow = ShareRow & { bucket_name?: string; user_name?: string | null; user_email?: string | null; group_name?: string | null; invite_link_ends?: number | null };

export function publicShare(s: ShareListRow, origin: string) {
  return {
    id: s.id,
    bucketId: s.bucket_id,
    bucketName: s.bucket_name,
    target: s.target,
    targetType: s.target_type,
    targetName: s.bucket_name ? targetLabel(s.bucket_name, s.target) : nameOf(s.target),
    kind: s.kind,
    role: s.role,
    endsAt: s.ends_at,
    createdAt: s.created_at,
    stoppedAt: s.stopped_at,
    pausedAt: isPaused(s) ? s.paused_at! : null,
    status: shareStatus(s),
    endingSoon: isEndingSoon(s),
    hasPassword: !!s.password_hash,
    allowDownload: s.allow_download !== 0,
    lastUsedAt: s.last_used_at ?? null,
    views: s.kind === "link" ? (s.view_count ?? 0) : null,
    downloads: s.kind === "link" ? (s.download_count ?? 0) : null,
    lastViewedAt: s.kind === "link" ? (s.last_viewed_at ?? null) : null,
    statsSince: s.kind === "link" ? (s.stats_since ?? s.created_at) : null,
    message: s.message,
    url: s.kind === "link" && s.link_token ? linkUrl(origin, s.link_token) : null,
    person: s.kind !== "user" ? null : s.group_id ? { id: null, name: s.group_name ?? "Group", email: null } : { id: s.user_id, name: s.user_name ?? null, email: s.user_email ?? s.invite_email },
    invite: s.kind === "user" && !s.user_id && !s.group_id && s.invite_email ? { endsAt: s.invite_link_ends !== undefined ? s.invite_link_ends : inviteLinkEndsAt(s), byEmail: mailEnabled() } : null,
    group: s.group_id ? { id: s.group_id, name: s.group_name ?? "Group" } : null,
  };
}

export function listShares(filter: { bucketId?: number; target?: string; userId?: number; includeEnded?: boolean } = {}) {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (filter.bucketId) (where.push("s.bucket_id = ?"), args.push(filter.bucketId));
  if (filter.target !== undefined) (where.push("s.target = ?"), args.push(filter.target));
  if (filter.userId) (where.push("(s.user_id = ? or s.group_id in (select group_id from people_group_members where user_id = ?))"), args.push(filter.userId, filter.userId));
  if (!filter.includeEnded) (where.push("s.stopped_at is null and s.ends_at > ?"), args.push(now()));
  return getDb()
    .prepare(
      `select s.*, b.name as bucket_name, u.name as user_name, u.email as user_email, g.name as group_name from shares s
       join buckets b on b.id = s.bucket_id left join users u on u.id = s.user_id left join people_groups g on g.id = s.group_id
       ${where.length ? "where " + where.join(" and ") : ""} order by s.ends_at`,
    )
    .all(...args) as (ShareRow & { bucket_name: string; user_name: string | null; user_email: string | null; group_name: string | null })[];
}

export const RECENTLY_ENDED_MS = 30 * 86400_000;

// Person-to-person shares, live or ended within the last 30 days so they can still be extended, with each invite link's end in the same query.
export function recentPeopleShares() {
  const rows = getDb()
    .prepare(
      `select s.*, b.name as bucket_name, u.name as user_name, u.email as user_email, g.name as group_name, il.ends as invite_link_ends from shares s
       join buckets b on b.id = s.bucket_id left join users u on u.id = s.user_id left join people_groups g on g.id = s.group_id
       left join (select share_id, max(expires_at) as ends from invite_links where replaced_at is null group by share_id) il on il.share_id = s.id
       where s.kind = 'user' and s.stopped_at is null and s.ends_at > ? order by b.name collate nocase, s.target, s.id`,
    )
    .all(now() - RECENTLY_ENDED_MS) as (ShareRow & { bucket_name: string; user_name: string | null; user_email: string | null; group_name: string | null; invite_link_ends: number | null })[];
  return rows.map((r) => ({ ...r, invite_link_ends: r.invite_link_ends === null ? null : Math.min(r.invite_link_ends, r.ends_at) }));
}

export function ancestorShares(bucketId: number, target: string) {
  return listShares({ bucketId }).filter((s) => s.target !== target && !isPaused(s) && (s.target_type === "bucket" || (s.target_type === "folder" && target.startsWith(s.target))));
}

export function endingSoonCount(): number {
  const r = getDb()
    .prepare("select count(*) as n from shares where stopped_at is null and paused_at is null and ends_at > ? and ends_at < ?")
    .get(now(), now() + ENDING_SOON_MS) as { n: number };
  return r.n;
}

export function updateShare(id: number, patch: { endsAt?: number; role?: string; password?: string | null; allowDownload?: boolean; paused?: boolean }) {
  const s = getShare(id);
  if (s.stopped_at) throw badRequest("This share was stopped. Make a new one instead.");
  if (patch.paused !== undefined && s.kind !== "link") throw badRequest("Only links can be paused. Change the end date or stop sharing instead.");
  if (patch.paused && !s.paused_at && s.ends_at <= now() && patch.endsAt === undefined) throw badRequest("This link has already ended. Extend it first.");
  const d = getDb();
  return tx(() => {
    if (patch.paused === true && !s.paused_at) d.prepare("update shares set paused_at = ? where id = ?").run(now(), id);
    if (patch.paused === false && s.paused_at) d.prepare("update shares set paused_at = null where id = ?").run(id);
    if (patch.endsAt !== undefined) d.prepare("update shares set ends_at = ?, reminded_at = null, ended_sent_at = null where id = ?").run(validateEndsAt(patch.endsAt), id);
    if (patch.role !== undefined) {
      const role = validateRole(patch.role);
      if (role === "uploader" && s.target_type === "file") throw badRequest("Uploader is for folders only.");
      d.prepare("update shares set role = ? where id = ?").run(role, id);
    }
    if (patch.allowDownload !== undefined) d.prepare("update shares set allow_download = ? where id = ?").run(patch.allowDownload ? 1 : 0, id);
    if (patch.password !== undefined && s.kind === "link") {
      d.prepare("update shares set password_hash = ? where id = ?").run(patch.password ? hashPassword(patch.password) : null, id);
    }
    return getShare(id);
  });
}

export function announceEndedShares(): number {
  const d = getDb();
  const at = now();
  const ended = d
    .prepare(
      `select s.*, b.name as bucket_name from shares s join buckets b on b.id = s.bucket_id
       where s.stopped_at is null and s.ended_sent_at is null and s.ends_at <= ? and s.ends_at > ?`,
    )
    .all(at, at - 86400_000) as (ShareRow & { bucket_name: string })[];
  for (const s of ended) {
    d.prepare("update shares set ended_sent_at = ? where id = ?").run(at, s.id);
    emitActivity("share.expire", { actor: "Worker", source: "worker", storage: s.bucket_name, path: s.target, detail: { reason: "ended", role: s.role, endedAt: s.ends_at } });
  }
  return ended.length;
}

export function stopShare(id: number) {
  getShare(id);
  getDb().prepare("update shares set stopped_at = ? where id = ? and stopped_at is null").run(now(), id);
}

export type InviteState = "ok" | "ended" | "stopped" | "used" | "replaced" | "expired" | "unknown";

export function inviteByToken(token: string): { state: InviteState; share: ShareRow | null; linkEndsAt: number | null } {
  const link = getDb().prepare("select share_id, expires_at, replaced_at from invite_links where token_hash = ?").get(sha256(token)) as
    | { share_id: number; expires_at: number; replaced_at: number | null }
    | undefined;
  const s = link && (getDb().prepare("select * from shares where id = ?").get(link.share_id) as ShareRow | undefined);
  if (!link || !s) return { state: "unknown", share: null, linkEndsAt: null };
  const linkEndsAt = Math.min(link.expires_at, s.ends_at);
  const state: InviteState = s.stopped_at
    ? "stopped"
    : s.ends_at <= now()
      ? "ended"
      : s.invite_used_at || s.user_id
        ? "used"
        : link.replaced_at
          ? "replaced"
          : link.expires_at <= now()
            ? "expired"
            : "ok";
  return { state, share: s, linkEndsAt };
}

// A link that can't be used says nothing about who owns this Drey or what was shared.
export function invitePublicInfo(token: string) {
  const { state, share, linkEndsAt } = inviteByToken(token);
  if (state !== "ok" || !share) return { state: state === "replaced" ? ("replaced" as const) : ("invalid" as const) };
  const owner = getOwner();
  const bucket = getBucket(share.bucket_id);
  const stats = share.target_type === "file" ? null : folderStats(bucket.id, share.target);
  return {
    state,
    dreyName: dreyName(),
    ownerName: owner?.name ?? "The owner",
    linkEndsAt: linkEndsAt ?? share.ends_at,
    email: share.invite_email,
    targetName: targetLabel(bucket.name, share.target),
    targetType: share.target_type,
    role: share.role,
    roleText: ROLE_TEXT[share.role as ShareRole],
    endsAt: share.ends_at,
    message: share.message,
    stats: stats ? { photos: stats.kinds.image ?? 0, videos: stats.kinds.video ?? 0, items: stats.items } : null,
  };
}

export function acceptInvite(token: string, input: { name: string; password: string }): { user: User; share: ShareRow } {
  const { state, share } = inviteByToken(token);
  if (state === "replaced") throw badRequest("This invitation was replaced by a newer one. Use the latest link you were sent.", "invite_replaced");
  if (state !== "ok" || !share) throw badRequest("This invitation isn't valid. Ask the person who invited you for a new one.", "invite_invalid");
  return tx(() => {
    const user = createGuest({ email: share.invite_email!, name: input.name, password: input.password });
    const d = getDb();
    d.prepare("update shares set user_id = ?, invite_used_at = ? where id = ?").run(user.id, now(), share.id);
    d.prepare("update shares set user_id = ?, invite_used_at = ? where kind = 'user' and user_id is null and invite_email = ? and stopped_at is null").run(
      user.id,
      now(),
      share.invite_email,
    );
    return { user, share: getShare(share.id) };
  });
}

export function sharedWith(userId: number) {
  return listShares({ userId });
}

export function linkPublicInfo(token: string) {
  const share = shareByLinkToken(token);
  const owner = getOwner();
  if (!share) return { state: "unknown" as const, dreyName: dreyName(), ownerName: null };
  const state = share.stopped_at ? "stopped" : share.ends_at <= now() ? "ended" : isPaused(share) ? "paused" : "ok";
  const bucket = getBucket(share.bucket_id);
  return {
    state,
    ...(state === "paused" ? { pausedAt: share.paused_at, ownerEmail: owner?.email ?? null } : {}),
    dreyName: dreyName(),
    ownerName: owner?.name ?? null,
    shareId: share.id,
    bucketId: bucket.id,
    target: state === "ok" ? share.target : null,
    targetName: targetLabel(SHARED_ROOT, share.target),
    targetType: share.target_type,
    role: share.role as Role,
    endsAt: share.ends_at,
    needsPassword: !!share.password_hash,
    message: share.message,
  };
}

export function unlockLink(token: string, password: string): { cookieName: string; value: string; share: ShareRow } {
  const share = shareByLinkToken(token);
  if (!share || !isActive(share)) throw forbidden("This link has ended.");
  if (isPaused(share)) throw linkPaused();
  if (share.password_hash && !verifyPassword(String(password ?? ""), share.password_hash)) throw unauthorized("That password isn't right.");
  return { cookieName: `drey_link_${share.id}`, value: sign(linkUnlockValue(share)), share };
}

export const LINK_VISIT_SECONDS = 30 * 60;
export const linkVisitCookieName = (shareId: number) => `drey_visit_${shareId}`;

export function countLinkView(shareId: number) {
  getDb().prepare("update shares set view_count = view_count + 1, last_viewed_at = ? where id = ? and kind = 'link'").run(now(), shareId);
}

export function countLinkDownload(p: Principal) {
  if (p.type !== "link" || p.byOwner || !p.unlocked || p.share.id < 1) return;
  getDb().prepare("update shares set download_count = download_count + 1 where id = ? and kind = 'link'").run(p.share.id);
}

export function ensureNotSharedTwice(bucketId: number, target: string, userId: number) {
  const s = getDb().prepare("select id from shares where bucket_id = ? and target = ? and user_id = ? and stopped_at is null and ends_at > ?").get(bucketId, target, userId, now());
  if (s) throw conflict("This person already has access here.");
}

export function guestDetails(id: number) {
  const user = getUser(id);
  if (!user || user.role !== "guest") throw notFound("That person isn't a guest here.");
  return user;
}

export async function resendInvite(id: number, owner: User, origin: string) {
  const s = getShare(id);
  if (s.kind !== "user" || s.user_id || !s.invite_email) throw badRequest("Only invites that haven't been accepted can be sent again.");
  if (!isActive(s)) throw badRequest("This share has ended. Extend it first.");
  const url = inviteUrl(origin, issueInviteLink(id, { replace: true }));
  const bucket = getBucket(s.bucket_id);
  const emailed = await sendMail(
    s.invite_email,
    `${owner.name} shared “${targetLabel(bucket.name, s.target)}” with you`,
    `${owner.name} shared “${targetLabel(bucket.name, s.target)}” on ${dreyName()} with you as ${s.role}.\nAccess ends ${formatInZone(s.ends_at)}.\n\nSet up your guest account: ${url}\nThis link works for 7 days. Earlier links have stopped working.`,
  );
  return { url, emailed, endsAt: inviteLinkEndsAt(s) };
}

// One more link for the same invite; the ones already handed out keep working.
export function copyInviteLink(id: number, origin: string) {
  const s = getShare(id);
  if (s.kind !== "user" || s.user_id || !s.invite_email) throw badRequest("Only invites that haven't been accepted have a link.");
  if (!isActive(s)) throw badRequest("This share has ended. Extend it first.");
  const url = inviteUrl(origin, issueInviteLink(id));
  return { url, endsAt: inviteLinkEndsAt(s) };
}

export async function sendShareReminders() {
  if (!getSettings().reminders || !mailEnabled()) return 0;
  const due = getDb()
    .prepare(
      `select s.*, b.name as bucket_name, u.email as user_email, u.name as user_name from shares s join buckets b on b.id = s.bucket_id join users u on u.id = s.user_id
       where s.kind = 'user' and s.stopped_at is null and s.reminded_at is null and s.ends_at > ? and s.ends_at < ?`,
    )
    .all(now(), now() + 3 * 86400_000) as (ShareRow & { bucket_name: string; user_email: string; user_name: string })[];
  const owner = getOwner();
  let sent = 0;
  for (const s of due) {
    const ok = await sendMail(
      s.user_email,
      `Your access to “${targetLabel(s.bucket_name, s.target)}” ends soon`,
      `Hi ${s.user_name},\n\nYour access to “${targetLabel(s.bucket_name, s.target)}” on ${dreyName()} ends ${formatInZone(s.ends_at)}.\nDownload anything you want to keep, or ask ${owner?.name ?? "the owner"} to extend it.\n\n${publicUrl()}/shared`,
    );
    if (ok) sent++;
    getDb().prepare("update shares set reminded_at = ? where id = ?").run(now(), s.id);
  }
  const groupDue = getDb()
    .prepare(
      `select s.*, b.name as bucket_name from shares s join buckets b on b.id = s.bucket_id
       where s.group_id is not null and s.stopped_at is null and s.reminded_at is null and s.ends_at > ? and s.ends_at < ?`,
    )
    .all(now(), now() + 3 * 86400_000) as (ShareRow & { bucket_name: string })[];
  for (const s of groupDue) {
    const members = getDb()
      .prepare("select u.email, u.name from people_group_members m join users u on u.id = m.user_id where m.group_id = ?")
      .all(s.group_id!) as { email: string; name: string }[];
    for (const m of members) {
      const ok = await sendMail(
        m.email,
        `Your access to “${targetLabel(s.bucket_name, s.target)}” ends soon`,
        `Hi ${m.name},\n\nYour access to “${targetLabel(s.bucket_name, s.target)}” on ${dreyName()} ends ${formatInZone(s.ends_at)}.\nDownload anything you want to keep, or ask ${owner?.name ?? "the owner"} to extend it.\n\n${publicUrl()}/shared`,
      );
      if (ok) sent++;
    }
    getDb().prepare("update shares set reminded_at = ? where id = ?").run(now(), s.id);
  }
  return sent;
}

import { getDb, getMeta, now, setMeta, tx } from "./db";
import { badRequest, HttpError, notFound } from "./errors";
import { dreyName, getOwner, validateEmail, type User } from "./auth";
import { shareByLinkToken, type ShareRow } from "./access";
import { getBucket } from "./buckets";
import { createShare, getShare, stopShare, targetLabel } from "./shares";
import { mailEnabled, sendMail } from "./mail";
import { publicUrl } from "./config";
import { normalizePrefix } from "./paths";
import { markRequestNotificationsRead, notifyAccessRequest } from "./notifications";
import { ipHash, refuseIfBlocked, reportAddress } from "./blocked-addresses";

export { ipHash };

const HOUR = 3600_000;
const DAY = 24 * HOUR;

export const REVIEW_EVERY = [0, 30, 60, 90, 180, 365] as const;
export const SNOOZE_DAYS = [1, 7, 30] as const;
export const REPORT_REASONS = ["private", "harmful", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

const REASON_TEXT: Record<ReportReason, string> = {
  private: "It has my private photos",
  harmful: "It’s harmful or illegal",
  other: "Something else",
};

const tooMany = (msg: string) => new HttpError(429, msg, "rate_limited");

function countSince(sql: string, ...args: (string | number)[]): number {
  return (
    getDb()
      .prepare(sql)
      .get(...args) as { n: number }
  ).n;
}

function cleanText(v: unknown, max: number): string | null {
  const t = typeof v === "string" ? v.trim().slice(0, max) : "";
  return t || null;
}

function targetTypeOf(target: string): ShareRow["target_type"] {
  if (target === "") return "bucket";
  return target.endsWith("/") ? "folder" : "file";
}

export type RequestRow = {
  id: number;
  bucket_id: number;
  target: string;
  target_type: ShareRow["target_type"];
  user_id: number | null;
  via_share_id: number | null;
  name: string;
  email: string;
  message: string | null;
  status: "open" | "approved" | "declined";
  created_at: number;
  decided_at: number | null;
  share_id: number | null;
  seen_at: number | null;
};

export type AskInput = { bucketId?: number; target?: string; linkToken?: string; name?: string; email?: string; message?: string };

export function askForAccess(user: User | null, input: AskInput, ip: string): { request: RequestRow; created: boolean } {
  if (user?.role === "owner") throw badRequest("You’re the owner. You already see everything.");
  const message = cleanText(input.message, 1000);
  let bucketId: number;
  let target: string;
  let viaShare: number | null = null;
  if (input.linkToken) {
    refuseIfBlocked(ip);
    const share = shareByLinkToken(input.linkToken);
    if (!share) throw notFound("That link doesn’t exist.");
    bucketId = share.bucket_id;
    target = share.target;
    viaShare = share.id;
  } else {
    if (!user) throw new HttpError(401, "Sign in to ask for access.", "unauthorized");
    bucketId = Number(input.bucketId);
    if (!Number.isInteger(bucketId) || bucketId <= 0) throw badRequest("Say which folder or file you need.");
    const raw = typeof input.target === "string" ? input.target : "";
    target = raw === "" || raw.endsWith("/") ? normalizePrefix(raw) : raw.replace(/^\/+/, "");
  }
  getBucket(bucketId);
  const name = user ? user.name : cleanText(input.name, 80);
  if (!name) throw badRequest("Add your name so the owner knows who’s asking.");
  const email = user ? user.email.toLowerCase() : validateEmail(input.email);
  const owner = getOwner();
  if (owner && email === owner.email.toLowerCase()) throw badRequest("That’s the owner’s email. Sign in instead.");

  const hash = ipHash(ip);
  const since = now() - HOUR;
  const recent = user
    ? countSince("select count(*) as n from access_requests where user_id = ? and created_at > ?", user.id, since)
    : countSince("select count(*) as n from access_requests where ip_hash = ? and user_id is null and created_at > ?", hash, since);
  if (recent >= (user ? 10 : 5)) throw tooMany("You’ve asked a lot in the last hour. Try again later.");
  if (viaShare && countSince("select count(*) as n from access_requests where via_share_id = ? and created_at > ?", viaShare, now() - DAY) >= 30)
    throw tooMany("Many people asked through this link today. Try again tomorrow, or ask the owner directly.");

  const d = getDb();
  const open = (
    user
      ? d.prepare("select * from access_requests where status = 'open' and bucket_id = ? and target = ? and user_id = ?").get(bucketId, target, user.id)
      : d
          .prepare("select * from access_requests where status = 'open' and bucket_id = ? and target = ? and email = ? and user_id is null and ip_hash = ?")
          .get(bucketId, target, email, hash)
  ) as RequestRow | undefined;
  if (open) {
    d.prepare("update access_requests set message = coalesce(?, message), created_at = ? where id = ?").run(message, now(), open.id);
    return { request: getRequest(open.id), created: false };
  }
  const r = d
    .prepare(
      "insert into access_requests (bucket_id, target, target_type, user_id, via_share_id, name, email, message, ip_hash, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(bucketId, target, targetTypeOf(target), user?.id ?? null, viaShare, name, email, message, hash, now());
  return { request: getRequest(Number(r.lastInsertRowid)), created: true };
}

export async function notifyOwnerOfRequest(req: RequestRow) {
  // The owner hears through the notification centre and, if they chose it, a batched email.
  notifyAccessRequest(req);
  return true;
}

export function getRequest(id: number): RequestRow {
  const r = getDb().prepare("select * from access_requests where id = ?").get(id) as RequestRow | undefined;
  if (!r) throw notFound("That request doesn’t exist.");
  return r;
}

export function publicRequest(r: RequestRow & { bucket_name?: string }) {
  const bucketName = r.bucket_name ?? getBucket(r.bucket_id).name;
  return {
    id: r.id,
    bucketId: r.bucket_id,
    bucketName,
    target: r.target,
    targetType: r.target_type,
    targetName: targetLabel(bucketName, r.target),
    name: r.name,
    email: r.email,
    message: r.message,
    status: r.status,
    guest: r.user_id !== null,
    viaLink: r.via_share_id !== null,
    createdAt: r.created_at,
    decidedAt: r.decided_at,
    shareId: r.share_id,
  };
}

export function listRequests() {
  return getDb()
    .prepare(
      `select r.*, b.name as bucket_name from access_requests r join buckets b on b.id = r.bucket_id
       where r.status = 'open' or r.decided_at > ? order by r.status = 'open' desc, coalesce(r.decided_at, r.created_at) desc limit 200`,
    )
    .all(now() - 30 * DAY) as (RequestRow & { bucket_name: string })[];
}

export function myRequests(userId: number) {
  return getDb()
    .prepare(
      "select r.*, b.name as bucket_name from access_requests r join buckets b on b.id = r.bucket_id where r.user_id = ? order by r.created_at desc limit 50",
    )
    .all(userId) as (RequestRow & { bucket_name: string })[];
}

// The owner's answers this person has not yet been shown, for a page that draws them straight away.
export function unseenAnswers(userId: number) {
  return myRequests(userId)
    .filter((r) => r.status !== "open" && !r.seen_at)
    .map((r) => ({ id: r.id, status: r.status as "approved" | "declined", targetName: targetLabel(r.bucket_name, r.target), decidedAt: r.decided_at }));
}

export function markRequestsSeen(userId: number, ids: number[]) {
  const stmt = getDb().prepare("update access_requests set seen_at = ? where id = ? and user_id = ? and status != 'open'");
  for (const id of ids.slice(0, 100)) stmt.run(now(), id, userId);
}

export async function approveRequest(owner: User, id: number, input: { role: string; endsAt: number }, origin: string) {
  const req = getRequest(id);
  const answered = () => badRequest(req.status === "approved" ? "You already said yes to this." : "You already said no to this.");
  if (req.status !== "open") throw answered();
  const d = getDb();
  // Claim the request before the async invite so a double click can't create two shares.
  if (!d.prepare("update access_requests set status = 'approved', decided_at = ? where id = ? and status = 'open'").run(now(), id).changes) throw answered();
  let r: Awaited<ReturnType<typeof createShare>>;
  try {
    r = await createShare(
      owner,
      { bucketId: req.bucket_id, target: req.target, kind: "user", email: req.email, role: input.role, endsAt: input.endsAt },
      origin,
    );
  } catch (err) {
    d.prepare("update access_requests set status = 'open', decided_at = null where id = ?").run(id);
    throw err;
  }
  d.prepare("update access_requests set share_id = ? where id = ?").run(r.share.id, id);
  markRequestNotificationsRead(id);
  return { request: getRequest(id), share: r.share, url: r.url, emailed: r.emailed };
}

export async function declineRequest(owner: User, id: number) {
  const req = getRequest(id);
  if (!getDb().prepare("update access_requests set status = 'declined', decided_at = ? where id = ? and status = 'open'").run(now(), id).changes)
    throw badRequest("This request was already answered.");
  markRequestNotificationsRead(id);
  const what = targetLabel(getBucket(req.bucket_id).name, req.target);
  const emailed = await sendMail(
    req.email,
    `About your request for “${what}”`,
    `Hi ${req.name},\n\n${owner.name} isn’t sharing “${what}” on ${dreyName()} right now. If you think this is a mistake, ask them directly.`,
  );
  return { request: getRequest(id), emailed };
}

export type ReportRow = {
  id: number;
  share_id: number;
  reason: ReportReason;
  details: string | null;
  email: string | null;
  status: "open" | "dismissed" | "paused" | "ended";
  created_at: number;
  handled_at: number | null;
};

export function reportLink(token: string, input: { reason: unknown; details?: unknown; email?: unknown }, ip: string): { report: ReportRow; share: ShareRow } {
  refuseIfBlocked(ip);
  const share = shareByLinkToken(token);
  if (!share) throw notFound("That link doesn’t exist.");
  if (share.stopped_at || share.ends_at <= now()) throw badRequest("This link has already ended, so nobody can open it.");
  const reason = String(input.reason ?? "") as ReportReason;
  if (!REPORT_REASONS.includes(reason)) throw badRequest("Pick what’s wrong.");
  const details = cleanText(input.details, 2000);
  if (reason === "other" && !details) throw badRequest("Tell the owner what’s wrong in a few words.");
  const rawEmail = typeof input.email === "string" ? input.email.trim() : "";
  const email = rawEmail ? validateEmail(rawEmail) : null;
  const hash = ipHash(ip);
  if (countSince("select count(*) as n from abuse_reports where ip_hash = ? and created_at > ?", hash, now() - HOUR) >= 5)
    throw tooMany("You’ve sent several reports in the last hour. Try again later.");
  if (countSince("select count(*) as n from abuse_reports where share_id = ? and created_at > ?", share.id, now() - DAY) >= 30)
    throw tooMany("This link has had many reports today. The owner has been told.");
  const r = getDb()
    .prepare("insert into abuse_reports (share_id, reason, details, email, ip_hash, created_at) values (?, ?, ?, ?, ?, ?)")
    .run(share.id, reason, details, email, hash, now());
  return { report: getReport(Number(r.lastInsertRowid)), share };
}

export async function notifyOwnerOfReport(report: ReportRow, share: ShareRow) {
  const owner = getOwner();
  if (!owner || !mailEnabled()) return false;
  const what = targetLabel(getBucket(share.bucket_id).name, share.target);
  return sendMail(
    owner.email,
    `Someone reported your link to “${what}”`,
    [
      `Someone reported your public link to “${what}” on ${dreyName()}.`,
      `Reason: ${REASON_TEXT[report.reason]}`,
      report.details ? `\n“${report.details}”\n` : "",
      report.email ? `They left an email: ${report.email}` : "",
      `Look and pause the link here: ${publicUrl()}/access/reports`,
    ].join("\n"),
  );
}

export function getReport(id: number): ReportRow {
  const r = getDb().prepare("select * from abuse_reports where id = ?").get(id) as ReportRow | undefined;
  if (!r) throw notFound("That report doesn’t exist.");
  return r;
}

type ReportJoined = ReportRow & {
  ip_hash: string | null;
  bucket_id: number;
  target: string;
  target_type: string;
  link_token: string | null;
  paused_at: number | null;
  stopped_at: number | null;
  ends_at: number;
  bucket_name: string;
};

export function listReports(origin: string) {
  const rows = getDb()
    .prepare(
      `select r.*, s.bucket_id, s.target, s.target_type, s.link_token, s.paused_at, s.stopped_at, s.ends_at, b.name as bucket_name
       from abuse_reports r join shares s on s.id = r.share_id join buckets b on b.id = s.bucket_id
       where r.status = 'open' or r.handled_at > ? order by r.status = 'open' desc, r.created_at desc limit 200`,
    )
    .all(now() - 30 * DAY) as ReportJoined[];
  return rows.map((r) => ({
    id: r.id,
    shareId: r.share_id,
    reason: r.reason,
    reasonText: REASON_TEXT[r.reason],
    details: r.details,
    email: r.email,
    status: r.status,
    createdAt: r.created_at,
    handledAt: r.handled_at,
    targetName: targetLabel(r.bucket_name, r.target),
    targetType: r.target_type,
    bucketName: r.bucket_name,
    target: r.target,
    address: reportAddress(r.ip_hash),
    link: {
      url: r.link_token ? `${origin}/l/${r.link_token}` : null,
      state: r.stopped_at ? "stopped" : r.ends_at <= now() ? "ended" : r.paused_at ? "paused" : "active",
      endsAt: r.ends_at,
    },
  }));
}

function linkShare(id: number): ShareRow {
  const s = getShare(id);
  if (s.kind !== "link") throw badRequest("Only links can be paused.");
  return s;
}

export function pauseLink(shareId: number) {
  const s = linkShare(shareId);
  if (s.stopped_at || s.ends_at <= now()) throw badRequest("This link has already ended.");
  tx(() => {
    getDb().prepare("update shares set paused_at = coalesce(paused_at, ?) where id = ?").run(now(), s.id);
    getDb().prepare("update abuse_reports set status = 'paused', handled_at = ? where share_id = ? and status = 'open'").run(now(), s.id);
  });
  return getShare(s.id);
}

export function resumeLink(shareId: number) {
  const s = linkShare(shareId);
  if (s.stopped_at || s.ends_at <= now()) throw badRequest("This link has already ended. Make a new one instead.");
  getDb().prepare("update shares set paused_at = null where id = ?").run(s.id);
  return getShare(s.id);
}

export function endLink(shareId: number) {
  const s = linkShare(shareId);
  tx(() => {
    stopShare(s.id);
    getDb().prepare("update abuse_reports set status = 'ended', handled_at = ? where share_id = ? and status in ('open', 'paused')").run(now(), s.id);
  });
  return getShare(s.id);
}

export function dismissReport(id: number) {
  const r = getReport(id);
  if (r.status !== "open") throw badRequest("This report was already handled.");
  getDb().prepare("update abuse_reports set status = 'dismissed', handled_at = ? where id = ?").run(now(), id);
  return getReport(id);
}

export type ReviewItem = {
  id: string;
  kind: "person" | "link" | "token";
  name: string;
  email: string | null;
  targetName: string;
  bucketName: string | null;
  role: string;
  status: "active" | "pending" | "ending" | "paused";
  createdAt: number;
  endsAt: number | null;
  lastUsedAt: number | null;
  opens: number | null;
  unused: boolean;
  reviewed: boolean;
  url: string | null;
};

export function reviewSettings() {
  const raw = Number(getMeta("access_review_every_days") ?? 90);
  const everyDays = (REVIEW_EVERY as readonly number[]).includes(raw) ? raw : 90;
  const doneAt = Number(getMeta("access_review_done_at")) || null;
  const from = doneAt ?? getOwner()?.created_at ?? now();
  const dueAt = everyDays ? from + everyDays * DAY : null;
  const snoozed = Number(getMeta("access_review_snoozed_until")) || 0;
  const snoozedUntil = dueAt !== null && dueAt <= now() && snoozed > now() ? snoozed : null;
  return { everyDays, doneAt, dueAt, due: dueAt !== null && dueAt <= now() && !snoozedUntil, snoozedUntil };
}

export function snoozeReview(days: number) {
  if (!(SNOOZE_DAYS as readonly number[]).includes(days)) throw badRequest("Pick when to be reminded: tomorrow, in a week or in a month.");
  const s = reviewSettings();
  if (s.dueAt === null || s.dueAt > now()) throw badRequest("No review is due yet, so there’s nothing to put off.");
  setMeta("access_review_snoozed_until", String(now() + days * DAY));
  return reviewSettings();
}

export function unsnoozeReview() {
  setMeta("access_review_snoozed_until", "");
  return reviewSettings();
}

export function setReviewEvery(days: number) {
  if (!(REVIEW_EVERY as readonly number[]).includes(days)) throw badRequest("Pick how often to review: every 30, 60, 90, 180 or 365 days, or never.");
  setMeta("access_review_every_days", String(days));
  setMeta("access_review_reminded_at", "");
  setMeta("access_review_snoozed_until", "");
  return reviewSettings();
}

function isUnused(createdAt: number, lastUsedAt: number | null) {
  return lastUsedAt ? lastUsedAt < now() - 90 * DAY : createdAt < now() - 14 * DAY;
}

export function reviewItems(origin: string): { items: ReviewItem[]; ended: number } {
  const { doneAt } = reviewSettings();
  const round = doneAt ?? 0;
  const d = getDb();
  const marks = new Map(
    (d.prepare("select item, action, at from access_review_marks where at > ?").all(round) as { item: string; action: string; at: number }[]).map((m) => [
      m.item,
      m,
    ]),
  );
  const shares = d
    .prepare(
      `select s.*, b.name as bucket_name, u.name as user_name, u.email as user_email from shares s
       join buckets b on b.id = s.bucket_id left join users u on u.id = s.user_id
       where s.stopped_at is null and s.ends_at > ? order by coalesce(s.last_used_at, 0), s.created_at`,
    )
    .all(now()) as (ShareRow & { bucket_name: string; user_name: string | null; user_email: string | null })[];
  const tokens = d
    .prepare(
      "select t.*, b.name as bucket_name from api_tokens t left join buckets b on b.id = t.bucket_id where t.revoked_at is null order by coalesce(t.last_used_at, 0), t.created_at",
    )
    .all() as { id: number; name: string; role: string; prefix: string; bucket_name: string | null; created_at: number; last_used_at: number | null }[];
  const items: ReviewItem[] = [
    ...shares.map((s): ReviewItem => {
      const id = `share:${s.id}`;
      const person = s.kind === "user";
      return {
        id,
        kind: person ? "person" : "link",
        name: person ? (s.user_name ?? s.invite_email ?? "Guest") : "Public link",
        email: person ? (s.user_email ?? s.invite_email) : null,
        targetName: targetLabel(s.bucket_name, s.target),
        bucketName: s.bucket_name,
        role: s.role,
        status: s.paused_at ? "paused" : person && !s.user_id ? "pending" : s.ends_at - now() < 7 * DAY ? "ending" : "active",
        createdAt: s.created_at,
        endsAt: s.ends_at,
        lastUsedAt: s.last_used_at ?? null,
        opens: person ? null : (s.view_count ?? 0),
        unused: isUnused(s.created_at, s.last_used_at ?? null),
        reviewed: marks.get(id)?.action === "keep",
        url: !person && s.link_token ? `${origin}/l/${s.link_token}` : null,
      };
    }),
    ...tokens.map((t): ReviewItem => {
      const id = `token:${t.id}`;
      return {
        id,
        kind: "token",
        name: t.name,
        email: null,
        targetName: t.bucket_name ? targetLabel(t.bucket_name, t.prefix) : "All storage",
        bucketName: t.bucket_name,
        role: t.role,
        status: "active",
        createdAt: t.created_at,
        endsAt: null,
        lastUsedAt: t.last_used_at,
        opens: null,
        unused: isUnused(t.created_at, t.last_used_at),
        reviewed: marks.get(id)?.action === "keep",
        url: null,
      };
    }),
  ];
  const ended = [...marks.values()].filter((m) => m.action === "end").length;
  return { items, ended };
}

function parseItem(item: string): { type: "share" | "token"; id: number } {
  const m = /^(share|token):(\d+)$/.exec(item);
  if (!m) throw badRequest("Pick something from the list.");
  return { type: m[1] as "share" | "token", id: Number(m[2]) };
}

function mark(item: string, action: "keep" | "end") {
  getDb()
    .prepare("insert into access_review_marks (item, action, at) values (?, ?, ?) on conflict(item) do update set action = excluded.action, at = excluded.at")
    .run(item, action, now());
}

export function keepItem(item: string) {
  const { type, id } = parseItem(item);
  if (type === "share") getShare(id);
  else if (!getDb().prepare("select id from api_tokens where id = ? and revoked_at is null").get(id)) throw notFound("That token doesn’t exist.");
  mark(item, "keep");
}

export function endItem(item: string): { type: "share" | "token"; share?: ShareRow; tokenName?: string } {
  const { type, id } = parseItem(item);
  if (type === "share") {
    const share = getShare(id);
    stopShare(id);
    mark(item, "end");
    return { type, share };
  }
  const t = getDb().prepare("select name from api_tokens where id = ? and revoked_at is null").get(id) as { name: string } | undefined;
  if (!t) throw notFound("That token doesn’t exist.");
  getDb().prepare("update api_tokens set revoked_at = ? where id = ?").run(now(), id);
  mark(item, "end");
  return { type, tokenName: t.name };
}

export function endUnused(origin: string): number {
  const unused = reviewItems(origin).items.filter((i) => i.unused && !i.reviewed);
  tx(() => {
    for (const i of unused) endItem(i.id);
  });
  return unused.length;
}

export function finishReview() {
  setMeta("access_review_done_at", String(now()));
  setMeta("access_review_reminded_at", "");
  setMeta("access_review_snoozed_until", "");
  return reviewSettings();
}

export function accessSummary() {
  const d = getDb();
  return {
    requests: (d.prepare("select count(*) as n from access_requests where status = 'open'").get() as { n: number }).n,
    reports: (d.prepare("select count(*) as n from abuse_reports where status = 'open'").get() as { n: number }).n,
    review: reviewSettings(),
  };
}

export async function sendReviewReminder() {
  const s = reviewSettings();
  const owner = getOwner();
  if (!s.due || !owner || !mailEnabled()) return false;
  // A put-off review is reminded again once the snooze runs out.
  const snoozedTill = Number(getMeta("access_review_snoozed_until")) || 0;
  if (Number(getMeta("access_review_reminded_at")) >= Math.max(s.dueAt ?? 0, snoozedTill)) return false;
  setMeta("access_review_reminded_at", String(now()));
  return sendMail(
    owner.email,
    "Time to check who has access",
    `It’s been a while since you checked who can reach your files on ${dreyName()}.\nIt takes a minute: keep what’s still needed and end the rest. Ending a share never deletes files.\n\n${publicUrl()}/access`,
  );
}

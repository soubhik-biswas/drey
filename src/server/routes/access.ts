import { route, str, num, type Ctx } from "../http";
import { principalUser, requireOwner, requireUser } from "@/lib/access";
import { getOwner } from "@/lib/auth";
import { getBucket } from "@/lib/buckets";
import { getShare, publicShare } from "@/lib/shares";
import { logActivity } from "@/lib/activity";
import { mailEnabled } from "@/lib/mail";
import {
  accessSummary,
  approveRequest,
  askForAccess,
  declineRequest,
  dismissReport,
  endItem,
  endLink,
  endUnused,
  finishReview,
  getReport,
  keepItem,
  listReports,
  listRequests,
  markRequestsSeen,
  myRequests,
  notifyOwnerOfReport,
  notifyOwnerOfRequest,
  pauseLink,
  publicRequest,
  reportLink,
  resumeLink,
  reviewItems,
  reviewSettings,
  setReviewEvery,
  snoozeReview,
  unsnoozeReview,
} from "@/lib/access-review";

route("POST", "/access/requests", async (ctx) => {
  const user = principalUser(ctx.principal);
  const linkToken = str(ctx.body.linkToken) || undefined;
  const { request, created } = askForAccess(
    user,
    {
      bucketId: ctx.body.bucket === undefined ? undefined : Number(ctx.body.bucket),
      target: str(ctx.body.target),
      linkToken,
      name: str(ctx.body.name),
      email: str(ctx.body.email),
      message: str(ctx.body.message),
    },
    ctx.ip,
  );
  if (created) {
    await notifyOwnerOfRequest(request);
    logActivity(ctx.principal, "access.request", request.bucket_id, request.target, { name: request.name, email: request.email });
  }
  return { ok: true, status: request.status, createdAt: request.created_at, ownerName: getOwner()?.name ?? null };
});

route("GET", "/access/requests/mine", (ctx) => {
  const user = requireUser(ctx.principal);
  const bucket = Number(ctx.query.get("bucket")) || null;
  const target = ctx.query.get("target");
  const rows = myRequests(user.id).filter((r) => bucket === null || (r.bucket_id === bucket && (target === null || r.target === target)));
  return {
    ownerName: getOwner()?.name ?? null,
    email: user.email,
    requests: rows.map((r) => ({ ...publicRequest(r), seen: !!r.seen_at })),
  };
});

route("POST", "/access/requests/seen", (ctx) => {
  const user = requireUser(ctx.principal);
  const ids = Array.isArray(ctx.body.ids) ? ctx.body.ids.map(Number).filter(Number.isInteger) : [];
  markRequestsSeen(user.id, ids);
  return { ok: true };
});

route("GET", "/access/requests", (ctx) => {
  requireOwner(ctx.principal);
  return { requests: listRequests().map((r) => publicRequest(r)), mail: mailEnabled() };
});

route("POST", "/access/requests/:id/approve", async (ctx) => {
  const owner = requireOwner(ctx.principal);
  const r = await approveRequest(owner, Number(ctx.params.id), { role: str(ctx.body.role), endsAt: num(ctx.body.endsAt) }, ctx.origin);
  logActivity(ctx.principal, "access.approve", r.request.bucket_id, r.request.target, { email: r.request.email, role: r.share.role, endsAt: r.share.ends_at });
  return {
    request: publicRequest(r.request),
    share: publicShare({ ...r.share, bucket_name: getBucket(r.share.bucket_id).name }, ctx.origin),
    url: r.url,
    emailed: r.emailed,
    mail: mailEnabled(),
  };
});

route("POST", "/access/requests/:id/decline", async (ctx) => {
  const owner = requireOwner(ctx.principal);
  const r = await declineRequest(owner, Number(ctx.params.id));
  logActivity(ctx.principal, "access.decline", r.request.bucket_id, r.request.target, { email: r.request.email });
  return { request: publicRequest(r.request), emailed: r.emailed };
});

route("POST", "/links/:token/report", async (ctx) => {
  const { report, share } = reportLink(ctx.params.token, { reason: ctx.body.reason, details: ctx.body.details, email: ctx.body.email }, ctx.ip);
  await notifyOwnerOfReport(report, share);
  logActivity(ctx.principal, "link.report", share.bucket_id, share.target, { reason: report.reason });
  return { ok: true, ownerName: getOwner()?.name ?? null };
});

route("GET", "/access/reports", (ctx) => {
  requireOwner(ctx.principal);
  return { reports: listReports(ctx.origin) };
});

function linkResult(ctx: Ctx, shareId: number) {
  const s = getShare(shareId);
  return { share: publicShare({ ...s, bucket_name: getBucket(s.bucket_id).name }, ctx.origin), reports: listReports(ctx.origin) };
}

route("POST", "/access/reports/:id/pause", (ctx) => {
  requireOwner(ctx.principal);
  const s = pauseLink(getReport(Number(ctx.params.id)).share_id);
  logActivity(ctx.principal, "share.pause", s.bucket_id, s.target, { report: Number(ctx.params.id) });
  return linkResult(ctx, s.id);
});

route("POST", "/access/reports/:id/end", (ctx) => {
  requireOwner(ctx.principal);
  const s = endLink(getReport(Number(ctx.params.id)).share_id);
  logActivity(ctx.principal, "share.stop", s.bucket_id, s.target, { report: Number(ctx.params.id) });
  return linkResult(ctx, s.id);
});

route("POST", "/access/reports/:id/dismiss", (ctx) => {
  requireOwner(ctx.principal);
  const r = dismissReport(Number(ctx.params.id));
  return linkResult(ctx, r.share_id);
});

route("POST", "/access/links/:id/pause", (ctx) => {
  requireOwner(ctx.principal);
  const s = pauseLink(Number(ctx.params.id));
  logActivity(ctx.principal, "share.pause", s.bucket_id, s.target);
  return linkResult(ctx, s.id);
});

route("POST", "/access/links/:id/resume", (ctx) => {
  requireOwner(ctx.principal);
  const s = resumeLink(Number(ctx.params.id));
  logActivity(ctx.principal, "share.resume", s.bucket_id, s.target);
  return linkResult(ctx, s.id);
});

function reviewPayload(origin: string) {
  const { items, ended } = reviewItems(origin);
  const reviewed = items.filter((i) => i.reviewed).length + ended;
  return { items, reviewed, total: items.length + ended, settings: reviewSettings() };
}

route("GET", "/access/review", (ctx) => {
  requireOwner(ctx.principal);
  return reviewPayload(ctx.origin);
});

route("POST", "/access/review/keep", (ctx) => {
  requireOwner(ctx.principal);
  keepItem(str(ctx.body.item));
  return reviewPayload(ctx.origin);
});

route("POST", "/access/review/end", (ctx) => {
  requireOwner(ctx.principal);
  const r = endItem(str(ctx.body.item));
  if (r.share) logActivity(ctx.principal, "share.stop", r.share.bucket_id, r.share.target, { review: true });
  else logActivity(ctx.principal, "token.revoke", null, null, { name: r.tokenName, review: true });
  return reviewPayload(ctx.origin);
});

route("POST", "/access/review/end-unused", (ctx) => {
  requireOwner(ctx.principal);
  const ended = endUnused(ctx.origin);
  if (ended) logActivity(ctx.principal, "access.end-unused", null, null, { ended });
  return { ...reviewPayload(ctx.origin), ended };
});

route("POST", "/access/review/done", (ctx) => {
  requireOwner(ctx.principal);
  const before = reviewPayload(ctx.origin);
  finishReview();
  logActivity(ctx.principal, "access.review", null, null, { reviewed: before.reviewed, total: before.total });
  return reviewPayload(ctx.origin);
});

route("PATCH", "/access/review/settings", (ctx) => {
  requireOwner(ctx.principal);
  const settings = setReviewEvery(num(ctx.body.everyDays));
  return { settings };
});

route("POST", "/access/review/snooze", (ctx) => {
  requireOwner(ctx.principal);
  const settings = snoozeReview(num(ctx.body.days ?? 7));
  logActivity(ctx.principal, "access.review-snooze", null, null, { until: settings.snoozedUntil });
  return reviewPayload(ctx.origin);
});

route("DELETE", "/access/review/snooze", (ctx) => {
  requireOwner(ctx.principal);
  unsnoozeReview();
  return reviewPayload(ctx.origin);
});

route("GET", "/access/summary", (ctx) => {
  requireOwner(ctx.principal);
  return accessSummary();
});

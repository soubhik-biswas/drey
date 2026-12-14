import { num, parseCookies, route, str, type Ctx } from "../http";
import { requireOwner } from "@/lib/access";
import { logActivity } from "@/lib/activity";
import { now } from "@/lib/db";
import { badRequest } from "@/lib/errors";
import { normalizePrefix } from "@/lib/paths";
import { findTarget } from "@/lib/share-target";
import {
  abortRequestUpload,
  completeRequestUpload,
  createRequest,
  finishVisit,
  getRequest,
  listRequests,
  publicRequest,
  requestPublicInfo,
  requestUploadParts,
  signRequestParts,
  startRequestUpload,
  startVisit,
  stopRequest,
  unlockRequest,
  updateRequest,
  type RequestCookies,
} from "@/lib/file-requests";

function cookiesOf(ctx: Ctx): RequestCookies {
  const jar = parseCookies(ctx.req.headers.get("cookie"));
  return { cookie: (name) => jar.get(name) };
}

const cookieAge = (endsAt: number) => Math.max(60, Math.floor((endsAt - now()) / 1000));

route("GET", "/file-requests", (ctx) => {
  requireOwner(ctx.principal);
  const bucketId = Number(ctx.query.get("bucket")) || undefined;
  const target = ctx.query.has("target") ? normalizePrefix(str(ctx.query.get("target"))) : undefined;
  return { requests: listRequests({ bucketId, target }).map((r) => publicRequest(r, ctx.origin)) };
});

route("POST", "/file-requests", async (ctx) => {
  const owner = requireOwner(ctx.principal);
  const b = ctx.body;
  const r = createRequest(owner, {
    bucketId: num(b.bucket),
    target: await findTarget(num(b.bucket), str(b.target), { folderOnly: true }),
    title: str(b.title),
    message: str(b.message),
    password: str(b.password),
    endsAt: b.endsAt,
    maxFileBytes: b.maxFileBytes,
    maxTotalBytes: b.maxTotalBytes,
    askName: b.askName !== false,
    askEmail: b.askEmail === true,
    perPersonFolder: b.perPersonFolder === true,
  });
  logActivity(ctx.principal, "share.request", r.bucket_id, r.target, { endsAt: r.ends_at });
  const out = publicRequest(r, ctx.origin);
  return { request: out, url: out.url };
});

route("PATCH", "/file-requests/:id", (ctx) => {
  requireOwner(ctx.principal);
  const b = ctx.body;
  if (b.paused !== undefined && typeof b.paused !== "boolean") throw badRequest("Expected paused to be true or false.");
  const r = updateRequest(Number(ctx.params.id), {
    endsAt: b.endsAt,
    paused: b.paused as boolean | undefined,
    password: b.password,
    maxFileBytes: b.maxFileBytes,
    maxTotalBytes: b.maxTotalBytes,
  });
  logActivity(ctx.principal, "share.request-update", r.bucket_id, r.target, {
    endsAt: r.ends_at,
    paused: !!r.paused_at,
    ...(b.password !== undefined ? { password: r.password_hash ? "changed" : "removed" } : {}),
    ...(b.maxFileBytes !== undefined ? { maxFileBytes: r.max_file_bytes } : {}),
    ...(b.maxTotalBytes !== undefined ? { maxTotalBytes: r.max_total_bytes } : {}),
  });
  return { request: publicRequest(r, ctx.origin) };
});

route("DELETE", "/file-requests/:id", (ctx) => {
  requireOwner(ctx.principal);
  const r = getRequest(Number(ctx.params.id));
  stopRequest(r.id);
  logActivity(ctx.principal, "share.request-stop", r.bucket_id, r.target);
  return { ok: true };
});

route("GET", "/requests/:token", (ctx) => requestPublicInfo(ctx.params.token, cookiesOf(ctx)));

route("POST", "/requests/:token/unlock", (ctx) => {
  const { cookieName, value, request } = unlockRequest(ctx.params.token, str(ctx.body.password), ctx.ip);
  ctx.setCookie(cookieName, value, { maxAge: cookieAge(request.ends_at) });
  return { ok: true };
});

route("POST", "/requests/:token/visit", (ctx) => {
  const { cookieName, value, visit, request } = startVisit(ctx.params.token, cookiesOf(ctx), { name: ctx.body.name, email: ctx.body.email });
  ctx.setCookie(cookieName, value, { maxAge: cookieAge(request.ends_at) });
  return { visit: { name: visit.name, email: visit.email, files: visit.file_count, bytes: visit.byte_count } };
});

route("POST", "/requests/:token/uploads/start", (ctx) => startRequestUpload(ctx.params.token, cookiesOf(ctx), { path: ctx.body.path, size: ctx.body.size }));

route("POST", "/requests/:token/uploads/:id/sign", async (ctx) => {
  const parts = Array.isArray(ctx.body.partNumbers) ? (ctx.body.partNumbers as unknown[]).map(Number) : [];
  return { urls: await signRequestParts(ctx.params.token, cookiesOf(ctx), ctx.params.id, parts) };
});

route("GET", "/requests/:token/uploads/:id/parts", (ctx) => requestUploadParts(ctx.params.token, cookiesOf(ctx), ctx.params.id));

route("POST", "/requests/:token/uploads/:id/complete", (ctx) => {
  const parts = Array.isArray(ctx.body.parts)
    ? (ctx.body.parts as { PartNumber: unknown; ETag: unknown }[]).map((p) => ({ PartNumber: Number(p?.PartNumber), ETag: String(p?.ETag) }))
    : undefined;
  return completeRequestUpload(ctx.params.token, cookiesOf(ctx), ctx.params.id, parts);
});

route("POST", "/requests/:token/uploads/:id/abort", async (ctx) => {
  await abortRequestUpload(ctx.params.token, cookiesOf(ctx), ctx.params.id);
  return { ok: true };
});

route("POST", "/requests/:token/finish", (ctx) => finishVisit(ctx.params.token, cookiesOf(ctx)));

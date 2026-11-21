import { route, str, type Ctx } from "../http";
import { principalKey, requireOwner } from "@/lib/access";
import { getBucket } from "@/lib/buckets";
import { badRequest, unauthorized } from "@/lib/errors";
import { approveMove, cancelMove, declineMove, getMove, listMoves, moveVisibleTo, requestMove, waitingCounts } from "@/lib/move-requests";

function idOf(raw: string) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw badRequest("That isn't a request.");
  return id;
}

function bucketOf(raw: unknown) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw badRequest("Missing storage.");
  return getBucket(id);
}

function signedIn(ctx: Ctx) {
  if (ctx.principal.type === "anon") throw unauthorized();
}

route("GET", "/move-requests", (ctx) => {
  signedIn(ctx);
  const rawBucket = ctx.query.get("bucket");
  const bucketId = rawBucket ? bucketOf(rawBucket).id : undefined;
  const key = ctx.query.get("key") || undefined;
  const open = ctx.query.get("open") === "1";
  if (ctx.principal.type === "owner") return { items: listMoves({ open, bucketId, key }) };
  return { items: listMoves({ open, bucketId, key, principal: principalKey(ctx.principal) }) };
});

route("POST", "/move-requests", (ctx) => {
  signedIn(ctx);
  const bucket = bucketOf(ctx.body.bucket);
  return { item: requestMove(ctx.principal, bucket, { key: str(ctx.body.key), kind: ctx.body.kind, place: ctx.body.place, note: ctx.body.note }) };
});

route("GET", "/move-requests/:id", (ctx) => {
  signedIn(ctx);
  return { item: moveVisibleTo(ctx.principal, idOf(ctx.params.id)) };
});

route("POST", "/move-requests/:id/approve", async (ctx) => {
  requireOwner(ctx.principal);
  const item = getMove(idOf(ctx.params.id));
  return { item: await approveMove(ctx.principal, getBucket(item.bucketId), item.id, { tier: ctx.body.tier, days: ctx.body.days }) };
});

route("POST", "/move-requests/:id/decline", (ctx) => {
  requireOwner(ctx.principal);
  return { item: declineMove(ctx.principal, idOf(ctx.params.id)) };
});

route("POST", "/move-requests/:id/cancel", (ctx) => {
  signedIn(ctx);
  return { item: cancelMove(ctx.principal, idOf(ctx.params.id)) };
});

route("GET", "/storage/waiting", (ctx) => {
  requireOwner(ctx.principal);
  return waitingCounts();
});

import { route } from "../http";
import { principalKey, requireOwner } from "@/lib/access";
import { getBucket } from "@/lib/buckets";
import { badRequest, unauthorized } from "@/lib/errors";
import { approvePaused, declinePaused, getPaused, listPaused, pausedVisibleTo } from "@/lib/paused-deletes";

function idOf(raw: string) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw badRequest("That isn't a paused deletion.");
  return id;
}

route("GET", "/paused-deletes", (ctx) => {
  if (ctx.principal.type === "anon") throw unauthorized();
  if (ctx.principal.type === "owner") return { items: listPaused({ open: ctx.query.get("open") === "1" }) };
  return { items: listPaused({ principal: principalKey(ctx.principal) }) };
});

route("GET", "/paused-deletes/:id", (ctx) => {
  if (ctx.principal.type === "anon") throw unauthorized();
  return { item: pausedVisibleTo(ctx.principal, idOf(ctx.params.id)) };
});

route("POST", "/paused-deletes/:id/approve", async (ctx) => {
  requireOwner(ctx.principal);
  const item = getPaused(idOf(ctx.params.id));
  return { item: await approvePaused(ctx.principal, getBucket(item.bucketId), item.id) };
});

route("POST", "/paused-deletes/:id/decline", async (ctx) => {
  requireOwner(ctx.principal);
  const item = getPaused(idOf(ctx.params.id));
  return { item: await declinePaused(ctx.principal, getBucket(item.bucketId), item.id) };
});

import { route, str, type Ctx } from "../http";
import { principalLabel, requireOwner } from "@/lib/access";
import { getBucket, listBuckets } from "@/lib/buckets";
import { badRequest } from "@/lib/errors";
import { logActivity } from "@/lib/activity";
import { listRules, removeRule, ruleDaysFrom, ruleFor, rulePlaceFrom, ruleProgress, rulesAbove, setRule } from "@/lib/storage-rules";
import { bringBackPlan, pendingBringBacks } from "@/lib/storage-classes";
import { listPaused } from "@/lib/paused-deletes";
import { listMoves } from "@/lib/move-requests";

function bucketOf(raw: unknown) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw badRequest("Missing storage.");
  return getBucket(id);
}

function folderOf(ctx: Ctx, source: "query" | "body") {
  const key = str(source === "query" ? ctx.query.get("key") : ctx.body.key);
  if (!key) throw badRequest("Pick a folder.");
  return key;
}

route("GET", "/storage/rule", (ctx) => {
  requireOwner(ctx.principal);
  const bucket = bucketOf(ctx.query.get("bucket"));
  const key = folderOf(ctx, "query");
  const rule = ruleFor(bucket.id, key);
  return { rule: rule ? { ...rule, ...ruleProgress(bucket.id, rule.prefix, rule.days) } : null, above: rulesAbove(bucket.id, key) };
});

route("POST", "/storage/rule", async (ctx) => {
  requireOwner(ctx.principal);
  const bucket = bucketOf(ctx.body.bucket);
  const key = folderOf(ctx, "body");
  const rule = await setRule(bucket, key, rulePlaceFrom(ctx.body.place), ruleDaysFrom(ctx.body.days), principalLabel(ctx.principal));
  logActivity(ctx.principal, "storage.rule", bucket.id, key, { place: rule.place, days: rule.days });
  return { rule: { ...rule, ...ruleProgress(bucket.id, rule.prefix, rule.days) } };
});

route("DELETE", "/storage/rule", async (ctx) => {
  requireOwner(ctx.principal);
  const bucket = bucketOf(ctx.body.bucket ?? ctx.query.get("bucket"));
  const key = str(ctx.body.key ?? ctx.query.get("key"));
  if (!key) throw badRequest("Pick a folder.");
  const r = await removeRule(bucket, key);
  logActivity(ctx.principal, "storage.rule-removed", bucket.id, key);
  return r;
});

route("GET", "/storage/bring-back/plan", (ctx) => {
  requireOwner(ctx.principal);
  const bucket = bucketOf(ctx.query.get("bucket"));
  return bringBackPlan(bucket, folderOf(ctx, "query"));
});

route("GET", "/storage/pending", async (ctx) => {
  requireOwner(ctx.principal);
  const buckets = listBuckets();
  const byId = new Map(buckets.map((b) => [b.id, b]));
  const rules = listRules().map((r) => ({ ...r, bucketName: byId.get(r.bucketId)?.name ?? "", ...ruleProgress(r.bucketId, r.prefix, r.days) }));
  const bringBacks = (await pendingBringBacks((id) => byId.get(id) ?? null)).map((b) => ({ ...b, bucketName: byId.get(b.bucketId)?.name ?? "" }));
  const moves = listMoves({ open: true }).map((m) => ({ ...m, bucketName: byId.get(m.bucketId)?.name ?? "" }));
  return { rules, bringBacks, waiting: listPaused({ open: true }), moves };
});

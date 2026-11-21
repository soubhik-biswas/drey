import { route, str, type Ctx } from "../http";
import { principalLabel, requireOwner, requireRole, requireUser } from "@/lib/access";
import { getBucket } from "@/lib/buckets";
import { badRequest } from "@/lib/errors";
import { logActivity } from "@/lib/activity";
import { normalizePrefix } from "@/lib/paths";
import type { BucketRow } from "@/lib/s3";
import { bringBack, changePlace, folderStatus, lockFile, lockStatus, notifyWhenBack, placeFrom, restoreStatus, summary, tierFrom } from "@/lib/storage-classes";

function target(ctx: Ctx, source: "query" | "body"): { bucket: BucketRow; key: string } {
  const rawBucket = source === "query" ? ctx.query.get("bucket") : ctx.body.bucket;
  const id = Number(rawBucket);
  if (!Number.isInteger(id) || id < 1) throw badRequest("Missing storage.");
  const key = str(source === "query" ? ctx.query.get("key") : ctx.body.key);
  if (!key) throw badRequest("Pick a file or folder.");
  return { bucket: getBucket(id), key };
}

route("GET", "/storage/summary", (ctx) => {
  const { bucket, key } = target(ctx, "query");
  requireRole(ctx.principal, bucket.id, key, "modify");
  return summary(bucket, key);
});

// Moving or bringing back files costs the owner money, so only the owner can do it.
route("POST", "/storage/change", async (ctx) => {
  requireOwner(ctx.principal);
  const { bucket, key } = target(ctx, "body");
  const place = placeFrom(ctx.body.to);
  const r = await changePlace(bucket, key, place);
  logActivity(ctx.principal, "file.storage-class", bucket.id, key, { to: place, changed: r.changed });
  return r;
});

route("POST", "/storage/bring-back", async (ctx) => {
  requireOwner(ctx.principal);
  const { bucket, key } = target(ctx, "body");
  const days = ctx.body.days === undefined ? 7 : Number(ctx.body.days);
  const r = await bringBack(bucket, key, tierFrom(ctx.body.tier), days, principalLabel(ctx.principal), { confirmCost: ctx.body.confirmCost === true });
  logActivity(ctx.principal, "file.restore-archive", bucket.id, key, { tier: ctx.body.tier, days, count: r.requested });
  return r;
});

route("GET", "/storage/restore", async (ctx) => {
  const { bucket, key } = target(ctx, "query");
  requireRole(ctx.principal, bucket.id, key, "read");
  return restoreStatus(bucket, key);
});

route("GET", "/storage/folder", async (ctx) => {
  const id = Number(ctx.query.get("bucket"));
  if (!Number.isInteger(id) || id < 1) throw badRequest("Missing storage.");
  const bucket = getBucket(id);
  const prefix = normalizePrefix(ctx.query.get("prefix"));
  requireRole(ctx.principal, bucket.id, prefix, "read");
  return folderStatus(bucket, prefix);
});

route("POST", "/storage/notify", (ctx) => {
  const { bucket, key } = target(ctx, "body");
  requireRole(ctx.principal, bucket.id, key, "read");
  const user = requireUser(ctx.principal);
  return notifyWhenBack(bucket, key, user.email);
});

route("GET", "/storage/lock", async (ctx) => {
  requireOwner(ctx.principal);
  const { bucket, key } = target(ctx, "query");
  return lockStatus(bucket, key);
});

route("POST", "/storage/lock", async (ctx) => {
  const owner = requireOwner(ctx.principal);
  const { bucket, key } = target(ctx, "body");
  const until = Number(ctx.body.until);
  const r = await lockFile(bucket, key, until, owner.name);
  logActivity(ctx.principal, "file.lock", bucket.id, key, { until, ...("locked" in r ? { count: r.locked } : {}) });
  return r;
});

import { route, str, type Ctx } from "../http";
import { requireLinkLive, requireOwner, requireRole } from "@/lib/access";
import { shownStorageName } from "@/lib/link-view";
import {
  addBucket,
  applyCors,
  enableVersioning,
  getBucket,
  listBuckets,
  publicBucket,
  refreshVersioning,
  removeBucket,
  REGIONS,
  runChecks,
  testConnection,
  findRegion,
  missingAt,
  moveBucket,
  updateBucketCredentials,
  validateConnection,
} from "@/lib/buckets";
import { providerOf } from "@/lib/r2";
import { badRequest, conflict } from "@/lib/errors";
import { folderStats, isScanning, startScan } from "@/lib/indexer";
import { logActivity } from "@/lib/activity";
import { getDb } from "@/lib/db";
import { refuseIfVaults } from "@/lib/vault";

const bucketId = (ctx: Ctx) => Number(ctx.params.id);

route("GET", "/regions", () => ({ regions: REGIONS.map(([id, name]) => ({ id, name })) }));

route("POST", "/buckets/region", async (ctx) => {
  requireOwner(ctx.principal);
  return findRegion(ctx.body.name);
});

route("POST", "/buckets/test", async (ctx) => {
  requireOwner(ctx.principal);
  return testConnection(validateConnection(ctx.body));
});

route("POST", "/buckets", async (ctx) => {
  requireOwner(ctx.principal);
  const conn = validateConnection(ctx.body);
  const result = await testConnection(conn);
  if (!result.ok) throw badRequest(result.error, "connect_failed");
  const added = addBucket(conn);
  await refreshVersioning(added);
  const bucket = getBucket(added.id);
  logActivity(ctx.principal, "bucket.connect", bucket.id, null, { region: conn.region });
  return { bucket: publicBucket(bucket), sample: result.sample, more: result.more };
});

route("GET", "/buckets", (ctx) => {
  if (ctx.principal.type === "owner") return { buckets: listBuckets().map(publicBucket) };
  requireLinkLive(ctx.principal);
  const ids = new Set<number>();
  if (ctx.principal.type === "guest") ctx.principal.shares.forEach((s) => ids.add(s.bucket_id));
  if (ctx.principal.type === "link") ids.add(ctx.principal.share.bucket_id);
  const p = ctx.principal;
  return { buckets: listBuckets().filter((b) => ids.has(b.id)).map((b) => ({ id: b.id, name: shownStorageName(p, b.name) })) };
});

route("GET", "/buckets/:id", (ctx) => {
  requireOwner(ctx.principal);
  const b = getBucket(bucketId(ctx));
  return { bucket: publicBucket(b), stats: folderStats(b.id, ""), scanning: isScanning(b.id) };
});

route("PATCH", "/buckets/:id", async (ctx) => {
  requireOwner(ctx.principal);
  const b = getBucket(bucketId(ctx));
  const provider = ctx.body.provider === "r2" || ctx.body.provider === "aws" ? ctx.body.provider : providerOf(b.endpoint);
  const conn = validateConnection({ ...ctx.body, provider, name: ctx.body.name ?? b.name, endpoint: provider === "r2" ? (ctx.body.endpoint ?? b.endpoint) : null });
  // The library's addresses and every saved link use the storage's name, so a move needs a bucket with the same name.
  if (conn.name !== b.name) throw badRequest(`Name the new bucket “${b.name}”, the same as this storage, then copy your files into it.`, "name_differs");
  const result = await testConnection(conn);
  if (!result.ok) throw badRequest(result.error, "connect_failed");
  if (conn.endpoint === b.endpoint) {
    updateBucketCredentials(b.id, conn);
    logActivity(ctx.principal, "bucket.credentials", b.id);
    return { bucket: publicBucket(getBucket(b.id)) };
  }
  const check = await missingAt(conn, b.id);
  if (check.missing === check.checked && check.checked) throw conflict("The new bucket doesn't have your files yet. Copy them into it first, then try again.", "copy_missing");
  if (check.missing) {
    throw conflict(`${check.missing} of ${check.checked} files Drey looked for aren't in the new bucket yet. Finish copying, then try again.`, "copy_unfinished");
  }
  moveBucket(b.id, conn);
  logActivity(ctx.principal, "bucket.moved", b.id, null, { provider, region: conn.region });
  await runChecks(getBucket(b.id), ctx.origin);
  void startScan(b.id);
  return { bucket: publicBucket(getBucket(b.id)), moved: true };
});

route("DELETE", "/buckets/:id", (ctx) => {
  requireOwner(ctx.principal);
  const b = getBucket(bucketId(ctx));
  if (str(ctx.body.confirm) !== b.name) throw badRequest("Type the storage name to disconnect it.");
  refuseIfVaults(b.id);
  removeBucket(b.id);
  logActivity(ctx.principal, "bucket.disconnect", null, b.name);
  return { ok: true };
});

route("PATCH", "/buckets/:id/scan-interval", (ctx) => {
  requireOwner(ctx.principal);
  const b = getBucket(bucketId(ctx));
  const minutes = ctx.body.minutes === null ? null : Math.round(Number(ctx.body.minutes));
  if (minutes !== null && !(minutes >= 5 && minutes <= 10_080)) throw badRequest("Scan between every 5 minutes and once a week.");
  getDb().prepare("update buckets set scan_every_min = ? where id = ?").run(minutes, b.id);
  return { bucket: publicBucket(getBucket(b.id)) };
});

route("POST", "/buckets/:id/checks", async (ctx) => {
  requireOwner(ctx.principal);
  return runChecks(getBucket(bucketId(ctx)), ctx.origin);
});

route("POST", "/buckets/:id/cors", async (ctx) => {
  requireOwner(ctx.principal);
  const b = getBucket(bucketId(ctx));
  await applyCors(b, ctx.origin);
  logActivity(ctx.principal, "bucket.cors", b.id);
  return runChecks(getBucket(b.id), ctx.origin);
});

route("POST", "/buckets/:id/versioning", async (ctx) => {
  requireOwner(ctx.principal);
  const b = getBucket(bucketId(ctx));
  await enableVersioning(b);
  logActivity(ctx.principal, "bucket.versioning", b.id);
  return runChecks(getBucket(b.id), ctx.origin);
});

route("POST", "/buckets/:id/scan", (ctx) => {
  requireOwner(ctx.principal);
  const b = getBucket(bucketId(ctx));
  void startScan(b.id, { rebuild: ctx.body.rebuild === true });
  logActivity(ctx.principal, ctx.body.rebuild === true ? "bucket.rebuild" : "bucket.scan", b.id);
  return { bucket: publicBucket(getBucket(b.id)) };
});

route("GET", "/buckets/:id/scan", (ctx) => {
  requireRole(ctx.principal, bucketId(ctx), "", "admin");
  const b = getBucket(bucketId(ctx));
  const kinds = getDb().prepare("select kind, count(*) as n from objects where bucket_id = ? group by kind").all(b.id) as { kind: string; n: number }[];
  const folders = getDb().prepare("select count(*) as n from folders where bucket_id = ?").get(b.id) as { n: number };
  return {
    bucket: publicBucket(b),
    running: isScanning(b.id),
    counts: { folders: folders.n, ...Object.fromEntries(kinds.map((k) => [k.kind, k.n])) },
  };
});

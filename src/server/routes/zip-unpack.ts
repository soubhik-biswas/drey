import { route, str, type Ctx } from "../http";
import { allowsDownload, can, principalKey, principalLabel, requireRole, roleAt } from "@/lib/access";
import { logActivity, requestContext } from "@/lib/activity";
import { getBucket } from "@/lib/buckets";
import { checkUploadBudget } from "@/lib/cost";
import { checkGuestUpload, recordGuestUpload } from "@/lib/usage";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { ARCHIVED, headObject, restoreStateOf } from "@/lib/files";
import { isFolderKey } from "@/lib/paths";
import { listZip } from "@/lib/zip";
import {
  cancelUnpack,
  clashCount,
  clashOf,
  cleanDest,
  getUnpack,
  latestUnpack,
  planUnpack,
  publicUnpack,
  startUnpack,
  suggestDest,
  UNPACK_MAX_FILES,
  unpackMaxBytes,
} from "@/lib/zip-unpack";

async function zipFrom(ctx: Ctx, source: "query" | "body") {
  const id = Number(source === "query" ? ctx.query.get("bucket") : ctx.body.bucket);
  if (!Number.isInteger(id) || id < 1) throw badRequest("Missing storage.");
  const key = str(source === "query" ? ctx.query.get("key") : ctx.body.key);
  if (!key || isFolderKey(key)) throw badRequest("Pick a zip file.");
  const bucket = getBucket(id);
  requireRole(ctx.principal, bucket.id, key, "read");
  if (!allowsDownload(ctx.principal, bucket.id, key)) throw forbidden("Downloads are turned off for this link, so its zips can’t be unpacked.");
  const head = await headObject(bucket, key);
  if (!head) throw notFound("This file isn’t in your storage any more.");
  if (ARCHIVED.has(head.storageClass) && restoreStateOf(head.storageClass, head.restore) !== "restored") {
    throw conflict("This file is resting in Archive. Restore it to unpack it.", "archived");
  }
  return { bucket, key, head };
}

function rights(ctx: Ctx, bucketId: number, dest: string) {
  const role = roleAt(ctx.principal, bucketId, dest);
  return { upload: can(role, "upload"), replace: can(role, "modify") };
}

route("GET", "/zip/unpack/plan", async (ctx) => {
  const { bucket, key, head } = await zipFrom(ctx, "query");
  const asked = ctx.query.get("dest");
  const dest = asked === null ? suggestDest(bucket.id, key) : cleanDest(asked);
  const { entries } = await listZip(bucket, key, head.size);
  const plan = planUnpack(entries, head.size);
  const may = rights(ctx, bucket.id, dest);
  const reasons: Record<string, number> = {};
  for (const s of plan.skips) reasons[s.reason] = (reasons[s.reason] ?? 0) + 1;
  const job = latestUnpack(bucket.id, key, principalKey(ctx.principal));
  return {
    dest,
    suggested: asked === null,
    files: plan.files.length,
    folders: plan.folders.length,
    bytes: plan.bytes,
    clashes: may.upload ? clashCount(bucket.id, dest, plan) : 0,
    skipped: plan.skips.length,
    skippedReasons: reasons,
    can: may,
    limits: { files: UNPACK_MAX_FILES, bytes: unpackMaxBytes() },
    job: job ? publicUnpack(job) : null,
  };
});

route("POST", "/zip/unpack", async (ctx) => {
  const { bucket, key, head } = await zipFrom(ctx, "body");
  const dest = cleanDest(ctx.body.dest);
  const onClash = clashOf(ctx.body.onClash);
  const may = rights(ctx, bucket.id, dest);
  if (!may.upload) throw forbidden("You can’t add files to that folder. Pick a folder you can upload to.");
  if (onClash === "replace" && !may.replace) throw forbidden("Your role can add files there but not replace them. Keep both or skip instead.");
  const job = await startUnpack({
    bucket,
    zipKey: key,
    zipSize: head.size,
    dest,
    onClash,
    startedBy: principalKey(ctx.principal),
    by: { label: principalLabel(ctx.principal), via: requestContext.getStore()?.source ?? "web" },
    guard: (plan) => {
      checkUploadBudget(ctx.principal, plan.bytes);
      checkGuestUpload(ctx.principal, plan.bytes);
    },
    written: (bytes) => recordGuestUpload(ctx.principal, bytes),
  });
  logActivity(ctx.principal, "zip.unpack", bucket.id, key, { dest, files: job.total_files, bytes: job.total_bytes, onClash });
  return { job: publicUnpack(job) };
});

function ownJob(ctx: Ctx) {
  const job = getUnpack(ctx.params.id);
  if (job.started_by !== principalKey(ctx.principal) && ctx.principal.type !== "owner") throw notFound("That unpacking job isn’t here any more.");
  requireRole(ctx.principal, job.bucket_id, job.zip_key, "read");
  return job;
}

route("GET", "/zip/unpack/:id", (ctx) => ({ job: publicUnpack(ownJob(ctx)) }));

route("POST", "/zip/unpack/:id/cancel", (ctx) => {
  const job = ownJob(ctx);
  if (job.state !== "running") throw conflict("This unpacking job has already finished.", "unpack_finished");
  cancelUnpack(job.id);
  return { job: publicUnpack(job), cancelling: true };
});

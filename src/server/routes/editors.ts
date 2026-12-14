import { route, str, type Ctx } from "../http";
import { allowsDownload, can, principalLabel, requireRole, roleAt } from "@/lib/access";
import { getBucket } from "@/lib/buckets";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { ARCHIVED, headObject, restoreStateOf } from "@/lib/files";
import { logActivity, requestContext } from "@/lib/activity";
import { isFolderKey, nameOf, parentOf } from "@/lib/paths";
import { imageInfo, parseImageEdit, readText, saveImage, writeText, writeTextCopy, type Eol } from "@/lib/editors";
import { listZip, openEntry } from "@/lib/zip";
import { assertUnlocked } from "@/lib/storage-classes";

function target(ctx: Ctx, source: "query" | "body") {
  const id = Number(source === "query" ? ctx.query.get("bucket") : ctx.body.bucket);
  if (!Number.isInteger(id) || id < 1) throw badRequest("Missing storage.");
  const key = str(source === "query" ? ctx.query.get("key") : ctx.body.key);
  if (!key || isFolderKey(key)) throw badRequest("Pick a file.");
  return { bucket: getBucket(id), key };
}

const by = (ctx: Ctx) => ({ label: principalLabel(ctx.principal), via: requestContext.getStore()?.source ?? "web" });

route("GET", "/edit/text", async (ctx) => {
  const { bucket, key } = target(ctx, "query");
  requireRole(ctx.principal, bucket.id, key, "read");
  return { ...(await readText(bucket, key)), copy: can(roleAt(ctx.principal, bucket.id, parentOf(key)), "upload") };
});

route("POST", "/edit/text/copy", async (ctx) => {
  const { bucket, key } = target(ctx, "body");
  requireRole(ctx.principal, bucket.id, key, "modify");
  if (typeof ctx.body.text !== "string") throw badRequest("Send the text to save.");
  const eol: Eol = ctx.body.eol === "crlf" ? "crlf" : "lf";
  const r = await writeTextCopy(bucket, key, {
    text: ctx.body.text,
    eol,
    bom: ctx.body.bom === true,
    by: by(ctx),
    mayCreate: (k) => {
      if (!can(roleAt(ctx.principal, bucket.id, k), "upload")) throw forbidden("You can change this file but not add new files beside it.");
    },
  });
  logActivity(ctx.principal, "file.edit-copy", bucket.id, r.key, { from: key, size: r.size });
  return r;
});

route("POST", "/edit/text", async (ctx) => {
  const { bucket, key } = target(ctx, "body");
  requireRole(ctx.principal, bucket.id, key, "modify");
  assertUnlocked(bucket.id, [key]);
  if (typeof ctx.body.text !== "string") throw badRequest("Send the text to save.");
  const baseEtag = str(ctx.body.baseEtag);
  const force = ctx.body.force === true;
  if (!baseEtag && !force) throw badRequest("Missing the version you started from.");
  const eol: Eol = ctx.body.eol === "crlf" ? "crlf" : "lf";
  const r = await writeText(bucket, key, { text: ctx.body.text, baseEtag, eol, bom: ctx.body.bom === true, force, by: by(ctx) });
  logActivity(ctx.principal, "file.edit", bucket.id, key, { size: r.size });
  return r;
});

route("GET", "/edit/image", async (ctx) => {
  const { bucket, key } = target(ctx, "query");
  requireRole(ctx.principal, bucket.id, key, "modify");
  // A share on a single file covers that file only, so copies beside it need upload access to the folder.
  return imageInfo(bucket, key, can(roleAt(ctx.principal, bucket.id, parentOf(key)), "upload"));
});

route("POST", "/edit/image", async (ctx) => {
  const { bucket, key } = target(ctx, "body");
  requireRole(ctx.principal, bucket.id, key, "modify");
  const mode = ctx.body.mode === "replace" ? "replace" : "copy";
  if (mode === "replace") assertUnlocked(bucket.id, [key]);
  const edit = parseImageEdit(ctx.body);
  const r = await saveImage(bucket, key, edit, {
    mode,
    baseEtag: str(ctx.body.baseEtag) || null,
    by: by(ctx),
    mayCreate: (k) => {
      if (!can(roleAt(ctx.principal, bucket.id, k), "upload")) throw forbidden("You can change this picture but not add new files beside it. Replace the original instead.");
    },
  });
  logActivity(ctx.principal, mode === "replace" ? "file.edit" : "file.edit-copy", bucket.id, r.key, { from: key, size: r.size });
  return r;
});

async function zipTarget(ctx: Ctx) {
  const { bucket, key } = target(ctx, "query");
  requireRole(ctx.principal, bucket.id, key, "read");
  const head = await headObject(bucket, key);
  if (!head) throw notFound("This file isn't in your storage any more.");
  if (ARCHIVED.has(head.storageClass) && restoreStateOf(head.storageClass, head.restore) !== "restored") {
    throw conflict("This file is resting in Archive. Restore it to look inside.", "archived");
  }
  return { bucket, key, head };
}

route("GET", "/zip/list", async (ctx) => {
  const { bucket, key, head } = await zipTarget(ctx);
  const { entries, comment } = await listZip(bucket, key, head.size);
  return {
    size: head.size,
    comment,
    download: allowsDownload(ctx.principal, bucket.id, key),
    entries: entries.map(({ index, path, folder, size, compressedSize, modified, modifiedLocal, encrypted, supported }) => ({
      index,
      path,
      folder,
      size,
      compressedSize,
      modified,
      modifiedLocal,
      encrypted,
      supported,
    })),
  };
});

route("GET", "/zip/entry", async (ctx) => {
  const { bucket, key, head } = await zipTarget(ctx);
  if (!allowsDownload(ctx.principal, bucket.id, key)) throw notFound("Downloads are turned off for this link.");
  const index = Number(ctx.query.get("index"));
  if (!Number.isInteger(index) || index < 0) throw badRequest("Pick a file inside the zip.");
  const { entries } = await listZip(bucket, key, head.size);
  const entry = entries.find((e) => e.index === index);
  if (!entry) throw notFound("That file isn't in the zip.");
  const stream = await openEntry(bucket, key, entry);
  const name = nameOf(entry.path) || "file";
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  if (ctx.principal.type === "link") logActivity(ctx.principal, "link.download", bucket.id, key, { entry: entry.path });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(entry.size),
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

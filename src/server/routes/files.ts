import fs from "node:fs";
import { route, str, strList, json, num, type Ctx } from "../http";
import { allowsDownload, covers, principalKey, principalLabel, principalUser, requireLinkLive, requireOwner, requireRole, roleAt, scopesOf, can, type Principal } from "@/lib/access";
import { getBucket, listBuckets } from "@/lib/buckets";
import { s3ErrorMessage, type BucketRow } from "@/lib/s3";
import { badRequest, conflict, notFound, type HttpError } from "@/lib/errors";
import { folderExists, folderStats, getObjectRow, hasArchived, isScanning, lastChecked, listChildren, rangeEnd, refreshPrefix, storageRead, type ObjectRow } from "@/lib/indexer";
import { ancestorsOf, isFolderKey, nameOf, normalizePrefix, parentOf, validateKey } from "@/lib/paths";
import {
  ARCHIVED,
  createFolder,
  deleteItems,
  headObject,
  listForDownload,
  moveItems,
  presignGet,
  restoreStateOf,
  syncObject,
} from "@/lib/files";
import { abortUpload, completeUpload, getUpload, listUploadedParts, signParts, startUpload, type OnConflict } from "@/lib/uploads";
import { countLinkDownload, listShares, publicShare } from "@/lib/shares";
import { copyItems } from "@/lib/copy";
import { logActivity } from "@/lib/activity";
import { getDb } from "@/lib/db";
import { search, searchCounts } from "@/lib/search";
import { photoTagCounts, withTags } from "@/lib/tags";
import { listDeleted, purgeDeleted, rememberDeletes, restoreDeleted, UNDO_MAX_KEYS, undoDeletes, versionsOf } from "@/lib/deleted";
import { canResize, hasThumb, previewFor, previewWaiting, thumbFile, wantThumbs } from "@/lib/thumbs";
import { checkUploadBudget, measureDelete, requireDeleteConfirm } from "@/lib/cost";
import { notifyBigDeletePaused } from "@/lib/notifications";
import { requestContext } from "@/lib/activity";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { s3 } from "@/lib/s3";
import { isStarred, starredKeys } from "@/lib/stars";
import { assertUnlocked, lockedUntil } from "@/lib/storage-classes";
import { assertLinkDownload, checkGuestUpload, linkDownloadPaused, recordGuestUpload, recordSent } from "@/lib/usage";
import { pauseDelete, shouldPause, waitingPauseFor } from "@/lib/paused-deletes";
import { getOwner } from "@/lib/auth";
import { shownAt, takenWall } from "@/lib/wall-clock";
import { thumbnailsEnabled } from "@/lib/config";
import { installTimeZone } from "@/lib/settings";
import { foldersInside } from "@/lib/folder-covers";
import { looksIn, setFolderLook } from "@/lib/folder-looks";
import { hiddenLength, shownCrumbs, shownStorageName } from "@/lib/link-view";

function bucketFrom(ctx: Ctx, source: "query" | "body" = "query"): BucketRow {
  const raw = source === "query" ? ctx.query.get("bucket") : ctx.body.bucket;
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw badRequest("Pick a storage.");
  return getBucket(id);
}

export function shareCounts(p: Principal, bucketId: number): Map<string, number> {
  const out = new Map<string, number>();
  if (p.type !== "owner") return out;
  for (const s of listShares({ bucketId })) out.set(s.target, (out.get(s.target) ?? 0) + 1);
  return out;
}

export function fileJson(o: ObjectRow, shares: Map<string, number>) {
  return {
    key: o.key,
    name: o.name,
    size: o.size,
    lastModified: o.last_modified,
    kind: o.kind,
    storageClass: o.storage_class,
    archived: ARCHIVED.has(o.storage_class ?? ""),
    thumb: !!o.thumb && !["fail", "none"].includes(o.thumb),
    shared: shares.get(o.key) ?? 0,
    uploadedBy: o.uploaded_by ?? null,
  };
}

const STRIP_REACH = 20;
const UNAVAILABLE = "These files can't be opened right now. Try again in a little while.";

// Link visitors download through the API so each download is counted.
async function downloadUrlFor(ctx: Ctx, bucket: BucketRow, key: string) {
  const p = ctx.principal;
  if (p.type !== "link" || !p.share.link_token) return presignGet(bucket, key, { download: true });
  if (linkDownloadPaused(p, getObjectRow(bucket.id, key)?.size ?? 0)) return null;
  const q = new URLSearchParams({ bucket: String(bucket.id), key, link: p.share.link_token });
  return `${ctx.origin}/api/v1/download?${q}`;
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | "timeout"> {
  return Promise.race([p, new Promise<"timeout">((r) => setTimeout(() => r("timeout"), ms))]);
}

route("GET", "/list", async (ctx) => {
  const bucket = bucketFrom(ctx);
  const prefix = normalizePrefix(ctx.query.get("prefix"));
  const role = requireRole(ctx.principal, bucket.id, prefix, "read");
  let error: string | null = null;
  // peek=1 reads the index as it is, for pages that only want to see previews arrive.
  if (ctx.query.get("peek") !== "1") {
    try {
      await withTimeout(refreshPrefix(bucket, prefix, { force: ctx.query.get("refresh") === "1" }), 6000);
    } catch (err) {
      error = s3ErrorMessage(err);
    }
  }
  if (prefix && !folderExists(bucket.id, prefix)) {
    if (!error) throw notFound("This folder doesn't exist.");
  }
  const { folders, files } = listChildren(bucket.id, prefix);
  const shares = shareCounts(ctx.principal, bucket.id);
  const user = principalUser(ctx.principal);
  const stars = user ? starredKeys(user.id, bucket.id, prefix) : new Set<string>();
  const fresh = getBucket(bucket.id);
  const isOwner = ctx.principal.type === "owner";
  const waiting = previewWaiting();
  const pending = files.filter(waiting).length;
  if (pending) wantThumbs(bucket.id, prefix);
  const inside = foldersInside(bucket.id, folders.map((f) => f.prefix));
  const looks = looksIn(bucket.id, prefix);
  const visitor = ctx.principal.type === "link";
  const shownName = shownStorageName(ctx.principal, fresh.name);
  return {
    checkedAt: visitor ? null : lastChecked(bucket.id, prefix),
    canCheck: !visitor,
    previews: { waiting: pending, total: pending + files.filter((o) => !!o.thumb && !["fail", "none"].includes(o.thumb)).length },
    bucket: {
      id: fresh.id,
      name: shownName,
      only: isOwner && listBuckets().length === 1,
      region: isOwner ? fresh.region : null,
      reachable: !!fresh.reachable,
      lastError: isOwner ? fresh.last_error : null,
      lastErrorCode: isOwner ? fresh.last_error_code : null,
      lastErrorAt: isOwner ? fresh.last_error_at : null,
      lastGoodScanAt: fresh.last_good_scan_at,
      versioning: fresh.versioning,
    },
    prefix,
    role,
    can: {
      upload: can(role, "upload"),
      modify: can(role, "modify"),
      share: can(role, "share"),
      download: allowsDownload(ctx.principal, bucket.id, prefix),
      star: !!user,
      keeping: !fresh.endpoint,
    },
    you: principalLabel(ctx.principal),
    crumbs: shownCrumbs(ctx.principal, [{ name: shownName, prefix: "" }, ...ancestorsOf(prefix).map((c) => ({ name: nameOf(c), prefix: c }))]).map((c) => ({
      ...c,
      accessible: !!roleAt(ctx.principal, bucket.id, c.prefix),
    })),
    folders: folders.map((f) => ({
      key: f.prefix,
      name: f.name,
      items: f.items,
      bytes: f.bytes,
      lastModified: f.lastModified,
      shared: shares.get(f.prefix) ?? 0,
      starred: stars.has(f.prefix),
      archived: isOwner && hasArchived(bucket.id, f.prefix),
      covers: inside.get(f.prefix)?.covers ?? [],
      kinds: inside.get(f.prefix)?.kinds ?? [],
      look: looks.get(f.prefix) ?? {},
    })),
    archived: isOwner && hasArchived(bucket.id, prefix),
    files: files.map((o) => ({ ...fileJson(o, shares), takenAt: o.kind === "image" || o.kind === "video" ? takenWall(o) : null, starred: stars.has(o.key), previewPending: waiting(o) })),
    error: error && !isOwner ? UNAVAILABLE : error,
    scanning: isScanning(bucket.id) || fresh.scan_state === "running",
    scan: { state: fresh.scan_state, listed: fresh.scan_listed, finishedAt: fresh.scan_finished_at },
  };
});

route("GET", "/object", async (ctx) => {
  const bucket = bucketFrom(ctx);
  const key = str(ctx.query.get("key"));
  if (!key) throw badRequest("Pick a file.");
  const role = requireRole(ctx.principal, bucket.id, key, "read");
  const isOwner = ctx.principal.type === "owner";
  const user = principalUser(ctx.principal);
  const starred = user ? isStarred(user.id, bucket.id, key) : false;
  const sharesOnIt = isOwner ? listShares({ bucketId: bucket.id, target: key }).map((s) => publicShare(s, ctx.origin)) : [];
  if (isFolderKey(key)) {
    if (!folderExists(bucket.id, key)) throw notFound("This folder doesn't exist.");
    return {
      type: "folder",
      key,
      name: nameOf(key),
      bucket: { id: bucket.id, name: shownStorageName(ctx.principal, bucket.name) },
      role,
      stats: folderStats(bucket.id, key),
      shares: sharesOnIt,
      starred,
      can: { star: !!user },
    };
  }
  const head = await headObject(bucket, key);
  if (!head) {
    await syncObject(bucket, key);
    throw notFound("This file isn't there any more.");
  }
  const row = getObjectRow(bucket.id, key) ?? (await syncObject(bucket, key), getObjectRow(bucket.id, key));
  const restore = restoreStateOf(head.storageClass, head.restore);
  const readable = restore === "none" || restore === "restored";
  const kind = row?.kind ?? "other";
  const parentAccessible = roleAt(ctx.principal, bucket.id, parentOf(key)) !== null;
  const siblings =
    parentAccessible
      ? (getDb()
          .prepare("select key, kind, thumb from objects where bucket_id = ? and parent = ? and kind in ('image', 'video') order by name collate nocase")
          .all(bucket.id, parentOf(key)) as { key: string; kind: string; thumb: string | null }[])
      : [];
  const index = siblings.findIndex((s) => s.key === key);
  const prev = index > 0 ? siblings[index - 1].key : null;
  const next = index >= 0 && index < siblings.length - 1 ? siblings[index + 1].key : null;
  const strip = index >= 0 ? siblings.slice(Math.max(0, index - STRIP_REACH), index + STRIP_REACH + 1).map((o) => ({ key: o.key, thumb: hasThumb(o) })) : [];
  const near = [prev, next]
    .map((k) => (k ? getObjectRow(bucket.id, k) : null))
    .filter((o) => !!o)
    .map((o) => ({ key: o.key, thumb: hasThumb(o), preview: canResize(o), v: o.last_modified }));
  // The index's date when it agrees with the file's own, so a preview loaded ahead has the same address as the one opened next.
  const stamp = row && Math.abs(row.last_modified - head.lastModified) < 1000 ? row.last_modified : head.lastModified;
  const downloads = allowsDownload(ctx.principal, bucket.id, key);
  const fullSize = Math.max(row?.size ?? 0, head.size);
  const viewPaused = readable ? linkDownloadPaused(ctx.principal, fullSize) : null;
  const previewable = kind === "image" && readable && !!row && row.size <= 60 * 1024 ** 2;
  const viewUrl = readable && !viewPaused ? await presignGet(bucket, key, { expiresIn: kind === "video" ? 6 * 3600 : 3600 }) : null;
  // The viewer loads these in full straight away, so a link visitor's view is sent data like a download.
  if (viewUrl && ctx.principal.type === "link" && !ctx.principal.byOwner && (["video", "audio", "pdf"].includes(kind) || (kind === "image" && !previewable))) {
    recordSent(bucket.region, 1, fullSize);
  }
  const versions = isOwner && bucket.versioning && bucket.versioning !== "Off" ? await versionsOf(bucket, key).catch(() => []) : [];
  return {
    type: "file",
    key,
    name: nameOf(key),
    bucket: { id: bucket.id, name: shownStorageName(ctx.principal, bucket.name) },
    hidden: hiddenLength(ctx.principal),
    role,
    can: { modify: can(role, "modify"), share: can(role, "share"), star: !!user, keeping: !bucket.endpoint },
    starred,
    kind,
    size: head.size,
    lastModified: head.lastModified,
    contentType: head.contentType,
    storageClass: head.storageClass,
    restore,
    viewUrl,
    viewPaused,
    downloadUrl: readable && downloads ? await downloadUrlFor(ctx, bucket, key) : null,
    previewable,
    uploadedBy: row?.uploaded_by ?? null,
    uploadedVia: row?.uploaded_via ?? null,
    media: row
      ? { takenAt: takenWall(row), width: row.width, height: row.height, camera: row.camera, duration: row.duration, info: row.media_info }
      : null,
    position: index >= 0 ? { index: index + 1, total: siblings.length } : null,
    versions,
    parentAccessible,
    prev,
    next,
    near,
    strip,
    thumb: !!row && hasThumb(row),
    stamp,
    shares: sharesOnIt,
    lockedUntil: lockedUntil(bucket.id, key),
  };
});

route("GET", "/object/version", async (ctx) => {
  requireOwner(ctx.principal);
  const bucket = bucketFrom(ctx);
  const key = str(ctx.query.get("key"));
  const versionId = str(ctx.query.get("versionId"));
  const url = await s3(bucket).presign(
    new GetObjectCommand({ Bucket: bucket.name, Key: key, VersionId: versionId, ResponseContentDisposition: `inline; filename*=UTF-8''${encodeURIComponent(nameOf(key))}` }),
    3600,
  );
  return new Response(null, { status: 302, headers: { Location: url } });
});

route("GET", "/preview", async (ctx) => {
  const bucket = bucketFrom(ctx);
  const key = str(ctx.query.get("key"));
  requireRole(ctx.principal, bucket.id, key, "read");
  const row = getObjectRow(bucket.id, key);
  const buf = row ? await previewFor(bucket, row) : null;
  if (!buf) return json({ error: { message: "No preview for this file." } }, 404);
  return new Response(new Uint8Array(buf), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400" } });
});

route("GET", "/recent", (ctx) => {
  const bucket = bucketFrom(ctx);
  requireRole(ctx.principal, bucket.id, "", "read");
  const rows = getDb().prepare("select * from objects where bucket_id = ? order by last_modified desc limit 8").all(bucket.id) as ObjectRow[];
  return { files: rows.map((o) => fileJson(o, shareCounts(ctx.principal, bucket.id))) };
});

route("GET", "/download", async (ctx) => {
  const bucket = bucketFrom(ctx);
  const key = str(ctx.query.get("key"));
  requireRole(ctx.principal, bucket.id, key, "read");
  if (!allowsDownload(ctx.principal, bucket.id, key)) throw notFound("Downloads are turned off for this link.");
  const row = getObjectRow(bucket.id, key);
  if (row && ARCHIVED.has(row.storage_class ?? "")) {
    const head = await headObject(bucket, key);
    if (restoreStateOf(head?.storageClass ?? null, head?.restore ?? null) !== "restored") throw conflict("This file is resting in Archive. Restore it to download it.", "archived");
  }
  const inline = ctx.query.get("inline") === "1";
  const size = row?.size ?? 0;
  assertLinkDownload(ctx.principal, [size]);
  const location = await presignGet(bucket, key, { download: !inline });
  if (ctx.principal.type === "link") {
    if (!inline) {
      countLinkDownload(ctx.principal);
      logActivity(ctx.principal, "link.download", bucket.id, key, { count: 1 });
    }
    if (!ctx.principal.byOwner) recordSent(bucket.region, 1, size);
  }
  return new Response(null, { status: 302, headers: { Location: location } });
});

route("GET", "/thumb", (ctx) => {
  const bucket = bucketFrom(ctx);
  const key = str(ctx.query.get("key"));
  requireRole(ctx.principal, bucket.id, key, "read");
  const row = getObjectRow(bucket.id, key);
  if (!row?.thumb || !hasThumb(row)) return json({ error: { message: "No thumbnail yet." } }, 404);
  const file = thumbFile(bucket.id, row.thumb);
  if (!fs.existsSync(file)) return json({ error: { message: "No thumbnail yet." } }, 404);
  return new Response(fs.readFileSync(file), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400" } });
});

route("POST", "/folders", async (ctx) => {
  const bucket = bucketFrom(ctx, "body");
  const parent = normalizePrefix(str(ctx.body.prefix));
  requireRole(ctx.principal, bucket.id, parent, "upload");
  const key = await createFolder(bucket, parent, str(ctx.body.name));
  logActivity(ctx.principal, "folder.create", bucket.id, key);
  return { key };
});

route("POST", "/folders/look", (ctx) => {
  const bucket = bucketFrom(ctx, "body");
  const key = str(ctx.body.key);
  // Asked first, so the answer never tells someone whether a folder they can't open exists.
  requireRole(ctx.principal, bucket.id, key, "modify");
  if (!isFolderKey(key) || !folderExists(bucket.id, key)) throw notFound("This folder doesn't exist.");
  const look = setFolderLook(bucket.id, key, { color: ctx.body.color, emoji: ctx.body.emoji });
  logActivity(ctx.principal, "folder.look", bucket.id, key, { color: look.color ?? null, emoji: !!look.emoji });
  return { look };
});

route("POST", "/uploads/start", async (ctx) => {
  const bucket = bucketFrom(ctx, "body");
  const prefix = normalizePrefix(str(ctx.body.prefix));
  const role = requireRole(ctx.principal, bucket.id, prefix, "upload");
  const onConflict = (["ask", "replace", "keepBoth", "skip", "skipSame"].includes(str(ctx.body.onConflict)) ? str(ctx.body.onConflict) : "ask") as OnConflict;
  if (prefix && !folderExists(bucket.id, prefix)) throw notFound("The destination folder doesn't exist.");
  checkUploadBudget(ctx.principal, Number(ctx.body.size) || 0);
  checkGuestUpload(ctx.principal, Number(ctx.body.size) || 0);
  return startUpload(bucket, role, principalKey(ctx.principal), {
    prefix,
    path: str(ctx.body.path),
    size: num(ctx.body.size),
    type: str(ctx.body.type),
    onConflict,
  });
});

function uploadFrom(ctx: Ctx) {
  const upload = getUpload(ctx.params.id, principalKey(ctx.principal));
  const bucket = getBucket(upload.bucket_id);
  requireRole(ctx.principal, bucket.id, upload.key, "upload");
  return { upload, bucket };
}

route("POST", "/uploads/:id/sign", async (ctx) => {
  const { upload, bucket } = uploadFrom(ctx);
  const parts = Array.isArray(ctx.body.partNumbers) ? (ctx.body.partNumbers as unknown[]).map(Number) : [];
  return { urls: await signParts(bucket, upload, parts) };
});

route("GET", "/uploads/:id/parts", async (ctx) => {
  const { upload, bucket } = uploadFrom(ctx);
  return { key: upload.key, size: upload.size, partSize: upload.part_size, parts: await listUploadedParts(bucket, upload) };
});

route("POST", "/uploads/:id/complete", async (ctx) => {
  const { upload, bucket } = uploadFrom(ctx);
  const parts = Array.isArray(ctx.body.parts)
    ? (ctx.body.parts as { PartNumber: unknown; ETag: unknown }[]).map((p) => ({ PartNumber: Number(p.PartNumber), ETag: String(p.ETag) }))
    : undefined;
  const head = await completeUpload(bucket, upload, parts, { label: principalLabel(ctx.principal), via: requestContext.getStore()?.source ?? "web" });
  logActivity(ctx.principal, "file.upload", bucket.id, upload.key, { size: head.size });
  recordGuestUpload(ctx.principal, head.size);
  return { key: upload.key, size: head.size };
});

route("POST", "/uploads/:id/abort", async (ctx) => {
  const { upload, bucket } = uploadFrom(ctx);
  await abortUpload(bucket, upload);
  return { ok: true };
});

route("POST", "/files/move", async (ctx) => {
  const bucket = bucketFrom(ctx, "body");
  const keys = strList(ctx.body.keys);
  const dest = normalizePrefix(str(ctx.body.dest));
  for (const k of keys) requireRole(ctx.principal, bucket.id, k, "modify");
  requireRole(ctx.principal, bucket.id, dest, "modify");
  assertUnlocked(bucket.id, keys);
  const log = (detail: Record<string, unknown>) =>
    logActivity(ctx.principal, "file.move", bucket.id, keys.length === 1 ? keys[0] : null, { keys: keys.slice(0, 50), dest, ...detail });
  try {
    const r = await moveItems(bucket, keys.map((key) => ({ key })), dest);
    log({});
    return r;
  } catch (err) {
    const moved = Number((err as HttpError).extra?.moved ?? 0);
    if (moved > 0) log({ count: moved, partial: true });
    throw err;
  }
});

route("POST", "/files/copy", async (ctx) => {
  const bucket = bucketFrom(ctx, "body");
  const keys = strList(ctx.body.keys);
  const dest = normalizePrefix(str(ctx.body.dest));
  for (const k of keys) requireRole(ctx.principal, bucket.id, k, "read");
  requireRole(ctx.principal, bucket.id, dest, "upload");
  const log = (detail: Record<string, unknown>) =>
    logActivity(ctx.principal, "file.copy", bucket.id, keys.length === 1 ? keys[0] : null, { keys: keys.slice(0, 50), dest, ...detail });
  try {
    const r = await copyItems(bucket, keys, dest, { label: principalLabel(ctx.principal), via: requestContext.getStore()?.source ?? "web" });
    log({ count: r.copied, to: r.to.slice(0, 50) });
    return r;
  } catch (err) {
    const copied = Number((err as HttpError).extra?.copied ?? 0);
    if (copied > 0) log({ count: copied, partial: true });
    throw err;
  }
});

route("POST", "/files/rename", async (ctx) => {
  const bucket = bucketFrom(ctx, "body");
  const key = str(ctx.body.key);
  requireRole(ctx.principal, bucket.id, key, "modify");
  const parent = parentOf(key);
  requireRole(ctx.principal, bucket.id, parent + str(ctx.body.name) + (isFolderKey(key) ? "/" : ""), "modify");
  assertUnlocked(bucket.id, [key]);
  const r = await moveItems(bucket, [{ key }], parent, str(ctx.body.name));
  logActivity(ctx.principal, "file.rename", bucket.id, key, { to: r.to[0] });
  return r;
});

route("POST", "/files/delete", async (ctx) => {
  const bucket = bucketFrom(ctx, "body");
  const keys = strList(ctx.body.keys);
  if (!keys.length) throw badRequest("Pick something to delete.");
  for (const k of keys) requireRole(ctx.principal, bucket.id, k, "modify");
  assertUnlocked(bucket.id, keys);
  const folderRule = ctx.principal.type !== "token";
  const measured = measureDelete(bucket.id, keys, { folderRule });
  const waiting = waitingPauseFor(ctx.principal, bucket.id, keys);
  if (waiting || shouldPause(ctx.principal, measured)) {
    const paused = waiting ?? (await pauseDelete(ctx.principal, bucket, keys, measured));
    return { deleted: waiting ? 0 : paused.early, recoverable: bucket.versioning === "Enabled", undo: false, paused: { ...paused, owner: (ctx.principal.type === "guest" && getOwner()?.name) || "the owner", told: ctx.principal.type === "guest" } };
  }
  let size: ReturnType<typeof requireDeleteConfirm>;
  try {
    size = requireDeleteConfirm(bucket.id, keys, ctx.body.confirm, { folderRule });
  } catch (err) {
    notifyBigDeletePaused(ctx.principal, bucket.id, keys, err);
    throw err;
  }
  const { deleted, markers } = await deleteItems(bucket, keys.map((key) => ({ key })));
  logActivity(ctx.principal, "file.delete", bucket.id, keys.length === 1 ? keys[0] : null, { keys: keys.slice(0, 50), count: deleted, ...(size.needsConfirm ? { confirmed: true } : {}) });
  const undo = new Set(keys).size <= UNDO_MAX_KEYS && rememberDeletes(bucket, principalKey(ctx.principal), markers);
  return { deleted, recoverable: bucket.versioning === "Enabled", undo };
});

route("POST", "/files/download-list", async (ctx) => {
  const bucket = bucketFrom(ctx, "body");
  const keys = strList(ctx.body.keys);
  const out: { key: string; path: string; size: number; url: string }[] = [];
  for (const k of keys) {
    requireRole(ctx.principal, bucket.id, k, "read");
    if (!allowsDownload(ctx.principal, bucket.id, k)) throw notFound("Downloads are turned off for this link.");
    const base = parentOf(k);
    const entries = isFolderKey(k) ? await listForDownload(bucket, k) : [{ key: k, size: getObjectRow(bucket.id, k)?.size ?? 0 }];
    assertLinkDownload(ctx.principal, entries.map((e) => e.size));
    for (const e of entries) out.push({ key: e.key, path: e.key.slice(base.length), size: e.size, url: await presignGet(bucket, e.key, { download: true, expiresIn: 6 * 3600 }) });
    if (out.length > 5000) throw badRequest("Download up to 5,000 files at a time.");
  }
  if (ctx.principal.type === "link" && out.length) {
    countLinkDownload(ctx.principal);
    logActivity(ctx.principal, "link.download", bucket.id, keys.length === 1 ? keys[0] : null, { count: out.length });
    if (!ctx.principal.byOwner) recordSent(bucket.region, out.length, out.reduce((a, f) => a + f.size, 0));
  }
  return { files: out };
});

// Mirrors what the background reader picks up, so nothing waits here that will never be read.
const DATE_UNREAD = "coalesce(meta_state is null and taken_at is null and storage_class not in ('GLACIER', 'DEEP_ARCHIVE'), 0)";

function photoScope(ctx: Ctx): { base: string; args: (string | number)[]; bucket: number | null } | null {
  requireLinkLive(ctx.principal);
  const scopes = scopesOf(ctx.principal);
  if (ctx.principal.type === "anon") throw notFound();
  const bucket = Number(ctx.query.get("bucket")) || null;
  const tagParam = ctx.query.get("tag");
  const tagId = tagParam ? Number(tagParam) : null;
  if (tagId !== null && (!Number.isInteger(tagId) || tagId < 1)) throw badRequest("Pick a tag from the list.");
  if (tagId !== null && ctx.principal.type !== "owner" && ctx.principal.type !== "guest") throw badRequest("Tags are only for people signed in to Drey.");
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (bucket) (where.push("bucket_id = ?"), args.push(bucket));
  if (scopes !== "all") {
    if (!scopes.length) return null;
    const parts: string[] = [];
    for (const s of scopes) {
      if (s.type === "bucket") (parts.push("bucket_id = ?"), args.push(s.bucketId));
      else if (s.type === "folder") (parts.push("(bucket_id = ? and key >= ? and key < ?)"), args.push(s.bucketId, s.target, rangeEnd(s.target)));
      else (parts.push("(bucket_id = ? and key = ?)"), args.push(s.bucketId, s.target));
    }
    where.push("(" + parts.join(" or ") + ")");
  }
  if (tagId) (where.push("exists (select 1 from file_tags ft where ft.bucket_id = objects.bucket_id and ft.key = objects.key and ft.tag_id = ?)"), args.push(tagId));
  return { base: ["kind in ('image', 'video')", ...where].join(" and "), args, bucket };
}

const kindFilter = (kind: string | null) => (kind === "image" || kind === "video" ? `kind = '${kind}'` : "1");

// How many photos still wait for their date to be read, and for a preview to be made.
function photoProgress(scope: { base: string; args: (string | number)[]; bucket: number | null }, kind: string | null) {
  const r = getDb()
    .prepare(`select count(*) as total, coalesce(sum(${DATE_UNREAD}), 0) as unread, coalesce(sum(thumb is null), 0) as unmade from objects where ${scope.base} and ${kindFilter(kind)}`)
    .get(...scope.args) as { total: number; unread: number; unmade: number };
  const read = storageRead(scope.bucket);
  return { sorting: r.unread, previews: { waiting: thumbnailsEnabled() ? r.unmade : 0, total: r.total }, checkedAt: read.at, checking: read.running };
}

route("GET", "/photos/progress", (ctx) => {
  const scope = photoScope(ctx);
  if (!scope) return { sorting: 0, previews: { waiting: 0, total: 0 }, checkedAt: null, checking: false };
  return photoProgress(scope, ctx.query.get("kind"));
});

route("GET", "/photos", (ctx) => {
  const scope = photoScope(ctx);
  // With sorted=1, photos whose date is still being read come back apart instead of under their upload date.
  const split = ctx.query.get("sorted") === "1";
  const empty = { items: [], next: null, counts: { all: 0, image: 0, video: 0 }, years: [], sorting: { count: 0, items: [] }, previews: { waiting: 0, total: 0 }, checkedAt: null, checking: false, canCheck: false };
  if (!scope) return empty;
  const before = Number(ctx.query.get("before")) || Number.MAX_SAFE_INTEGER;
  const first = !ctx.query.has("before");
  const kind = ctx.query.get("kind");
  const when = "coalesce(taken_at, last_modified)";
  const { base, args } = scope;
  const kinds = kindFilter(kind);
  const dated = split ? `${DATE_UNREAD} = 0` : "1";
  const rows = getDb()
    .prepare(`select * from objects where ${base} and ${kinds} and ${dated} and ${when} < ? order by ${when} desc limit 300`)
    .all(...args, before) as ObjectRow[];
  const counts = getDb()
    .prepare(`select count(*) as all_count, sum(kind = 'image') as image, sum(kind = 'video') as video from objects where ${base}`)
    .get(...args) as { all_count: number; image: number | null; video: number | null };
  const years = getDb()
    .prepare(`select distinct cast(strftime('%Y', ${when} / 1000, 'unixepoch') as integer) as y from objects where ${base} and ${dated} order by y desc`)
    .all(...args) as { y: number }[];
  const names = new Map((getDb().prepare("select id, name from buckets").all() as { id: number; name: string }[]).map((b) => [b.id, b.name]));
  const zone = installTimeZone();
  const waiting = previewWaiting();
  // Stored order mixes camera clocks with real moments, so each page is put in the order its dates are shown.
  const json = (list: ObjectRow[]) =>
    withTags(
      ctx.principal,
      list
        .map((o) => ({ ...fileJson(o, new Map()), takenAt: takenWall(o, zone), at: shownAt(o, zone), previewPending: waiting(o), bucketId: o.bucket_id, bucketName: names.get(o.bucket_id) }))
        .sort((a, b) => b.at - a.at),
    );
  const progress = photoProgress(scope, kind);
  const unread =
    split && first && progress.sorting
      ? (getDb().prepare(`select * from objects where ${base} and ${kinds} and ${DATE_UNREAD} = 1 order by last_modified desc limit 60`).all(...args) as ObjectRow[])
      : [];
  return {
    items: json(rows),
    tagCounts: photoTagCounts(ctx.principal, scope.bucket),
    next: rows.length === 300 ? (rows[rows.length - 1].taken_at ?? rows[rows.length - 1].last_modified) : null,
    counts: { all: counts.all_count, image: counts.image ?? 0, video: counts.video ?? 0 },
    years: years.map((y) => y.y),
    sorting: { count: split ? progress.sorting : 0, items: json(unread) },
    previews: progress.previews,
    checkedAt: progress.checkedAt,
    checking: progress.checking,
    canCheck: ctx.principal.type === "owner",
  };
});


route("GET", "/search", (ctx) => {
  if (ctx.principal.type === "anon") throw notFound();
  requireLinkLive(ctx.principal);
  const started = performance.now();
  const q = str(ctx.query.get("q"));
  const sinceParam = ctx.query.get("since");
  const since =
    sinceParam === "year" ? new Date(new Date().getFullYear(), 0, 1).getTime() : sinceParam === "30d" ? Date.now() - 30 * 86400_000 : sinceParam === "7d" ? Date.now() - 7 * 86400_000 : undefined;
  let hits = search(ctx.principal, q, {
    bucketId: Number(ctx.query.get("bucket")) || undefined,
    kind: ctx.query.get("kind") || undefined,
    since,
  });
  const shared = ctx.query.get("shared");
  if (ctx.principal.type === "owner") {
    const active = listShares({});
    const isShared = (bucketId: number, key: string) => active.some((s) => s.bucket_id === bucketId && covers(s, key));
    hits = hits.map((h) => ({ ...h, shared: isShared(h.bucketId, h.key) }));
    if (shared === "yes") hits = hits.filter((h) => (h as { shared?: boolean }).shared);
    if (shared === "no") hits = hits.filter((h) => !(h as { shared?: boolean }).shared);
  }
  hits = withTags(ctx.principal, hits);
  return { q, hits, stats: { ...searchCounts(ctx.principal), ms: Math.round(performance.now() - started) } };
});

route("GET", "/deleted", async (ctx) => {
  requireOwner(ctx.principal);
  const bucket = bucketFrom(ctx);
  return listDeleted(bucket, {
    prefix: normalizePrefix(ctx.query.get("prefix")) || undefined,
    keyMarker: ctx.query.get("keyMarker") || undefined,
    versionIdMarker: ctx.query.get("versionIdMarker") || undefined,
  });
});

type DeletedRef = { key: string; versionId: string; type?: "deleted" | "version" };

function deletedRefs(ctx: Ctx): DeletedRef[] {
  if (Array.isArray(ctx.body.items)) {
    return (ctx.body.items as DeletedRef[]).slice(0, 1000).map((i) => ({ key: str(i.key), versionId: str(i.versionId), type: i.type === "version" ? "version" : "deleted" }));
  }
  return [{ key: str(ctx.body.key), versionId: str(ctx.body.versionId), type: ctx.body.type === "version" ? "version" : "deleted" }];
}

route("POST", "/deleted/restore", async (ctx) => {
  requireOwner(ctx.principal);
  const bucket = bucketFrom(ctx, "body");
  const restored: string[] = [];
  for (const ref of deletedRefs(ctx)) restored.push(await restoreDeleted(bucket, ref.key, ref.versionId, ref.type));
  logActivity(ctx.principal, "file.undelete", bucket.id, restored.length === 1 ? restored[0] : null, { keys: restored.slice(0, 50), count: restored.length });
  return { restored };
});

route("POST", "/deleted/undo", async (ctx) => {
  const bucket = bucketFrom(ctx, "body");
  const keys = [...new Set(strList(ctx.body.keys))];
  if (!keys.length) throw badRequest("Pick something to bring back.");
  if (keys.length > UNDO_MAX_KEYS) throw badRequest("Undo up to 1,000 items at a time.");
  for (const k of keys) {
    validateKey(k);
    requireRole(ctx.principal, bucket.id, k, "modify");
  }
  const r = await undoDeletes(bucket, principalKey(ctx.principal), keys);
  logActivity(ctx.principal, "file.undelete", bucket.id, r.restored.length === 1 ? r.restored[0] : null, { keys: r.restored.slice(0, 50), count: r.files, undo: true });
  return r;
});

route("POST", "/deleted/purge", async (ctx) => {
  requireOwner(ctx.principal);
  const bucket = bucketFrom(ctx, "body");
  let removed = 0;
  const refs = deletedRefs(ctx);
  for (const ref of refs) removed += await purgeDeleted(bucket, ref.key, ref.type === "version" ? ref.versionId : undefined);
  logActivity(ctx.principal, "file.purge", bucket.id, refs.length === 1 ? refs[0].key : null, { versions: removed, count: refs.length });
  return { removed };
});

import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateMultipartUploadCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  UploadPartCopyCommand,
  type _Object,
  type StorageClass,
} from "@aws-sdk/client-s3";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { badRequest, conflict, HttpError, notFound } from "./errors";
import { isHidden, nameOf, parentOf, validateKey, validateName } from "./paths";
import { folderExists, getObjectRow, indexFolder, indexObject, markChecked, unindexKeys, unindexPrefix } from "./indexer";
import { pool } from "./pool";
import { dropStars, moveStars } from "./stars";
import { dropFileTags, dropFolderTags, moveFileTags, moveFolderTags } from "./tags";
import { albumsDropKeys, albumsFollowMove } from "./albums";
import { folderRulesFollowMove } from "./notification-folders";
import { dropFolderLooks, moveFolderLooks } from "./folder-looks";
import { plural } from "@/client/format";

export const ARCHIVED = new Set(["GLACIER", "DEEP_ARCHIVE"]);
// Restored Archive files come back ready to use when copied or moved; every other class stays as it was.
export const classFor = (storageClass: string | null | undefined) => (storageClass && !ARCHIVED.has(storageClass) ? storageClass : undefined);
const GB = 1024 ** 3;
const MB = 1024 ** 2;

function contentDisposition(type: "inline" | "attachment", filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export async function presignGet(bucket: BucketRow, key: string, opts: { download?: boolean; expiresIn?: number; contentType?: string } = {}) {
  return s3(bucket).presign(
    new GetObjectCommand({
      Bucket: bucket.name,
      Key: key,
      ResponseContentDisposition: contentDisposition(opts.download ? "attachment" : "inline", nameOf(key)),
      ResponseContentType: opts.contentType,
    }),
    opts.expiresIn ?? 3600,
  );
}

export type HeadInfo = { size: number; lastModified: number; etag: string | null; storageClass: string; contentType: string | null; restore: string | null; versionId: string | null };

export async function headObject(bucket: BucketRow, key: string): Promise<HeadInfo | null> {
  try {
    const h = await s3(bucket).send(new HeadObjectCommand({ Bucket: bucket.name, Key: key }));
    return {
      size: h.ContentLength ?? 0,
      lastModified: h.LastModified ? new Date(h.LastModified).getTime() : Date.now(),
      etag: h.ETag?.replaceAll('"', "") ?? null,
      storageClass: h.StorageClass ?? "STANDARD",
      contentType: h.ContentType ?? null,
      restore: h.Restore ?? null,
      versionId: h.VersionId ?? null,
    };
  } catch (err) {
    const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (e.name === "NotFound" || e.name === "NoSuchKey" || e.$metadata?.httpStatusCode === 404) return null;
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
}

export async function syncObject(bucket: BucketRow, key: string): Promise<HeadInfo | null> {
  const h = await headObject(bucket, key);
  if (h) indexObject(bucket.id, { Key: key, Size: h.size, ETag: h.etag ?? undefined, LastModified: new Date(h.lastModified), StorageClass: h.storageClass as _Object["StorageClass"] });
  else unindexKeys(bucket.id, [key]);
  return h;
}

export async function createFolder(bucket: BucketRow, parent: string, name: string): Promise<string> {
  const key = validateKey(parent + validateName(name) + "/");
  if (folderExists(bucket.id, key) || getObjectRow(bucket.id, key.slice(0, -1))) throw conflict("Something with this name is already here.");
  try {
    await s3(bucket).send(new PutObjectCommand({ Bucket: bucket.name, Key: key, Body: "", IfNoneMatch: "*" }));
  } catch (err) {
    if ((err as { name?: string }).name === "PreconditionFailed") throw conflict("Something with this name is already here.");
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  indexFolder(bucket.id, key);
  dropFolderLooks(bucket.id, key);
  markChecked(bucket.id, key);
  return key;
}

export async function listAll(bucket: BucketRow, prefix: string, limit = Infinity): Promise<_Object[]> {
  const out: _Object[] = [];
  let token: string | undefined;
  do {
    const page = await s3(bucket).send(new ListObjectsV2Command({ Bucket: bucket.name, Prefix: prefix, ContinuationToken: token }));
    out.push(...(page.Contents ?? []));
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token && out.length <= limit);
  return out.filter((o) => o.Key && !isHidden(o.Key));
}

const copySource = (bucket: string, key: string) => `${bucket}/${encodeURIComponent(key).replace(/%2F/g, "/")}`;

export async function copyObject(bucket: BucketRow, from: string, to: string, size: number, storageClass?: string) {
  const client = s3(bucket);
  const StorageClass = storageClass as StorageClass | undefined;
  if (size <= 5 * GB) {
    await client.send(new CopyObjectCommand({ Bucket: bucket.name, Key: to, CopySource: copySource(bucket.name, from), MetadataDirective: "COPY", StorageClass }));
    return;
  }
  const partSize = Math.max(512 * MB, Math.ceil(size / 10_000));
  // Part copies don't carry the original's type or metadata over, so set them on the new upload.
  const head = await client.send(new HeadObjectCommand({ Bucket: bucket.name, Key: from }));
  const mp = await client.send(
    new CreateMultipartUploadCommand({
      Bucket: bucket.name,
      Key: to,
      StorageClass,
      ContentType: head.ContentType,
      ContentDisposition: head.ContentDisposition,
      ContentEncoding: head.ContentEncoding,
      CacheControl: head.CacheControl,
      Metadata: head.Metadata,
    }),
  );
  try {
    const count = Math.ceil(size / partSize);
    const parts = await pool(Array.from({ length: count }, (_, i) => i), 4, async (i) => {
      const start = i * partSize;
      const end = Math.min(size, start + partSize) - 1;
      const r = await client.send(
        new UploadPartCopyCommand({
          Bucket: bucket.name,
          Key: to,
          UploadId: mp.UploadId,
          PartNumber: i + 1,
          CopySource: copySource(bucket.name, from),
          CopySourceRange: `bytes=${start}-${end}`,
        }),
      );
      return { PartNumber: i + 1, ETag: r.CopyPartResult?.ETag };
    });
    await client.send(new CompleteMultipartUploadCommand({ Bucket: bucket.name, Key: to, UploadId: mp.UploadId, MultipartUpload: { Parts: parts } }));
  } catch (err) {
    await client.send(new AbortMultipartUploadCommand({ Bucket: bucket.name, Key: to, UploadId: mp.UploadId })).catch(() => {});
    throw err;
  }
}

export type DeleteMarker = { target: string; key: string; marker: string };

async function deleteBatch(bucket: BucketRow, keys: string[], target?: (key: string) => string, markers?: DeleteMarker[]) {
  for (let i = 0; i < keys.length; i += 1000) {
    const chunk = keys.slice(i, i + 1000);
    const r = await s3(bucket).send(
      new DeleteObjectsCommand({ Bucket: bucket.name, Delete: { Objects: chunk.map((Key) => ({ Key })), Quiet: !markers } }),
    );
    for (const d of r.Deleted ?? []) {
      if (markers && target && d.Key && d.DeleteMarker && d.DeleteMarkerVersionId) markers.push({ target: target(d.Key), key: d.Key, marker: d.DeleteMarkerVersionId });
    }
    if (r.Errors?.length) {
      throw new HttpError(502, `Your storage couldn't delete ${plural(r.Errors.length, "file")}: ${r.Errors[0].Message ?? r.Errors[0].Code}`, "s3_error");
    }
  }
}

export type Item = { key: string };

export function isFolderItem(item: Item) {
  return item.key.endsWith("/");
}

export async function moveItems(bucket: BucketRow, items: Item[], destPrefix: string, renameTo?: string): Promise<{ moved: number; to: string[] }> {
  if (!items.length) throw badRequest("Pick something to move.");
  if (renameTo !== undefined && items.length !== 1) throw badRequest("Rename one item at a time.");
  if (destPrefix && !folderExists(bucket.id, destPrefix)) throw notFound("The destination folder doesn't exist.");
  const plans: { src: string; dest: string; folder: boolean }[] = [];
  for (const item of items) {
    validateKey(item.key);
    const folder = isFolderItem(item);
    const name = renameTo !== undefined ? validateName(renameTo) : nameOf(item.key);
    const dest = destPrefix + name + (folder ? "/" : "");
    if (dest === item.key) continue;
    if (folder && destPrefix.startsWith(item.key)) throw badRequest(`Can't move “${nameOf(item.key)}” into itself.`);
    const taken = folder ? folderExists(bucket.id, dest) : !!getObjectRow(bucket.id, dest) || (await headObject(bucket, dest)) !== null;
    if (taken) throw conflict(`“${name}” already exists in the destination.`, "exists", { name });
    plans.push({ src: item.key, dest, folder });
  }
  let moved = 0;
  const done: string[] = [];
  try {
    for (const plan of plans) {
      if (!plan.folder) {
        const h = await headObject(bucket, plan.src);
        if (!h) throw notFound(`“${nameOf(plan.src)}” isn't there any more.`);
        await copyObject(bucket, plan.src, plan.dest, h.size, classFor(h.storageClass));
        await deleteBatch(bucket, [plan.src]);
        moveFileTags(bucket.id, plan.src, plan.dest);
        unindexKeys(bucket.id, [plan.src]);
        await syncObject(bucket, plan.dest);
        moveStars(bucket.id, plan.src, plan.dest);
        albumsFollowMove(bucket.id, plan.src, plan.dest);
        moved++;
        done.push(plan.dest);
        continue;
      }
      const objects = await listAll(bucket, plan.src);
      await pool(objects, 6, async (o) => {
        await copyObject(bucket, o.Key!, plan.dest + o.Key!.slice(plan.src.length), o.Size ?? 0, classFor(o.StorageClass));
      });
      if (!objects.some((o) => o.Key === plan.src)) {
        await s3(bucket).send(new PutObjectCommand({ Bucket: bucket.name, Key: plan.dest, Body: "" }));
      }
      await deleteBatch(bucket, objects.map((o) => o.Key!));
      moveFolderTags(bucket.id, plan.src, plan.dest);
      unindexPrefix(bucket.id, plan.src);
      indexFolder(bucket.id, plan.dest);
      for (const o of objects) {
        const k = plan.dest + o.Key!.slice(plan.src.length);
        if (k.endsWith("/")) indexFolder(bucket.id, k);
        else indexObject(bucket.id, { ...o, Key: k });
      }
      moveStars(bucket.id, plan.src, plan.dest);
      albumsFollowMove(bucket.id, plan.src, plan.dest);
      folderRulesFollowMove(bucket.id, plan.src, plan.dest);
      moveFolderLooks(bucket.id, plan.src, plan.dest);
      moved += objects.length;
      done.push(plan.dest);
    }
  } catch (err) {
    // What already moved goes back with the error, so it can still be undone.
    const part = done.length ? { moved, to: done } : undefined;
    if (!(err instanceof HttpError)) throw new HttpError(502, `The move stopped part way: ${s3ErrorMessage(err)} Moved ${plural(moved, "file")} so far.`, "s3_error", part);
    if (part) err.extra = { ...err.extra, ...part };
    throw err;
  }
  return { moved, to: plans.map((p) => p.dest) };
}

// Deletes files from storage and the index but keeps their tags, stars and albums, in case the owner says keep them.
export async function deleteFilesKeepingMeta(bucket: BucketRow, keys: string[]): Promise<{ markers: DeleteMarker[]; error: unknown }> {
  const markers: DeleteMarker[] = [];
  let error: unknown = null;
  try {
    await deleteBatch(bucket, keys.map((k) => validateKey(k)), (key) => key, markers);
  } catch (err) {
    error = err;
  }
  unindexKeys(bucket.id, markers.map((m) => m.key));
  return { markers, error };
}

export async function deleteItems(bucket: BucketRow, items: Item[]): Promise<{ deleted: number; markers: DeleteMarker[] }> {
  const files = items.filter((i) => !isFolderItem(i)).map((i) => validateKey(i.key));
  const folders = items.filter(isFolderItem).map((i) => validateKey(i.key));
  const markers: DeleteMarker[] = [];
  let deleted = 0;
  try {
    if (files.length) {
      await deleteBatch(bucket, files, (key) => key, markers);
      dropFileTags(bucket.id, files);
      unindexKeys(bucket.id, files);
      dropStars(bucket.id, files);
      albumsDropKeys(bucket.id, files);
      deleted += files.length;
    }
    for (const prefix of folders) {
      const objects = await listAll(bucket, prefix);
      await deleteBatch(bucket, objects.map((o) => o.Key!), () => prefix, markers);
      dropFolderTags(bucket.id, prefix);
      unindexPrefix(bucket.id, prefix);
      dropStars(bucket.id, [prefix]);
      dropFolderLooks(bucket.id, prefix);
      albumsDropKeys(bucket.id, [prefix]);
      deleted += objects.filter((o) => !o.Key!.endsWith("/")).length;
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  return { deleted, markers };
}

export async function reindexFolder(bucket: BucketRow, prefix: string) {
  const objects = await listAll(bucket, prefix);
  if (objects.length) indexFolder(bucket.id, prefix);
  for (const o of objects) indexObject(bucket.id, o);
}

export type RestoreState = "none" | "archived" | "restoring" | "restored";

export function restoreStateOf(storageClass: string | null, restoreHeader: string | null): RestoreState {
  if (!storageClass || !ARCHIVED.has(storageClass)) return "none";
  if (!restoreHeader) return "archived";
  if (restoreHeader.includes('ongoing-request="true"')) return "restoring";
  return "restored";
}

export async function listForDownload(bucket: BucketRow, prefix: string, limit = 5000): Promise<{ key: string; size: number }[]> {
  const objects = await listAll(bucket, prefix);
  const files = objects.filter((o) => !o.Key!.endsWith("/") && !ARCHIVED.has(o.StorageClass ?? ""));
  if (files.length > limit) throw badRequest(`This folder has ${files.length} files. Download up to ${limit} at a time.`);
  return files.map((o) => ({ key: o.Key!, size: o.Size ?? 0 }));
}

export { parentOf };

import { ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { badRequest, conflict, HttpError, notFound } from "./errors";
import { copyName, isFolderKey, nameOf, validateKey, validateName } from "./paths";
import { folderExists, getObjectRow, indexFolder } from "./indexer";
import { ARCHIVED, copyObject, headObject, listAll, restoreStateOf, syncObject } from "./files";
import { getDb } from "./db";
import { pool } from "./pool";

export const COPY_ITEM_LIMIT = 1000;
export const COPY_FILE_LIMIT = 10_000;

const tooMany = () => badRequest(`Copy up to ${COPY_FILE_LIMIT.toLocaleString("en-GB")} files at a time. Pick fewer folders.`);

export type CopiedBy = { label: string; via: string };
export type CopyResult = { copied: number; to: string[]; skipped: string[] };

type Source = { key: string; size: number; storageClass?: string };
type Plan = { src: string; dest: string; folder: boolean; sources: Source[]; hasMarker: boolean };

const archiveLabel = (storageClass: string | null) => (storageClass === "DEEP_ARCHIVE" ? "Deep freeze" : "Archive");
// Restored Archive copies come back ready to use; every other class stays as it was.
const classFor = (storageClass: string | null | undefined) => (storageClass && !ARCHIVED.has(storageClass) ? storageClass : undefined);

// Names picked by copies still running, so two at once can't choose the same one.
const claimed = new Map<number, Set<string>>();
const claimsOf = (bucketId: number) => claimed.get(bucketId) ?? claimed.set(bucketId, new Set()).get(bucketId)!;

async function readable(bucket: BucketRow, key: string, storageClass: string | null | undefined): Promise<boolean> {
  if (!ARCHIVED.has(storageClass ?? "")) return true;
  const h = await headObject(bucket, key);
  return !!h && restoreStateOf(h.storageClass, h.restore) === "restored";
}

async function folderInStorage(bucket: BucketRow, prefix: string): Promise<boolean> {
  try {
    const r = await s3(bucket).send(new ListObjectsV2Command({ Bucket: bucket.name, Prefix: prefix, MaxKeys: 1 }));
    return (r.KeyCount ?? r.Contents?.length ?? 0) > 0;
  } catch (err) {
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
}

async function freeName(bucket: BucketRow, destPrefix: string, name: string, folder: boolean, reserved: Set<string>): Promise<string> {
  const claims = claimsOf(bucket.id);
  const taken = (c: string) =>
    reserved.has(destPrefix + c) || claims.has(destPrefix + c) || folderExists(bucket.id, destPrefix + c + "/") || !!getObjectRow(bucket.id, destPrefix + c);
  const inStorage = (c: string) => (folder ? folderInStorage(bucket, destPrefix + c + "/") : headObject(bucket, destPrefix + c).then((h) => h !== null));
  const tried = new Set<string>();
  let candidate = name;
  for (;;) {
    if (!tried.has(candidate) && !taken(candidate)) {
      // Claim before checking storage, so a copy running at the same time skips this name.
      reserved.add(destPrefix + candidate);
      claims.add(destPrefix + candidate);
      if (!(await inStorage(candidate))) return candidate;
      reserved.delete(destPrefix + candidate);
      claims.delete(destPrefix + candidate);
      tried.add(candidate);
    }
    candidate = validateName(copyName(name, (c) => tried.has(c) || taken(c), { folder }));
  }
}

async function indexCopy(bucket: BucketRow, key: string, by?: CopiedBy) {
  if (isFolderKey(key)) return indexFolder(bucket.id, key);
  await syncObject(bucket, key);
  if (by) getDb().prepare("update objects set uploaded_by = ?, uploaded_via = ? where bucket_id = ? and key = ?").run(by.label, by.via, bucket.id, key);
}

export async function copyItems(bucket: BucketRow, keys: string[], destPrefix: string, by?: CopiedBy): Promise<CopyResult> {
  const unique = [...new Set(keys)];
  if (!unique.length) throw badRequest("Pick something to copy.");
  if (unique.length > COPY_ITEM_LIMIT) throw badRequest(`Copy up to ${COPY_ITEM_LIMIT.toLocaleString("en-GB")} items at a time.`);
  if (destPrefix) {
    validateKey(destPrefix);
    if (!folderExists(bucket.id, destPrefix)) throw notFound("The destination folder doesn't exist.");
  }

  const reserved = new Set<string>();
  try {
    return await run(bucket, unique, destPrefix, reserved, by);
  } finally {
    const claims = claimsOf(bucket.id);
    for (const name of reserved) claims.delete(name);
  }
}

async function run(bucket: BucketRow, unique: string[], destPrefix: string, reserved: Set<string>, by?: CopiedBy): Promise<CopyResult> {
  const plans: Plan[] = [];
  const skipped: string[] = [];
  let total = 0;
  for (const key of unique) {
    validateKey(key);
    const folder = isFolderKey(key);
    const name = nameOf(key);
    if (folder && destPrefix.startsWith(key)) throw badRequest(`Can't copy “${name}” into itself.`);
    let sources: Source[];
    let hasMarker = false;
    if (folder) {
      const room = COPY_FILE_LIMIT - total;
      const objects = await listAll(bucket, key, room).catch((err) => {
        throw new HttpError(502, s3ErrorMessage(err), "s3_error");
      });
      if (objects.length > room) throw tooMany();
      if (!objects.length && !folderExists(bucket.id, key)) throw notFound(`“${name}” isn't in your storage any more.`);
      hasMarker = objects.some((o) => o.Key === key);
      const ok = await pool(objects, 8, (o) => readable(bucket, o.Key!, o.StorageClass));
      sources = [];
      objects.forEach((o, i) => {
        if (ok[i]) sources.push({ key: o.Key!, size: o.Size ?? 0, storageClass: classFor(o.StorageClass) });
        else skipped.push(o.Key!);
      });
    } else {
      const h = await headObject(bucket, key);
      if (!h) throw notFound(`“${name}” isn't in your storage any more.`);
      const state = restoreStateOf(h.storageClass, h.restore);
      if (state === "archived" || state === "restoring") {
        throw conflict(`“${name}” is in ${archiveLabel(h.storageClass)}. Bring it back first, then copy it.`, "archived", { name });
      }
      sources = [{ key, size: h.size, storageClass: classFor(h.storageClass) }];
    }
    total += sources.length;
    if (total > COPY_FILE_LIMIT) throw tooMany();
    const destName = await freeName(bucket, destPrefix, name, folder, reserved);
    const dest = validateKey(destPrefix + destName + (folder ? "/" : ""));
    if (folder) for (const o of sources) validateKey(dest + o.key.slice(key.length));
    plans.push({ src: key, dest, folder, sources, hasMarker });
  }

  let copied = 0;
  try {
    for (const plan of plans) {
      if (plan.folder && !plan.hasMarker) {
        await s3(bucket).send(new PutObjectCommand({ Bucket: bucket.name, Key: plan.dest, Body: "" }));
        indexFolder(bucket.id, plan.dest);
      }
      await pool(plan.sources, 6, async (o) => {
        const to = plan.folder ? plan.dest + o.key.slice(plan.src.length) : plan.dest;
        await copyObject(bucket, o.key, to, o.size, o.storageClass);
        await indexCopy(bucket, to, by);
        if (!isFolderKey(to)) copied++;
      });
    }
  } catch (err) {
    if (err instanceof HttpError) {
      err.extra = { ...err.extra, copied };
      throw err;
    }
    const message = s3ErrorMessage(err);
    throw new HttpError(502, copied ? `The copy stopped part way: ${message} Copied ${copied.toLocaleString("en-GB")} file(s) so far.` : message, "s3_error", { copied });
  }
  return { copied, to: plans.map((p) => p.dest), skipped };
}

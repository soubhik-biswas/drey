import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  ListPartsCommand,
  PutObjectCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getDb, now } from "./db";
import { randomToken } from "./crypto";
import { badRequest, conflict, forbidden, HttpError, notFound } from "./errors";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { contentTypeFor, keepBothName, nameOf, parentOf, validateKey, validateName } from "./paths";
import { getObjectRow } from "./indexer";
import { headObject, syncObject } from "./files";
import { can, type Role } from "./access";
import { assertUnlocked, lockedUntil } from "./storage-classes";

export const SINGLE_PUT_LIMIT = 32 * 1024 ** 2;
const MIN_PART = 16 * 1024 ** 2;
const MAX_PART = 5 * 1024 ** 3;

export type UploadRow = {
  id: string;
  bucket_id: number;
  key: string;
  upload_id: string | null;
  size: number;
  part_size: number | null;
  principal: string;
  allow_replace: number;
  created_at: number;
  completed_at: number | null;
};

export type OnConflict = "ask" | "replace" | "keepBoth" | "skip" | "skipSame";

export function partSizeFor(size: number): number {
  const mb = 1024 ** 2;
  const needed = Math.ceil(size / 10_000 / mb) * mb;
  const part = Math.max(MIN_PART, needed);
  if (part > MAX_PART) throw badRequest("This file is bigger than your storage allows for one file.");
  return part;
}

export function cleanRelativePath(relativePath: string): string {
  const parts = relativePath.split("/").filter((p) => p !== "");
  if (!parts.length) throw badRequest("Missing file name.");
  return parts.map(validateName).join("/");
}

async function exists(bucket: BucketRow, key: string): Promise<{ size: number; lastModified: number } | null> {
  const row = getObjectRow(bucket.id, key);
  if (row) return { size: row.size, lastModified: row.last_modified };
  const h = await headObject(bucket, key);
  return h ? { size: h.size, lastModified: h.lastModified } : null;
}

export type StartInput = { prefix: string; path: string; size: number; type?: string; onConflict?: OnConflict; exactLength?: boolean };

export type StartResult =
  | { skipped: true; key: string }
  | { skipped?: false; id: string; key: string; mode: "single"; url: string; headers: Record<string, string> }
  | { skipped?: false; id: string; key: string; mode: "multipart"; uploadId: string; partSize: number; partCount: number };

export async function startUpload(bucket: BucketRow, role: Role, principal: string, input: StartInput): Promise<StartResult> {
  const size = Number(input.size);
  if (!Number.isFinite(size) || size < 0) throw badRequest("Unknown file size.");
  let key = validateKey(input.prefix + cleanRelativePath(input.path));
  const onConflict: OnConflict = input.onConflict ?? "ask";
  const canReplace = can(role, "modify");
  if (onConflict === "replace" && !canReplace) throw forbidden("Your role can add files but not replace them.");
  const existing = await exists(bucket, key);
  if (existing) {
    if (onConflict === "skip" || (onConflict === "skipSame" && existing.size === size)) return { skipped: true, key };
    if (onConflict === "replace") assertUnlocked(bucket.id, [key]);
    if (onConflict === "ask") {
      const parent = parentOf(key);
      const suggestion = keepBothName(nameOf(key), (c) => !!getObjectRow(bucket.id, parent + c));
      throw conflict(`“${nameOf(key)}” is already in this folder.`, "upload_conflict", { existing, suggestion, canReplace: canReplace && !lockedUntil(bucket.id, key) });
    }
    if (onConflict === "keepBoth" || onConflict === "skipSame") {
      const parent = parentOf(key);
      const tried = new Set<string>();
      const taken = (c: string) => tried.has(c) || !!getObjectRow(bucket.id, parent + c);
      let candidate = keepBothName(nameOf(key), taken);
      while (await exists(bucket, parent + candidate)) {
        tried.add(candidate);
        candidate = keepBothName(nameOf(key), taken);
      }
      key = parent + candidate;
    }
  }
  const allowReplace = onConflict === "replace";
  const contentType = input.type && /^[\w.+-]+\/[\w.+-]+/.test(input.type) ? input.type : contentTypeFor(key);
  const id = randomToken(18);
  const client = s3(bucket);
  try {
    if (size <= SINGLE_PUT_LIMIT) {
      const url = await client.presign(
        new PutObjectCommand({ Bucket: bucket.name, Key: key, ContentType: contentType, ContentLength: input.exactLength ? size : undefined, IfNoneMatch: allowReplace ? undefined : "*" }),
        6 * 3600,
      );
      insertRow({ id, bucket_id: bucket.id, key, upload_id: null, size, part_size: null, principal, allow_replace: allowReplace ? 1 : 0 });
      const headers: Record<string, string> = { "Content-Type": contentType };
      if (!allowReplace) headers["If-None-Match"] = "*";
      return { id, key, mode: "single", url, headers };
    }
    const partSize = partSizeFor(size);
    const mp = await client.send(new CreateMultipartUploadCommand({ Bucket: bucket.name, Key: key, ContentType: contentType }));
    insertRow({ id, bucket_id: bucket.id, key, upload_id: mp.UploadId!, size, part_size: partSize, principal, allow_replace: allowReplace ? 1 : 0 });
    return { id, key, mode: "multipart", uploadId: mp.UploadId!, partSize, partCount: Math.max(1, Math.ceil(size / partSize)) };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
}

function insertRow(r: Omit<UploadRow, "created_at" | "completed_at">) {
  getDb()
    .prepare("insert into uploads (id, bucket_id, key, upload_id, size, part_size, principal, allow_replace, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(r.id, r.bucket_id, r.key, r.upload_id, r.size, r.part_size, r.principal, r.allow_replace, now());
}

export function getUpload(id: string, principal: string): UploadRow {
  const row = getDb().prepare("select * from uploads where id = ?").get(id) as UploadRow | undefined;
  if (!row || row.principal !== principal) throw notFound("This upload isn't known. Start it again.");
  if (row.completed_at) throw badRequest("This upload already finished.");
  return row;
}

export async function signParts(bucket: BucketRow, upload: UploadRow, partNumbers: number[]): Promise<Record<number, string>> {
  if (!upload.upload_id) throw badRequest("This upload doesn't use parts.");
  const max = Math.ceil(upload.size / (upload.part_size ?? MIN_PART));
  const out: Record<number, string> = {};
  for (const n of partNumbers.slice(0, 100)) {
    if (!Number.isInteger(n) || n < 1 || n > Math.max(1, max)) throw badRequest("Invalid part number.");
    out[n] = await s3(bucket).presign(
      new UploadPartCommand({ Bucket: bucket.name, Key: upload.key, UploadId: upload.upload_id, PartNumber: n }),
      6 * 3600,
    );
  }
  return out;
}

export async function listUploadedParts(bucket: BucketRow, upload: UploadRow): Promise<{ PartNumber: number; ETag: string; Size: number }[]> {
  if (!upload.upload_id) return [];
  const out: { PartNumber: number; ETag: string; Size: number }[] = [];
  let marker: string | undefined;
  try {
    do {
      const r = await s3(bucket).send(new ListPartsCommand({ Bucket: bucket.name, Key: upload.key, UploadId: upload.upload_id, PartNumberMarker: marker }));
      for (const p of r.Parts ?? []) out.push({ PartNumber: p.PartNumber!, ETag: p.ETag!, Size: p.Size ?? 0 });
      marker = r.IsTruncated ? r.NextPartNumberMarker : undefined;
    } while (marker);
  } catch (err) {
    if ((err as { name?: string }).name === "NoSuchUpload") throw notFound("Your storage no longer has this upload. Start it again.");
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  return out;
}

export async function completeUpload(bucket: BucketRow, upload: UploadRow, parts?: { PartNumber: number; ETag: string }[], by?: { label: string; via: string }) {
  try {
    if (upload.upload_id) {
      if (!parts?.length) throw badRequest("No parts were uploaded.");
      const sorted = [...parts].sort((a, b) => a.PartNumber - b.PartNumber);
      await s3(bucket).send(
        new CompleteMultipartUploadCommand({
          Bucket: bucket.name,
          Key: upload.key,
          UploadId: upload.upload_id,
          MultipartUpload: { Parts: sorted },
          IfNoneMatch: upload.allow_replace ? undefined : "*",
        }),
      );
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if ((err as { name?: string }).name === "PreconditionFailed") {
      throw conflict("Someone added a file with this name while you were uploading.", "upload_conflict");
    }
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  const head = await syncObject(bucket, upload.key);
  if (!head) throw badRequest("Your storage doesn't have the file. The upload didn't finish.");
  getDb().prepare("update uploads set completed_at = ? where id = ?").run(now(), upload.id);
  if (by) getDb().prepare("update objects set uploaded_by = ?, uploaded_via = ? where bucket_id = ? and key = ?").run(by.label, by.via, bucket.id, upload.key);
  return head;
}

export async function abortUpload(bucket: BucketRow, upload: UploadRow) {
  if (upload.upload_id) {
    await s3(bucket)
      .send(new AbortMultipartUploadCommand({ Bucket: bucket.name, Key: upload.key, UploadId: upload.upload_id }))
      .catch(() => {});
  }
  getDb().prepare("delete from uploads where id = ?").run(upload.id);
}

export async function abortStaleUploads(maxAgeMs = 7 * 86400_000) {
  const rows = getDb().prepare("select * from uploads where completed_at is null and created_at < ?").all(now() - maxAgeMs) as UploadRow[];
  const { getBucket } = await import("./buckets");
  for (const r of rows) {
    try {
      await abortUpload(getBucket(r.bucket_id), r);
    } catch {
      getDb().prepare("delete from uploads where id = ?").run(r.id);
    }
  }
  getDb().prepare("delete from uploads where completed_at is not null and completed_at < ?").run(now() - maxAgeMs);
}

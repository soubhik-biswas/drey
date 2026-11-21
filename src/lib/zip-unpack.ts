import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  PutObjectCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getDb, now } from "./db";
import { randomToken } from "./crypto";
import { badRequest, conflict, HttpError, notFound } from "./errors";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { getBucket } from "./buckets";
import { headObject, syncObject } from "./files";
import { folderExists, getObjectRow, indexFolder } from "./indexer";
import { contentTypeFor, isHidden, keepBothName, nameOf, normalizePrefix, parentOf, validateKey, validateName } from "./paths";
import { lockedUntil } from "./storage-classes";
import { listZip, openEntry, type ZipEntry } from "./zip";
import { partSizeFor, SINGLE_PUT_LIMIT } from "./uploads";

const GB = 1024 ** 3;
export const UNPACK_MAX_FILES = 20_000;
export const UNPACK_MAX_RATIO = 1000;
export const MAX_RUNNING = 2;
const SKIP_SAMPLE = 50;
const MAX_KEY_BYTES = 1024;

// Entries whose final path is too long, or lands in Drey's own folder, are left out instead of failing the job.
const usable = (key: string) => Buffer.byteLength(key) <= MAX_KEY_BYTES && !isHidden(key);

export function unpackMaxBytes(): number {
  const gb = Number(process.env.DREY_UNPACK_MAX_GB);
  return (Number.isFinite(gb) && gb > 0 ? gb : 100) * GB;
}

export type OnClash = "keepBoth" | "skip" | "replace";
export type SkipReason = "unsafe" | "system" | "encrypted" | "unsupported" | "name" | "exists" | "locked" | "damaged";
export type Skip = { path: string; reason: SkipReason };

export type UnpackRow = {
  id: string;
  bucket_id: number;
  zip_key: string;
  dest: string;
  on_clash: OnClash;
  state: "running" | "done" | "failed" | "cancelled" | "stopped";
  total_files: number;
  total_bytes: number;
  done_files: number;
  done_bytes: number;
  skipped: number;
  renamed: number;
  skipped_list: string;
  current: string | null;
  error: string | null;
  started_by: string;
  created_at: number;
  finished_at: number | null;
};

export type Plan = { files: ZipEntry[]; folders: string[]; bytes: number; skips: Skip[] };

export function clashOf(v: unknown): OnClash {
  return v === "skip" || v === "replace" ? v : "keepBoth";
}

function safePath(path: string): string | null {
  const parts = path.replace(/\/$/, "").split("/");
  if (parts.some((p) => p === ".." || p === "." || p === "")) return null;
  if ([...path].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)) return null;
  try {
    for (const p of parts) validateName(p);
  } catch {
    return null;
  }
  return path;
}

const SYSTEM = (path: string) => path.startsWith("__MACOSX/") || /(^|\/)\.DS_Store$/.test(path) || /(^|\/)Thumbs\.db$/i.test(path);

// Entries that share bytes are the classic way to make a small zip unpack into something huge.
function overlaps(files: ZipEntry[], zipSize: number): boolean {
  const sorted = files.filter((f) => f.compressedSize > 0).sort((a, b) => a.offset - b.offset);
  for (let i = 0; i < sorted.length; i++) {
    const end = sorted[i].offset + 30 + sorted[i].compressedSize;
    if (end > zipSize) return true;
    if (i + 1 < sorted.length && end > sorted[i + 1].offset) return true;
  }
  return false;
}

export function planUnpack(entries: ZipEntry[], zipSize: number): Plan {
  const files: ZipEntry[] = [];
  const folders: string[] = [];
  const skips: Skip[] = [];
  for (const e of entries) {
    if (SYSTEM(e.path)) {
      if (!e.folder) skips.push({ path: e.path, reason: "system" });
      continue;
    }
    if (!safePath(e.path)) {
      skips.push({ path: e.path, reason: e.path.split("/").some((p) => p === "..") ? "unsafe" : "name" });
      continue;
    }
    if (e.folder) {
      folders.push(e.path);
      continue;
    }
    if (e.encrypted) skips.push({ path: e.path, reason: "encrypted" });
    else if (!e.supported) skips.push({ path: e.path, reason: "unsupported" });
    else files.push(e);
  }
  if (files.length > UNPACK_MAX_FILES) {
    throw badRequest(
      `This zip holds ${files.length.toLocaleString("en-GB")} files. Drey unpacks up to ${UNPACK_MAX_FILES.toLocaleString("en-GB")} at a time.`,
      "unpack_too_many",
    );
  }
  const bytes = files.reduce((sum, f) => sum + f.size, 0);
  if (bytes > unpackMaxBytes()) {
    throw badRequest(`Unpacked, this zip would take ${Math.ceil(bytes / GB).toLocaleString("en-GB")} GB. Drey unpacks up to ${Math.round(unpackMaxBytes() / GB)} GB at a time.`, "unpack_too_big");
  }
  if (overlaps(files, zipSize) || (bytes > GB && bytes / Math.max(1, zipSize) > UNPACK_MAX_RATIO)) {
    throw badRequest("This zip is built to unpack into far more than it holds, which is how zip bombs work. Drey won’t unpack it.", "zip_bomb");
  }
  return { files, folders, bytes, skips };
}

export function suggestDest(bucketId: number, zipKey: string): string {
  const parent = parentOf(zipKey);
  const base = nameOf(zipKey).replace(/\.zip$/i, "").trim() || "Unpacked";
  const taken = (n: string) => folderExists(bucketId, `${parent}${n}/`) || !!getObjectRow(bucketId, parent + n);
  const name = taken(base) ? keepBothName(base, taken) : base;
  return `${parent}${name}/`;
}

export function cleanDest(raw: unknown): string {
  const text = typeof raw === "string" ? raw.trim().replace(/^\/+/, "") : "";
  const dest = normalizePrefix(text);
  if (dest) {
    for (const p of dest.slice(0, -1).split("/")) validateName(p);
    if (isHidden(dest)) throw badRequest("That folder is reserved for Drey. Pick another.");
    validateKey(dest);
  }
  return dest;
}

export function clashCount(bucketId: number, dest: string, plan: Plan): number {
  let n = 0;
  for (const f of plan.files) if (getObjectRow(bucketId, dest + f.path)) n++;
  return n;
}

export function getUnpack(id: string): UnpackRow {
  const row = getDb().prepare("select * from zip_unpacks where id = ?").get(String(id)) as UnpackRow | undefined;
  if (!row) throw notFound("That unpacking job isn’t here any more.");
  return settle(row);
}

export function latestUnpack(bucketId: number, zipKey: string, startedBy: string): UnpackRow | null {
  const row = getDb()
    .prepare("select * from zip_unpacks where bucket_id = ? and zip_key = ? and started_by = ? order by created_at desc limit 1")
    .get(bucketId, zipKey, startedBy) as UnpackRow | undefined;
  return row ? settle(row) : null;
}

type Active = Map<string, { cancel: boolean; done: Promise<void> }>;
const g = globalThis as typeof globalThis & { __dreyUnpacks?: Active; __dreyUnpackStarting?: Set<string> };
const active: Active = (g.__dreyUnpacks ??= new Map());
// Reading the zip's listing takes a while, so a slot is held from the first check until the job exists.
const starting: Set<string> = (g.__dreyUnpackStarting ??= new Set());

// A job left running by a server that has since restarted can't finish, so it reads as stopped.
function settle(row: UnpackRow): UnpackRow {
  if (row.state !== "running" || active.has(row.id)) return row;
  getDb().prepare("update zip_unpacks set state = 'stopped', current = null, finished_at = coalesce(finished_at, ?) where id = ? and state = 'running'").run(now(), row.id);
  return { ...row, state: "stopped", current: null };
}

export function publicUnpack(row: UnpackRow) {
  let skippedList: Skip[] = [];
  try {
    skippedList = JSON.parse(row.skipped_list) as Skip[];
  } catch {
    skippedList = [];
  }
  return {
    id: row.id,
    bucket: row.bucket_id,
    zip: row.zip_key,
    dest: row.dest,
    onClash: row.on_clash,
    state: row.state,
    totalFiles: row.total_files,
    totalBytes: row.total_bytes,
    doneFiles: row.done_files,
    doneBytes: row.done_bytes,
    skipped: row.skipped,
    renamed: row.renamed,
    skippedList,
    current: row.current,
    error: row.error,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

export function unpackDone(id: string): Promise<void> {
  return active.get(id)?.done ?? Promise.resolve();
}

export function cancelUnpack(id: string): boolean {
  const job = active.get(id);
  if (!job) return false;
  job.cancel = true;
  return true;
}

export type UnpackStart = {
  bucket: BucketRow;
  zipKey: string;
  zipSize: number;
  dest: string;
  onClash: OnClash;
  startedBy: string;
  by: { label: string; via: string };
  guard?: (plan: Plan) => void;
  written?: (bytes: number) => void;
};

export async function startUnpack(input: UnpackStart): Promise<UnpackRow> {
  const slot = `${input.bucket.id}:${input.zipKey}`;
  const running = getDb().prepare("select id, bucket_id, zip_key from zip_unpacks where state = 'running'").all() as { id: string; bucket_id: number; zip_key: string }[];
  const live = running.filter((r) => active.has(r.id));
  if (starting.has(slot) || live.some((r) => r.bucket_id === input.bucket.id && r.zip_key === input.zipKey)) throw conflict("This zip is already being unpacked.", "unpack_running");
  if (live.length + starting.size >= MAX_RUNNING) throw new HttpError(429, "Drey is already unpacking other zips. Try again when they finish.", "busy");
  starting.add(slot);
  let id: string;
  try {
    const { entries } = await listZip(input.bucket, input.zipKey, input.zipSize);
    const plan = planUnpack(entries, input.zipSize);
    if (!plan.files.length && !plan.folders.length) throw badRequest("There’s nothing in this zip that Drey can unpack.", "unpack_empty");
    input.guard?.(plan);
    id = randomToken(12);
    const sample = plan.skips.slice(0, SKIP_SAMPLE);
    getDb()
      .prepare(
        "insert into zip_unpacks (id, bucket_id, zip_key, dest, on_clash, state, total_files, total_bytes, skipped, skipped_list, started_by, created_at) values (?, ?, ?, ?, ?, 'running', ?, ?, ?, ?, ?, ?)",
      )
      .run(id, input.bucket.id, input.zipKey, input.dest, input.onClash, plan.files.length, plan.bytes, plan.skips.length, JSON.stringify(sample), input.startedBy, now());
    const job = { cancel: false, done: Promise.resolve() };
    active.set(id, job);
    const jobId = id;
    job.done = run(jobId, input, plan, job).finally(() => active.delete(jobId));
  } finally {
    starting.delete(slot);
  }
  return getUnpack(id);
}

function failMessage(err: unknown): string {
  if (err instanceof HttpError) return err.message;
  return s3ErrorMessage(err);
}

async function run(id: string, input: UnpackStart, plan: Plan, job: { cancel: boolean }) {
  const db = getDb();
  const bucket = getBucket(input.bucket.id);
  const skips: Skip[] = [];
  let doneFiles = 0;
  let doneBytes = 0;
  let renamed = 0;
  const progress = (current: string | null) =>
    db.prepare("update zip_unpacks set done_files = ?, done_bytes = ?, renamed = ?, current = ? where id = ?").run(doneFiles, doneBytes, renamed, current, id);
  const skip = (s: Skip) => {
    skips.push(s);
    const row = db.prepare("select skipped, skipped_list from zip_unpacks where id = ?").get(id) as { skipped: number; skipped_list: string };
    const list = JSON.parse(row.skipped_list) as Skip[];
    if (list.length < SKIP_SAMPLE) list.push(s);
    db.prepare("update zip_unpacks set skipped = ?, skipped_list = ? where id = ?").run(row.skipped + 1, JSON.stringify(list), id);
  };
  const finish = (state: UnpackRow["state"], error: string | null = null) => {
    db.prepare("update zip_unpacks set state = ?, error = ?, current = null, done_files = ?, done_bytes = ?, renamed = ?, finished_at = ? where id = ?").run(
      state,
      error,
      doneFiles,
      doneBytes,
      renamed,
      now(),
      id,
    );
    input.written?.(doneBytes);
  };
  try {
    const destExisted = !input.dest || folderExists(bucket.id, input.dest);
    if (!destExisted) await ensureFolder(bucket, input.dest);
    const withFiles = new Set<string>();
    for (const f of plan.files) for (let p = parentOf(f.path); p; p = parentOf(p.slice(0, -1))) withFiles.add(p);
    for (const folder of plan.folders) {
      if (job.cancel) break;
      if (!withFiles.has(folder) && usable(input.dest + folder)) await ensureFolder(bucket, input.dest + folder);
    }
    for (const entry of plan.files) {
      if (job.cancel) break;
      progress(entry.path);
      let key = input.dest + entry.path;
      if (!usable(key)) {
        skip({ path: entry.path, reason: isHidden(key) ? "unsafe" : "name" });
        continue;
      }
      const exists = getObjectRow(bucket.id, key) ?? (destExisted ? await headObject(bucket, key) : null);
      let replace = false;
      if (exists) {
        if (input.onClash === "skip") {
          skip({ path: entry.path, reason: "exists" });
          continue;
        }
        if (input.onClash === "replace") {
          if (lockedUntil(bucket.id, key)) {
            skip({ path: entry.path, reason: "locked" });
            continue;
          }
          replace = true;
        } else {
          const parent = parentOf(key);
          const tried = new Set<string>();
          const taken = (c: string) => tried.has(c) || !!getObjectRow(bucket.id, parent + c);
          let candidate = keepBothName(nameOf(key), taken);
          while (await headObject(bucket, parent + candidate)) {
            tried.add(candidate);
            candidate = keepBothName(nameOf(key), taken);
          }
          key = parent + candidate;
          if (!usable(key)) {
            skip({ path: entry.path, reason: "name" });
            continue;
          }
          renamed++;
        }
      }
      try {
        await copyEntry(bucket, input.zipKey, entry, key, replace, job);
      } catch (err) {
        if (job.cancel) break;
        if (err instanceof DamagedEntry) {
          skip({ path: entry.path, reason: "damaged" });
          continue;
        }
        throw err;
      }
      await syncObject(bucket, key);
      db.prepare("update objects set uploaded_by = ?, uploaded_via = ? where bucket_id = ? and key = ?").run(input.by.label, input.by.via, bucket.id, key);
      doneFiles++;
      doneBytes += entry.size;
    }
    finish(job.cancel ? "cancelled" : "done");
  } catch (err) {
    finish("failed", failMessage(err));
  }
}

async function ensureFolder(bucket: BucketRow, prefix: string) {
  try {
    await s3(bucket).send(new PutObjectCommand({ Bucket: bucket.name, Key: validateKey(prefix), Body: "", IfNoneMatch: "*" }));
  } catch (err) {
    if ((err as { name?: string }).name !== "PreconditionFailed") throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  indexFolder(bucket.id, prefix);
}

class DamagedEntry extends Error {}

class Cancelled extends Error {}

async function* chunksOf(stream: ReadableStream<Uint8Array>, job: { cancel: boolean }): AsyncGenerator<Buffer> {
  const reader = stream.getReader();
  try {
    for (;;) {
      if (job.cancel) throw new Cancelled();
      let r: ReadableStreamReadResult<Uint8Array>;
      try {
        r = await reader.read();
      } catch {
        throw new DamagedEntry();
      }
      if (r.done) return;
      if (r.value?.length) yield Buffer.from(r.value);
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

async function copyEntry(bucket: BucketRow, zipKey: string, entry: ZipEntry, key: string, replace: boolean, job: { cancel: boolean }) {
  const stream = await openEntry(bucket, zipKey, entry);
  const client = s3(bucket);
  const type = contentTypeFor(key);
  if (entry.size <= SINGLE_PUT_LIMIT) {
    const parts: Buffer[] = [];
    let seen = 0;
    for await (const c of chunksOf(stream, job)) {
      parts.push(c);
      seen += c.length;
    }
    if (seen !== entry.size) throw new DamagedEntry();
    try {
      await client.send(new PutObjectCommand({ Bucket: bucket.name, Key: key, Body: Buffer.concat(parts), ContentType: type, IfNoneMatch: replace ? undefined : "*" }));
    } catch (err) {
      if ((err as { name?: string }).name === "PreconditionFailed") throw conflict(`Something called ${nameOf(key)} appeared while unpacking.`, "exists");
      throw new HttpError(502, s3ErrorMessage(err), "s3_error");
    }
    return;
  }
  const partSize = partSizeFor(entry.size);
  let uploadId: string;
  try {
    uploadId = (await client.send(new CreateMultipartUploadCommand({ Bucket: bucket.name, Key: key, ContentType: type }))).UploadId as string;
  } catch (err) {
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  const done: { PartNumber: number; ETag: string }[] = [];
  let buf: Buffer[] = [];
  let buffered = 0;
  let seen = 0;
  const flush = async () => {
    const body = Buffer.concat(buf);
    buf = [];
    buffered = 0;
    const n = done.length + 1;
    const r = await client.send(new UploadPartCommand({ Bucket: bucket.name, Key: key, UploadId: uploadId, PartNumber: n, Body: body }));
    done.push({ PartNumber: n, ETag: r.ETag ?? "" });
  };
  try {
    for await (const c of chunksOf(stream, job)) {
      seen += c.length;
      let rest = c;
      while (buffered + rest.length >= partSize) {
        const take = partSize - buffered;
        buf.push(rest.subarray(0, take));
        buffered += take;
        rest = rest.subarray(take);
        await flush();
      }
      if (rest.length) (buf.push(rest), (buffered += rest.length));
    }
    if (seen !== entry.size) throw new DamagedEntry();
    if (buffered || !done.length) await flush();
    await client.send(new CompleteMultipartUploadCommand({ Bucket: bucket.name, Key: key, UploadId: uploadId, MultipartUpload: { Parts: done } }));
  } catch (err) {
    await client.send(new AbortMultipartUploadCommand({ Bucket: bucket.name, Key: key, UploadId: uploadId })).catch(() => {});
    if (err instanceof DamagedEntry || err instanceof Cancelled || err instanceof HttpError) throw err;
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
}

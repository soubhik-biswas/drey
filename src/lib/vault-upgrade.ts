import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  PutObjectCommand,
  UploadPartCommand,
  UploadPartCopyCommand,
} from "@aws-sdk/client-s3";
import { getDb, now, tx } from "./db";
import { randomToken } from "./crypto";
import { badRequest, conflict, HttpError } from "./errors";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { getBucket } from "./buckets";
import { headObject } from "./files";
import { partSizeFor, SINGLE_PUT_LIMIT } from "./uploads";
import {
  cipherSizeOf,
  dropUpgrade,
  getFile,
  MAX_CHUNK,
  MAX_HEADER,
  MIN_CHUNK,
  MIN_HEADER,
  purgeKey,
  sealed,
  VAULT_PREFIX,
  type FileStart,
  type VaultFileRow,
  type VaultRow,
} from "./vault";

const MAGIC = [0x44, 0x52, 0x56, 0x46];
const PREAMBLE = 8;
const FORMAT = 2;

type Header = { v: 2; alg: string; chunk: number; size: number; iv: string; fileKey: string; recovery: { salt: string; wrappedKey: string }; meta: string | null };

type UpgradeRow = {
  file_id: string;
  key: string;
  wrapped_key: string;
  chunk_size: number;
  cipher_size: number;
  header_size: number;
  upload_id: string | null;
  part_size: number | null;
  created_at: number;
};

// A file is current when the recovery kit alone can open it: the newer format, carrying the newest kit's lock.
export const isCurrent = (v: VaultRow, f: VaultFileRow) => f.format >= FORMAT && (f.kit_made_at ?? 0) >= v.recovery_made_at;

export function upgradeStatus(v: VaultRow) {
  const rows = getDb().prepare("select format, kit_made_at, size from vault_files where vault_id = ? and state = 'ready'").all(v.id) as { format: number; kit_made_at: number; size: number }[];
  const old = rows.filter((r) => r.format < FORMAT);
  const stale = rows.filter((r) => r.format >= FORMAT && r.kit_made_at < v.recovery_made_at);
  return { reencrypt: old.length, reencryptBytes: old.reduce((a, r) => a + r.size, 0), restamp: stale.length, total: old.length + stale.length };
}

function encodeHeader(h: Header): Buffer {
  const json = Buffer.from(JSON.stringify({ v: h.v, alg: h.alg, chunk: h.chunk, size: h.size, iv: h.iv, fileKey: h.fileKey, recovery: h.recovery, meta: h.meta }), "utf8");
  if (json.length + PREAMBLE > MAX_HEADER) throw badRequest("This file's lock is too big to store.", "vault_format");
  const out = Buffer.alloc(PREAMBLE + json.length);
  out.set(MAGIC, 0);
  out[4] = FORMAT;
  out.writeUInt16BE(json.length, 6);
  json.copy(out, PREAMBLE);
  return out;
}

function decodeHeader(bytes: Uint8Array): Header {
  const b = Buffer.from(bytes);
  if (b.length < PREAMBLE || MAGIC.some((m, i) => b[i] !== m) || b[4] !== FORMAT) throw conflict("This vault file doesn't carry its lock where Drey expects it.", "vault_mismatch");
  const length = PREAMBLE + b.readUInt16BE(6);
  if (b.length < length) throw conflict("This vault file's lock is cut short.", "vault_mismatch");
  let h: Partial<Header>;
  try {
    h = JSON.parse(b.subarray(PREAMBLE, length).toString("utf8")) as Partial<Header>;
  } catch {
    throw conflict("This vault file's lock is damaged.", "vault_mismatch");
  }
  if (h.v !== 2 || typeof h.fileKey !== "string" || typeof h.iv !== "string" || !Number.isInteger(h.chunk) || !Number.isInteger(h.size) || !h.recovery) {
    throw conflict("This vault file's lock is damaged.", "vault_mismatch");
  }
  return { v: 2, alg: h.alg ?? "AES-256-GCM", chunk: h.chunk!, size: h.size!, iv: h.iv, fileKey: h.fileKey, recovery: h.recovery, meta: typeof h.meta === "string" ? h.meta : null };
}

async function readRange(bucket: BucketRow, key: string, start: number, end: number): Promise<Buffer> {
  const r = await s3(bucket).send(new GetObjectCommand({ Bucket: bucket.name, Key: key, Range: `bytes=${start}-${end}` }));
  const body = r.Body as { transformToByteArray(): Promise<Uint8Array> } | undefined;
  if (!body) throw new HttpError(502, "Your storage sent an empty file.", "s3_error");
  return Buffer.from(await body.transformToByteArray());
}

function upgradeRow(fileId: string): UpgradeRow | null {
  return (getDb().prepare("select * from vault_upgrades where file_id = ?").get(fileId) as UpgradeRow | undefined) ?? null;
}

const newKey = (v: VaultRow, f: VaultFileRow) => `${VAULT_PREFIX}${v.id}/${f.id}.${randomToken(6)}`;

function s3Failure(err: unknown): HttpError {
  return err instanceof HttpError ? err : new HttpError(502, s3ErrorMessage(err), "s3_error");
}

// Points the record at the new copy, then removes the old one; a second run that lost the race cleans up after itself.
async function swapIn(bucket: BucketRow, f: VaultFileRow, next: { key: string; wrappedKey: string; chunkSize: number; cipherSize: number; headerSize: number; kitMadeAt: number; upgrade?: boolean }) {
  const changed = tx(() => {
    // Another tab may have started over and removed this copy; then the record must keep pointing at the original.
    if (next.upgrade && !Number(getDb().prepare("delete from vault_upgrades where file_id = ? and key = ?").run(f.id, next.key).changes)) return 0;
    const r = getDb()
      .prepare("update vault_files set key = ?, wrapped_key = ?, chunk_size = ?, cipher_size = ?, header_size = ?, format = ?, kit_made_at = ? where id = ? and key = ?")
      .run(next.key, next.wrappedKey, next.chunkSize, next.cipherSize, next.headerSize, FORMAT, next.kitMadeAt, f.id, f.key);
    getDb().prepare("delete from vault_upgrades where file_id = ?").run(f.id);
    return Number(r.changes);
  });
  if (!changed) {
    await purgeKey(bucket, next.key).catch(() => {});
    throw conflict("This file changed while it was being updated. Open the vault again to continue.", "vault_file_changed");
  }
  await purgeKey(bucket, f.key).catch((err) => console.error("[drey] vault old copy:", (err as Error).message));
}

export async function startUpgrade(v: VaultRow, f: VaultFileRow, input: { wrappedKey: unknown; chunkSize: unknown; headerSize: unknown; format?: unknown }): Promise<{ upload: FileStart }> {
  if (f.format >= FORMAT) throw conflict("This file already opens with the recovery kit alone.", "vault_already_upgraded");
  if (input.format !== undefined && Number(input.format) !== FORMAT) throw badRequest("This browser encrypts files in a format this Drey doesn't know. Reload the page.", "vault_format");
  const wrappedKey = sealed(input.wrappedKey, "file lock", { min: 40, max: 200 });
  const chunkSize = Number(input.chunkSize);
  if (!Number.isInteger(chunkSize) || chunkSize < MIN_CHUNK || chunkSize > MAX_CHUNK) throw badRequest("The encrypted chunk size is out of range.", "vault_format");
  const headerSize = Number(input.headerSize);
  if (!Number.isInteger(headerSize) || headerSize < MIN_HEADER || headerSize > MAX_HEADER) throw badRequest("The encrypted file header is out of range.", "vault_format");
  const bucket = getBucket(v.bucket_id);
  await dropUpgrade(bucket, f.id);
  const key = newKey(v, f);
  const cipherSize = headerSize + cipherSizeOf(f.size, chunkSize);
  const client = s3(bucket);
  let upload: FileStart;
  let uploadId: string | null = null;
  let partSize: number | null = null;
  try {
    if (cipherSize <= SINGLE_PUT_LIMIT) {
      const headers = { "Content-Type": "application/octet-stream", "If-None-Match": "*" };
      const url = await client.presign(new PutObjectCommand({ Bucket: bucket.name, Key: key, ContentType: headers["Content-Type"], IfNoneMatch: "*" }), 6 * 3600);
      upload = { mode: "single", url, headers };
    } else {
      partSize = partSizeFor(cipherSize);
      const mp = await client.send(new CreateMultipartUploadCommand({ Bucket: bucket.name, Key: key, ContentType: "application/octet-stream" }));
      uploadId = mp.UploadId as string;
      upload = { mode: "multipart", partSize, partCount: Math.max(1, Math.ceil(cipherSize / partSize)) };
    }
  } catch (err) {
    throw s3Failure(err);
  }
  getDb()
    .prepare(
      "insert into vault_upgrades (file_id, key, wrapped_key, chunk_size, cipher_size, header_size, upload_id, part_size, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(f.id, key, wrappedKey, chunkSize, cipherSize, headerSize, uploadId, partSize, now());
  return { upload };
}

function requireUpgrade(f: VaultFileRow): UpgradeRow {
  const row = upgradeRow(f.id);
  if (!row) throw new HttpError(404, "This update isn't running any more. Open the vault again to start it over.", "vault_no_upgrade");
  return row;
}

export async function signUpgradeParts(v: VaultRow, f: VaultFileRow, partNumbers: unknown): Promise<Record<number, string>> {
  const row = requireUpgrade(f);
  if (!row.upload_id || !row.part_size) throw badRequest("This upload doesn't use parts.");
  if (!Array.isArray(partNumbers)) throw badRequest("Expected a list of part numbers.");
  const bucket = getBucket(v.bucket_id);
  const max = Math.max(1, Math.ceil(row.cipher_size / row.part_size));
  const out: Record<number, string> = {};
  for (const n of partNumbers.slice(0, 100)) {
    if (!Number.isInteger(n) || n < 1 || n > max) throw badRequest("Invalid part number.");
    out[n] = await s3(bucket).presign(new UploadPartCommand({ Bucket: bucket.name, Key: row.key, UploadId: row.upload_id, PartNumber: n }), 6 * 3600);
  }
  return out;
}

function partsOf(value: unknown): { PartNumber: number; ETag: string }[] {
  if (!Array.isArray(value) || !value.length) throw badRequest("No parts were uploaded.");
  return value
    .map((p) => {
      const part = p as { PartNumber?: unknown; ETag?: unknown };
      const n = Number(part.PartNumber);
      if (!Number.isInteger(n) || n < 1 || typeof part.ETag !== "string" || part.ETag.length > 200) throw badRequest("Invalid part list.");
      return { PartNumber: n, ETag: part.ETag };
    })
    .sort((a, b) => a.PartNumber - b.PartNumber);
}

export async function completeUpgrade(v: VaultRow, f: VaultFileRow, parts?: unknown): Promise<VaultFileRow> {
  const row = requireUpgrade(f);
  const bucket = getBucket(v.bucket_id);
  const fail = async (message: string) => {
    await dropUpgrade(bucket, f.id).catch(() => {});
    throw badRequest(message, "vault_upgrade_damaged");
  };
  try {
    if (row.upload_id) {
      await s3(bucket).send(
        new CompleteMultipartUploadCommand({ Bucket: bucket.name, Key: row.key, UploadId: row.upload_id, MultipartUpload: { Parts: partsOf(parts) } }),
      );
      getDb().prepare("update vault_upgrades set upload_id = null where file_id = ?").run(f.id);
    }
  } catch (err) {
    throw s3Failure(err);
  }
  const head = await headObject(bucket, row.key);
  if (!head) return fail("Your storage doesn't have the updated copy. The upload didn't finish.");
  if (head.size !== row.cipher_size) return fail("The updated copy arrived damaged, so Drey removed it and kept the original.");
  let header: Header;
  try {
    header = decodeHeader(await readRange(bucket, row.key, 0, row.header_size - 1));
  } catch (err) {
    if (err instanceof HttpError && err.code === "vault_mismatch") return fail("The updated copy doesn't carry its lock, so Drey kept the original.");
    throw s3Failure(err);
  }
  if (header.fileKey !== row.wrapped_key || header.size !== f.size || header.chunk !== row.chunk_size) return fail("The updated copy doesn't match this file, so Drey kept the original.");
  const kitMadeAt = header.recovery.salt === v.recovery_salt && header.recovery.wrappedKey === v.recovery_wrapped_key ? v.recovery_made_at : 0;
  await swapIn(bucket, f, { key: row.key, wrappedKey: row.wrapped_key, chunkSize: row.chunk_size, cipherSize: row.cipher_size, headerSize: row.header_size, kitMadeAt, upgrade: true });
  return getFile(v, f.id);
}

export async function abortUpgrade(v: VaultRow, f: VaultFileRow) {
  await dropUpgrade(getBucket(v.bucket_id), f.id);
}

// Only the lock in the header changes, so Drey copies the encrypted body inside storage instead of sending it through the browser.
export async function restampFile(v: VaultRow, f: VaultFileRow): Promise<VaultFileRow> {
  if (f.format < FORMAT) throw conflict("This file needs re-encrypting in the browser first.", "vault_needs_upgrade");
  if (isCurrent(v, f)) return f;
  const bucket = getBucket(v.bucket_id);
  const client = s3(bucket);
  const key = newKey(v, f);
  const body = f.cipher_size - f.header_size;
  let header: Buffer;
  let total = 0;
  try {
    const old = decodeHeader(await readRange(bucket, f.key, 0, f.header_size - 1));
    if (old.fileKey !== f.wrapped_key) throw conflict("This vault file doesn't match its record in Drey.", "vault_mismatch");
    header = encodeHeader({ ...old, recovery: { salt: v.recovery_salt, wrappedKey: v.recovery_wrapped_key }, meta: f.meta });
    total = header.length + body;
    if (f.cipher_size <= SINGLE_PUT_LIMIT) {
      const rest = body > 0 ? await readRange(bucket, f.key, f.header_size, f.cipher_size - 1) : Buffer.alloc(0);
      await client.send(new PutObjectCommand({ Bucket: bucket.name, Key: key, Body: Buffer.concat([header, rest]), ContentType: "application/octet-stream", IfNoneMatch: "*" }));
    } else {
      const partSize = partSizeFor(total);
      const firstBody = partSize - header.length;
      const mp = await client.send(new CreateMultipartUploadCommand({ Bucket: bucket.name, Key: key, ContentType: "application/octet-stream" }));
      const uploadId = mp.UploadId as string;
      try {
        const done: { PartNumber: number; ETag: string }[] = [];
        const first = await readRange(bucket, f.key, f.header_size, f.header_size + firstBody - 1);
        const p1 = await client.send(new UploadPartCommand({ Bucket: bucket.name, Key: key, UploadId: uploadId, PartNumber: 1, Body: Buffer.concat([header, first]) }));
        done.push({ PartNumber: 1, ETag: p1.ETag ?? "" });
        let start = f.header_size + firstBody;
        for (let n = 2; start < f.cipher_size; n++) {
          const end = Math.min(f.cipher_size, start + partSize) - 1;
          const copy = `${bucket.name}/${encodeURIComponent(f.key).replace(/%2F/g, "/")}`;
          const r = await client.send(new UploadPartCopyCommand({ Bucket: bucket.name, Key: key, UploadId: uploadId, PartNumber: n, CopySource: copy, CopySourceRange: `bytes=${start}-${end}` }));
          done.push({ PartNumber: n, ETag: r.CopyPartResult?.ETag ?? "" });
          start = end + 1;
        }
        await client.send(new CompleteMultipartUploadCommand({ Bucket: bucket.name, Key: key, UploadId: uploadId, MultipartUpload: { Parts: done } }));
      } catch (err) {
        await client.send(new AbortMultipartUploadCommand({ Bucket: bucket.name, Key: key, UploadId: uploadId })).catch(() => {});
        throw err;
      }
    }
  } catch (err) {
    throw s3Failure(err);
  }
  const head = await headObject(bucket, key);
  if (!head || head.size !== total) {
    await purgeKey(bucket, key).catch(() => {});
    throw new HttpError(502, "Your storage didn't keep the updated copy whole. Drey kept the original; try again.", "vault_restamp_failed");
  }
  await swapIn(bucket, f, { key, wrappedKey: f.wrapped_key, chunkSize: f.chunk_size, cipherSize: total, headerSize: header.length, kitMadeAt: v.recovery_made_at });
  return getFile(v, f.id);
}

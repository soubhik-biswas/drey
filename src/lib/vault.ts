import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectVersionsCommand,
  PutObjectCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getDb, now, tx } from "./db";
import { randomToken } from "./crypto";
import { badRequest, conflict, HttpError, notFound } from "./errors";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { getBucket } from "./buckets";
import { headObject } from "./files";
import { HIDDEN_PREFIX } from "./paths";
import { partSizeFor, SINGLE_PUT_LIMIT } from "./uploads";

export const VAULT_PREFIX = `${HIDDEN_PREFIX}vault/`;
export const VAULT_KDF = "pbkdf2-sha256";
export const MIN_ITERATIONS = 100_000;
export const MAX_ITERATIONS = 10_000_000;
export const MAX_VAULT_FILE = 2 * 1024 ** 3;
export const MIN_CHUNK = 64 * 1024;
export const MAX_CHUNK = 16 * 1024 ** 2;
const TAG_BYTES = 16;

export type VaultRow = {
  id: number;
  bucket_id: number;
  name: string;
  kdf: string;
  iterations: number;
  salt: string;
  wrapped_key: string;
  recovery_salt: string;
  recovery_wrapped_key: string;
  recovery_made_at: number;
  recovery_saved_at: number | null;
  created_by: number;
  created_at: number;
  updated_at: number;
};

export type VaultFileRow = {
  id: string;
  vault_id: number;
  key: string;
  meta: string;
  wrapped_key: string;
  chunk_size: number;
  size: number;
  cipher_size: number;
  upload_id: string | null;
  part_size: number | null;
  state: "pending" | "ready";
  created_at: number;
  completed_at: number | null;
  format: number;
  header_size: number;
  renamed_at: number | null;
  kit_made_at: number;
};

export const FILE_FORMATS = [1, 2] as const;
export const MIN_HEADER = 16;
export const MAX_HEADER = 16 * 1024;

const B64URL = /^[A-Za-z0-9_-]+$/;

export function sealed(value: unknown, what: string, opts: { min?: number; max?: number } = {}): string {
  const min = opts.min ?? 16;
  const max = opts.max ?? 512;
  if (typeof value !== "string" || !B64URL.test(value) || value.length < min || value.length > max) {
    throw badRequest(`The ${what} isn't in the expected encrypted form.`, "vault_format");
  }
  return value;
}

export function vaultName(value: unknown): string {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!name) throw badRequest("Give the vault a name.");
  if (name.length > 80) throw badRequest("Keep the vault name under 80 characters.");
  return name;
}

function iterationsOf(value: unknown): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < MIN_ITERATIONS || n > MAX_ITERATIONS) throw badRequest("The passphrase strength setting is out of range.", "vault_format");
  return n;
}

export function cipherSizeOf(size: number, chunkSize: number): number {
  const chunks = Math.max(1, Math.ceil(size / chunkSize));
  return size + chunks * TAG_BYTES;
}

export type PassphraseInput = { salt: unknown; iterations: unknown; wrappedKey: unknown };
export type RecoveryInput = { salt: unknown; wrappedKey: unknown };

function passphraseOf(input: PassphraseInput | undefined) {
  if (!input || typeof input !== "object") throw badRequest("Missing the passphrase lock.", "vault_format");
  return { salt: sealed(input.salt, "salt", { min: 16, max: 64 }), iterations: iterationsOf(input.iterations), wrappedKey: sealed(input.wrappedKey, "vault lock", { min: 40, max: 200 }) };
}

function recoveryOf(input: RecoveryInput | undefined) {
  if (!input || typeof input !== "object") throw badRequest("Missing the recovery kit lock.", "vault_format");
  return { salt: sealed(input.salt, "salt", { min: 16, max: 64 }), wrappedKey: sealed(input.wrappedKey, "recovery lock", { min: 40, max: 200 }) };
}

// Disconnecting would drop the vault's locks, and the encrypted files could never be opened again.
export function refuseIfVaults(bucketId: number) {
  const rows = getDb().prepare("select name from vaults where bucket_id = ? order by name collate nocase").all(bucketId) as { name: string }[];
  if (!rows.length) return;
  const names = rows.map((r) => r.name).join(", ");
  throw conflict(`${names} ${rows.length === 1 ? "keeps its" : "keep their"} encrypted files in this storage. Delete ${rows.length === 1 ? "that vault" : "those vaults"} first, or the files can never be opened again.`, "vault_in_storage");
}

export const STALE_UPLOAD_MS = 24 * 3600_000;

export async function sweepStaleUploads(v: VaultRow) {
  const rows = getDb().prepare("select * from vault_files where vault_id = ? and state = 'pending' and created_at < ?").all(v.id, now() - STALE_UPLOAD_MS) as VaultFileRow[];
  for (const f of rows) await abortFile(v, f).catch(() => {});
}

export async function sweepAbandonedUploads(at = now()): Promise<number> {
  await sweepStaleUpgrades(at);
  const rows = getDb().prepare("select * from vault_files where state = 'pending' and created_at < ? order by created_at limit 500").all(at - STALE_UPLOAD_MS) as VaultFileRow[];
  let removed = 0;
  for (const f of rows) {
    const v = getDb().prepare("select * from vaults where id = ?").get(f.vault_id) as VaultRow | undefined;
    if (!v) continue;
    try {
      await dropPending(v, f);
      removed++;
    } catch (err) {
      console.error("[drey] vault upload cleanup:", (err as Error).message);
    }
  }
  return removed;
}

export function getVault(id: number): VaultRow {
  const row = Number.isInteger(id) ? (getDb().prepare("select * from vaults where id = ?").get(id) as VaultRow | undefined) : undefined;
  if (!row) throw notFound("That vault isn't here any more.");
  return row;
}

export function vaultStats(id: number): { files: number; bytes: number } {
  const r = getDb().prepare("select count(*) as files, coalesce(sum(size), 0) as bytes from vault_files where vault_id = ? and state = 'ready'").get(id) as { files: number; bytes: number };
  return { files: Number(r.files), bytes: Number(r.bytes) };
}

export function publicVault(v: VaultRow) {
  const bucket = getDb().prepare("select id, name from buckets where id = ?").get(v.bucket_id) as { id: number; name: string } | undefined;
  return {
    id: v.id,
    name: v.name,
    storage: bucket ? { id: bucket.id, name: bucket.name } : null,
    ...vaultStats(v.id),
    createdAt: v.created_at,
    updatedAt: v.updated_at,
    recoveryMadeAt: v.recovery_made_at,
    recoverySavedAt: v.recovery_saved_at,
  };
}

export function vaultLocks(v: VaultRow) {
  return {
    kdf: v.kdf,
    iterations: v.iterations,
    salt: v.salt,
    wrappedKey: v.wrapped_key,
    recovery: { salt: v.recovery_salt, wrappedKey: v.recovery_wrapped_key },
  };
}

export function listVaults(): VaultRow[] {
  return getDb().prepare("select * from vaults order by name collate nocase, id").all() as VaultRow[];
}

export function createVault(userId: number, input: { bucket: unknown; name: unknown; passphrase?: PassphraseInput; recovery?: RecoveryInput }): VaultRow {
  const bucket = getBucket(Number(input.bucket));
  const name = vaultName(input.name);
  const pass = passphraseOf(input.passphrase);
  const rec = recoveryOf(input.recovery);
  const taken = getDb().prepare("select 1 from vaults where name = ? collate nocase").get(name);
  if (taken) throw conflict(`You already have a vault called “${name}”.`, "vault_name_taken");
  const at = now();
  const r = getDb()
    .prepare(
      "insert into vaults (bucket_id, name, kdf, iterations, salt, wrapped_key, recovery_salt, recovery_wrapped_key, recovery_made_at, created_by, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(bucket.id, name, VAULT_KDF, pass.iterations, pass.salt, pass.wrappedKey, rec.salt, rec.wrappedKey, at, userId, at, at);
  return getVault(Number(r.lastInsertRowid));
}

export function renameVault(v: VaultRow, value: unknown): VaultRow {
  const name = vaultName(value);
  const taken = getDb().prepare("select 1 from vaults where name = ? collate nocase and id <> ?").get(name, v.id);
  if (taken) throw conflict(`You already have a vault called “${name}”.`, "vault_name_taken");
  getDb().prepare("update vaults set name = ?, updated_at = ? where id = ?").run(name, now(), v.id);
  return getVault(v.id);
}

export function setPassphrase(v: VaultRow, input: PassphraseInput): VaultRow {
  const pass = passphraseOf(input);
  getDb().prepare("update vaults set salt = ?, iterations = ?, wrapped_key = ?, updated_at = ? where id = ?").run(pass.salt, pass.iterations, pass.wrappedKey, now(), v.id);
  return getVault(v.id);
}

export function setRecovery(v: VaultRow, input: RecoveryInput): VaultRow {
  const rec = recoveryOf(input);
  const at = now();
  getDb()
    .prepare("update vaults set recovery_salt = ?, recovery_wrapped_key = ?, recovery_made_at = ?, recovery_saved_at = null, updated_at = ? where id = ?")
    .run(rec.salt, rec.wrappedKey, at, at, v.id);
  return getVault(v.id);
}

export function markRecoverySaved(v: VaultRow): VaultRow {
  getDb().prepare("update vaults set recovery_saved_at = ? where id = ?").run(now(), v.id);
  return getVault(v.id);
}

export function publicFile(f: VaultFileRow) {
  return {
    id: f.id,
    meta: f.meta,
    wrappedKey: f.wrapped_key,
    chunkSize: f.chunk_size,
    size: f.size,
    cipherSize: f.cipher_size,
    createdAt: f.created_at,
    format: f.format ?? 1,
    headerSize: f.header_size ?? 0,
    renamedAt: f.renamed_at ?? null,
    kitMadeAt: f.kit_made_at ?? 0,
  };
}

export function renameFile(v: VaultRow, f: VaultFileRow, meta: unknown): VaultFileRow {
  const sealedMeta = sealed(meta, "file name", { min: 24, max: 4096 });
  if (sealedMeta === f.meta) return f;
  const at = now();
  getDb().prepare("update vault_files set meta = ?, renamed_at = ? where id = ?").run(sealedMeta, at, f.id);
  getDb().prepare("update vaults set updated_at = ? where id = ?").run(at, v.id);
  return getFile(v, f.id);
}

function formatOf(input: { format?: unknown; headerSize?: unknown }): { format: number; headerSize: number } {
  const format = input.format === undefined ? 1 : Number(input.format);
  if (!(FILE_FORMATS as readonly number[]).includes(format)) throw badRequest("This browser encrypts files in a format this Drey doesn't know. Reload the page.", "vault_format");
  if (format === 1) return { format, headerSize: 0 };
  const headerSize = Number(input.headerSize);
  if (!Number.isInteger(headerSize) || headerSize < MIN_HEADER || headerSize > MAX_HEADER) throw badRequest("The encrypted file header is out of range.", "vault_format");
  return { format, headerSize };
}

export function listFiles(v: VaultRow): VaultFileRow[] {
  return getDb().prepare("select * from vault_files where vault_id = ? and state = 'ready' order by created_at desc, id").all(v.id) as VaultFileRow[];
}

export function getFile(v: VaultRow, id: string, state: VaultFileRow["state"] | "any" = "ready"): VaultFileRow {
  const row = getDb().prepare("select * from vault_files where id = ? and vault_id = ?").get(String(id), v.id) as VaultFileRow | undefined;
  if (!row || (state !== "any" && row.state !== state)) throw notFound("That file isn't in the vault any more.");
  return row;
}

export type FileStart =
  | { mode: "single"; url: string; headers: Record<string, string> }
  | { mode: "multipart"; partSize: number; partCount: number };

export async function startFile(
  v: VaultRow,
  input: { meta: unknown; wrappedKey: unknown; chunkSize: unknown; size: unknown; format?: unknown; headerSize?: unknown },
): Promise<{ file: VaultFileRow; upload: FileStart }> {
  const meta = sealed(input.meta, "file name", { min: 24, max: 4096 });
  const wrappedKey = sealed(input.wrappedKey, "file lock", { min: 40, max: 200 });
  const chunkSize = Number(input.chunkSize);
  if (!Number.isInteger(chunkSize) || chunkSize < MIN_CHUNK || chunkSize > MAX_CHUNK) throw badRequest("The encrypted chunk size is out of range.", "vault_format");
  const size = Number(input.size);
  if (!Number.isInteger(size) || size < 0) throw badRequest("Unknown file size.");
  if (size > MAX_VAULT_FILE) throw badRequest("Vault files can be up to 2 GB each.", "vault_too_big");
  const { format, headerSize } = formatOf(input);
  const bucket = getBucket(v.bucket_id);
  await sweepStaleUploads(v);
  const id = randomToken(18);
  const key = `${VAULT_PREFIX}${v.id}/${id}`;
  const cipherSize = headerSize + cipherSizeOf(size, chunkSize);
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
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  getDb()
    .prepare(
      "insert into vault_files (id, vault_id, key, meta, wrapped_key, chunk_size, size, cipher_size, upload_id, part_size, state, created_at, format, header_size, kit_made_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)",
    )
    .run(id, v.id, key, meta, wrappedKey, chunkSize, size, cipherSize, uploadId, partSize, now(), format, headerSize, format >= 2 ? v.recovery_made_at : 0);
  return { file: getFile(v, id, "pending"), upload };
}

export async function signFileParts(v: VaultRow, f: VaultFileRow, partNumbers: unknown): Promise<Record<number, string>> {
  if (!f.upload_id || !f.part_size) throw badRequest("This upload doesn't use parts.");
  if (!Array.isArray(partNumbers)) throw badRequest("Expected a list of part numbers.");
  const bucket = getBucket(v.bucket_id);
  const max = Math.max(1, Math.ceil(f.cipher_size / f.part_size));
  const out: Record<number, string> = {};
  for (const n of partNumbers.slice(0, 100)) {
    if (!Number.isInteger(n) || n < 1 || n > max) throw badRequest("Invalid part number.");
    out[n] = await s3(bucket).presign(new UploadPartCommand({ Bucket: bucket.name, Key: f.key, UploadId: f.upload_id, PartNumber: n }), 6 * 3600);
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

export async function completeFile(v: VaultRow, f: VaultFileRow, parts?: unknown): Promise<VaultFileRow> {
  const bucket = getBucket(v.bucket_id);
  try {
    if (f.upload_id) {
      await s3(bucket).send(
        new CompleteMultipartUploadCommand({ Bucket: bucket.name, Key: f.key, UploadId: f.upload_id, MultipartUpload: { Parts: partsOf(parts) } }),
      );
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  const head = await headObject(bucket, f.key);
  if (!head) throw badRequest("Your storage doesn't have the file. The upload didn't finish.", "vault_missing");
  if (head.size !== f.cipher_size) {
    await purgeKey(bucket, f.key).catch(() => {});
    getDb().prepare("delete from vault_files where id = ?").run(f.id);
    throw badRequest("The upload arrived damaged, so Drey removed it. Add the file again.", "vault_size_mismatch");
  }
  getDb().prepare("update vault_files set state = 'ready', completed_at = ? where id = ?").run(now(), f.id);
  getDb().prepare("update vaults set updated_at = ? where id = ?").run(now(), v.id);
  return getFile(v, f.id);
}

export async function abortFile(v: VaultRow, f: VaultFileRow) {
  const bucket = getBucket(v.bucket_id);
  if (f.upload_id) {
    await s3(bucket)
      .send(new AbortMultipartUploadCommand({ Bucket: bucket.name, Key: f.key, UploadId: f.upload_id }))
      .catch(() => {});
  }
  await purgeKey(bucket, f.key).catch(() => {});
  getDb().prepare("delete from vault_files where id = ?").run(f.id);
}

// Unlike abortFile, the record stays until storage confirms, so storage that can't be reached is tried again next hour.
async function dropPending(v: VaultRow, f: VaultFileRow) {
  const bucket = getBucket(v.bucket_id);
  if (f.upload_id) {
    await s3(bucket)
      .send(new AbortMultipartUploadCommand({ Bucket: bucket.name, Key: f.key, UploadId: f.upload_id }))
      .catch((err) => {
        if ((err as { name?: string }).name !== "NoSuchUpload") throw err;
      });
  }
  await purgeKey(bucket, f.key);
  getDb().prepare("delete from vault_files where id = ? and state = 'pending'").run(f.id);
}

export async function fileUrl(v: VaultRow, f: VaultFileRow): Promise<string> {
  const bucket = getBucket(v.bucket_id);
  return s3(bucket).presign(new GetObjectCommand({ Bucket: bucket.name, Key: f.key, ResponseContentType: "application/octet-stream" }), 900);
}

type UpgradeRow = { file_id: string; key: string; upload_id: string | null; created_at: number };

// A half-finished format upgrade leaves a second object behind, so it goes whenever its file goes.
export async function dropUpgrade(bucket: BucketRow, fileId: string) {
  const row = getDb().prepare("select file_id, key, upload_id, created_at from vault_upgrades where file_id = ?").get(fileId) as UpgradeRow | undefined;
  if (!row) return;
  if (row.upload_id) {
    await s3(bucket)
      .send(new AbortMultipartUploadCommand({ Bucket: bucket.name, Key: row.key, UploadId: row.upload_id }))
      .catch(() => {});
  }
  const live = getDb().prepare("select 1 from vault_files where id = ? and key = ?").get(fileId, row.key);
  if (!live) await purgeKey(bucket, row.key);
  getDb().prepare("delete from vault_upgrades where file_id = ? and key = ?").run(fileId, row.key);
}

async function sweepStaleUpgrades(at: number) {
  const rows = getDb()
    .prepare("select u.file_id, f.vault_id from vault_upgrades u join vault_files f on f.id = u.file_id where u.created_at < ? limit 200")
    .all(at - STALE_UPLOAD_MS) as { file_id: string; vault_id: number }[];
  for (const r of rows) {
    const v = getDb().prepare("select bucket_id from vaults where id = ?").get(r.vault_id) as { bucket_id: number } | undefined;
    if (!v) continue;
    await dropUpgrade(getBucket(v.bucket_id), r.file_id).catch((err) => console.error("[drey] vault upgrade cleanup:", (err as Error).message));
  }
}

export async function purgeKey(bucket: BucketRow, key: string) {
  const client = s3(bucket);
  let versions: { Key: string; VersionId?: string }[] = [];
  try {
    const r = await client.send(new ListObjectVersionsCommand({ Bucket: bucket.name, Prefix: key, MaxKeys: 1000 }));
    for (const x of [...(r.Versions ?? []), ...(r.DeleteMarkers ?? [])]) {
      if (x.Key === key) versions.push({ Key: key, VersionId: x.VersionId && x.VersionId !== "null" ? x.VersionId : undefined });
    }
  } catch {
    versions = [];
  }
  const withIds = versions.filter((x) => x.VersionId);
  if (withIds.length) await client.send(new DeleteObjectsCommand({ Bucket: bucket.name, Delete: { Objects: withIds, Quiet: true } }));
  if (withIds.length !== versions.length || !versions.length) await client.send(new DeleteObjectCommand({ Bucket: bucket.name, Key: key }));
}

export async function removeFile(v: VaultRow, f: VaultFileRow) {
  const bucket = getBucket(v.bucket_id);
  try {
    await dropUpgrade(bucket, f.id);
    await purgeKey(bucket, f.key);
  } catch (err) {
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  getDb().prepare("delete from vault_files where id = ?").run(f.id);
  getDb().prepare("update vaults set updated_at = ? where id = ?").run(now(), v.id);
}

export async function deleteVault(v: VaultRow): Promise<number> {
  const rows = getDb().prepare("select * from vault_files where vault_id = ?").all(v.id) as VaultFileRow[];
  let bucket: BucketRow | null = null;
  try {
    bucket = getBucket(v.bucket_id);
  } catch {
    bucket = null;
  }
  for (const f of rows) {
    if (!bucket) break;
    try {
      if (f.upload_id && f.state === "pending") {
        await s3(bucket)
          .send(new AbortMultipartUploadCommand({ Bucket: bucket.name, Key: f.key, UploadId: f.upload_id }))
          .catch(() => {});
      }
      await dropUpgrade(bucket, f.id);
      await purgeKey(bucket, f.key);
    } catch (err) {
      throw new HttpError(502, `${s3ErrorMessage(err)} Some vault files are still in your storage. Try again.`, "s3_error");
    }
    getDb().prepare("delete from vault_files where id = ?").run(f.id);
  }
  tx(() => {
    getDb().prepare("delete from vault_files where vault_id = ?").run(v.id);
    getDb().prepare("delete from vaults where id = ?").run(v.id);
  });
  return rows.filter((r) => r.state === "ready").length;
}

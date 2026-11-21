export const PASSPHRASE_ITERATIONS = 600_000;
export const CHUNK_SIZE = 4 * 1024 * 1024;
export const MIN_PASSPHRASE = 10;
const TAG = 16;
const CODE_PREFIX = "VLT1";
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_CHARS = 44;

const AD = {
  passphrase: "drey-vault-key-v1",
  recovery: "drey-vault-recovery-v1",
  file: "drey-file-key-v1",
  meta: "drey-meta-v1",
};

export type PassphraseLock = { salt: string; iterations: number; wrappedKey: string };
export type RecoveryLock = { salt: string; wrappedKey: string };
export type VaultLocks = PassphraseLock & { kdf?: string; recovery: RecoveryLock };
export type FileMeta = { name: string; type: string };

const enc = new TextEncoder();
const dec = new TextDecoder();

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error("This browser can't encrypt files. Open Drey over HTTPS in an up-to-date browser.");
  return s;
}

export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(n));
  globalThis.crypto.getRandomValues(out);
  return out;
}

export function toB64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(a.length + b.length));
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

const gcm = (iv: Uint8Array<ArrayBuffer>, ad: string): AesGcmParams => ({ name: "AES-GCM", iv, additionalData: enc.encode(ad) });

export async function generateVaultKey(): Promise<CryptoKey> {
  return subtle().generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt", "wrapKey", "unwrapKey"]);
}

export async function passphraseKek(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await subtle().importKey("raw", enc.encode(passphrase.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
}

export async function recoveryKek(code: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const base = await subtle().importKey("raw", enc.encode(normalizeRecoveryCode(code)), "HKDF", false, ["deriveKey"]);
  return subtle().deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: enc.encode(AD.recovery) }, base, { name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
}

async function wrap(key: CryptoKey, kek: CryptoKey, ad: string): Promise<string> {
  const iv = randomBytes(12);
  const wrapped = new Uint8Array(await subtle().wrapKey("raw", key, kek, gcm(iv, ad)));
  return toB64(concat(iv, wrapped));
}

async function unwrap(sealed: string, kek: CryptoKey, ad: string, usages: KeyUsage[], extractable: boolean): Promise<CryptoKey> {
  const raw = fromB64(sealed);
  return subtle().unwrapKey("raw", raw.slice(12), kek, gcm(raw.slice(0, 12), ad), { name: "AES-GCM", length: 256 }, extractable, usages);
}

export function newRecoveryCode(): string {
  const bytes = randomBytes(CODE_CHARS);
  let chars = "";
  for (const b of bytes) chars += CODE_ALPHABET[b & 31];
  return formatRecoveryCode(CODE_PREFIX + chars);
}

export function formatRecoveryCode(code: string): string {
  return normalizeRecoveryCode(code).match(/.{4}/g)!.join("-");
}

export function recoveryCodeLines(code: string): string[] {
  const groups = formatRecoveryCode(code).split("-");
  const lines: string[] = [];
  for (let i = 0; i < groups.length; i += 4) lines.push(groups.slice(i, i + 4).join("-"));
  return lines;
}

export class RecoveryCodeError extends Error {}

export function normalizeRecoveryCode(input: string): string {
  const raw = input.toUpperCase().replace(/[\s-]+/g, "").replace(/^VLT[IL]/, "VLT1");
  const body = raw.slice(CODE_PREFIX.length).replace(/O/g, "0").replace(/[IL]/g, "1");
  if (raw.slice(0, CODE_PREFIX.length) !== CODE_PREFIX || body.length !== CODE_CHARS) {
    throw new RecoveryCodeError("That isn't a whole recovery code. It starts with VLT1 and has 12 groups of 4.");
  }
  for (const ch of body) {
    if (!CODE_ALPHABET.includes(ch)) throw new RecoveryCodeError(`“${ch}” isn't used in recovery codes. Check that group again.`);
  }
  return CODE_PREFIX + body;
}

export async function lockWithPassphrase(vaultKey: CryptoKey, passphrase: string, iterations = PASSPHRASE_ITERATIONS): Promise<PassphraseLock> {
  const salt = randomBytes(16);
  const kek = await passphraseKek(passphrase, salt, iterations);
  return { salt: toB64(salt), iterations, wrappedKey: await wrap(vaultKey, kek, AD.passphrase) };
}

export async function lockWithRecovery(vaultKey: CryptoKey, code = newRecoveryCode()): Promise<{ code: string; lock: RecoveryLock }> {
  const salt = randomBytes(16);
  const kek = await recoveryKek(code, salt);
  return { code: formatRecoveryCode(code), lock: { salt: toB64(salt), wrappedKey: await wrap(vaultKey, kek, AD.recovery) } };
}

export async function setUpVault(passphrase: string, iterations = PASSPHRASE_ITERATIONS) {
  const vaultKey = await generateVaultKey();
  const passphraseLock = await lockWithPassphrase(vaultKey, passphrase, iterations);
  const { code, lock } = await lockWithRecovery(vaultKey);
  return { vaultKey, passphrase: passphraseLock, recovery: lock, code };
}

export class WrongSecretError extends Error {}

export async function unlockWithPassphrase(locks: PassphraseLock, passphrase: string): Promise<CryptoKey> {
  const kek = await passphraseKek(passphrase, fromB64(locks.salt), locks.iterations);
  try {
    return await unwrap(locks.wrappedKey, kek, AD.passphrase, ["encrypt", "decrypt", "wrapKey", "unwrapKey"], true);
  } catch {
    throw new WrongSecretError("wrong passphrase");
  }
}

export async function unlockWithRecovery(lock: RecoveryLock, code: string): Promise<CryptoKey> {
  const kek = await recoveryKek(code, fromB64(lock.salt));
  try {
    return await unwrap(lock.wrappedKey, kek, AD.recovery, ["encrypt", "decrypt", "wrapKey", "unwrapKey"], true);
  } catch {
    throw new WrongSecretError("wrong recovery code");
  }
}

export async function sealMeta(vaultKey: CryptoKey, meta: FileMeta): Promise<string> {
  const iv = randomBytes(12);
  const body = new Uint8Array(await subtle().encrypt(gcm(iv, AD.meta), vaultKey, enc.encode(JSON.stringify({ n: meta.name, t: meta.type }))));
  return toB64(concat(iv, body));
}

export async function openMeta(vaultKey: CryptoKey, sealed: string): Promise<FileMeta> {
  const raw = fromB64(sealed);
  const plain = await subtle().decrypt(gcm(raw.slice(0, 12), AD.meta), vaultKey, raw.slice(12));
  const m = JSON.parse(dec.decode(plain)) as { n?: unknown; t?: unknown };
  return { name: typeof m.n === "string" && m.n ? m.n : "Untitled", type: typeof m.t === "string" ? m.t : "" };
}

export function cipherSize(size: number, chunkSize = CHUNK_SIZE): number {
  return size + Math.max(1, Math.ceil(size / chunkSize)) * TAG;
}

export const FILE_FORMAT = 2;
const MAGIC = [0x44, 0x52, 0x56, 0x46];
const PREAMBLE = 8;
const MAX_HEADER = 16 * 1024;

export type FileHeader = { v: 2; alg: "AES-256-GCM"; chunk: number; size: number; iv: string; fileKey: string; recovery: RecoveryLock; meta: string | null };
export type FileInfo = { wrappedKey: string; chunkSize: number; size: number; format?: number; headerSize?: number };

export class NotVaultFileError extends Error {}

export function encodeHeader(h: FileHeader): Uint8Array<ArrayBuffer> {
  const json = enc.encode(JSON.stringify(h));
  if (json.length + PREAMBLE > MAX_HEADER) throw new Error("This file's lock is too big to store.");
  const out = new Uint8Array(new ArrayBuffer(PREAMBLE + json.length));
  out.set(MAGIC, 0);
  out[4] = FILE_FORMAT;
  new DataView(out.buffer).setUint16(6, json.length);
  out.set(json, PREAMBLE);
  return out;
}

export function headerLength(start: Uint8Array): number {
  if (start.length < PREAMBLE || MAGIC.some((b, i) => start[i] !== b)) throw new NotVaultFileError("This file doesn't carry its own lock. It may not be a vault file, or it was added before vault files did, so it opens only through its vault in Drey.");
  if (start[4] !== FILE_FORMAT) throw new NotVaultFileError("This vault file was made by a newer Drey. Update Drey to open it.");
  return PREAMBLE + new DataView(start.buffer, start.byteOffset, start.byteLength).getUint16(6);
}

export function decodeHeader(bytes: Uint8Array): FileHeader {
  const length = headerLength(bytes);
  if (bytes.length < length) throw new NotVaultFileError("This vault file is cut short.");
  let h: Partial<FileHeader>;
  try {
    h = JSON.parse(dec.decode(bytes.subarray(PREAMBLE, length))) as Partial<FileHeader>;
  } catch {
    throw new NotVaultFileError("This vault file's lock is damaged.");
  }
  const ok =
    h.v === 2 &&
    Number.isInteger(h.chunk) &&
    Number.isInteger(h.size) &&
    typeof h.iv === "string" &&
    typeof h.fileKey === "string" &&
    !!h.recovery &&
    typeof h.recovery.salt === "string" &&
    typeof h.recovery.wrappedKey === "string";
  if (!ok) throw new NotVaultFileError("This vault file's lock is damaged.");
  return { v: 2, alg: "AES-256-GCM", chunk: h.chunk!, size: h.size!, iv: h.iv!, fileKey: h.fileKey!, recovery: h.recovery!, meta: typeof h.meta === "string" ? h.meta : null };
}

function chunkIv(index: number, base?: Uint8Array): Uint8Array<ArrayBuffer> {
  const iv = new Uint8Array(new ArrayBuffer(12));
  if (base) iv.set(base.subarray(0, 12));
  const view = new DataView(iv.buffer);
  view.setUint32(4, (view.getUint32(4) ^ Math.floor(index / 2 ** 32)) >>> 0);
  view.setUint32(8, (view.getUint32(8) ^ (index >>> 0)) >>> 0);
  return iv;
}

const chunkAd = (index: number, last: boolean, v2: boolean) => `drey-chunk-${v2 ? "v2" : "v1"}:${index}:${last ? 1 : 0}`;

type EncryptOpts = { chunkSize?: number; onProgress?: (done: number) => void; signal?: AbortSignal };

async function sealChunks(fileKey: CryptoKey, file: Blob, chunkSize: number, base: Uint8Array | undefined, opts: EncryptOpts): Promise<ArrayBuffer[]> {
  const count = Math.max(1, Math.ceil(file.size / chunkSize));
  const parts: ArrayBuffer[] = [];
  for (let i = 0; i < count; i++) {
    if (opts.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    const plain = await file.slice(i * chunkSize, Math.min(file.size, (i + 1) * chunkSize)).arrayBuffer();
    parts.push(await subtle().encrypt(gcm(chunkIv(i, base), chunkAd(i, i === count - 1, !!base)), fileKey, plain));
    opts.onProgress?.(Math.min(file.size, (i + 1) * chunkSize));
  }
  return parts;
}

export async function encryptFile(vaultKey: CryptoKey, file: Blob, opts: EncryptOpts = {}): Promise<{ wrappedKey: string; body: Blob; chunkSize: number }> {
  const chunkSize = opts.chunkSize ?? CHUNK_SIZE;
  const fileKey = await subtle().generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const wrappedKey = await wrap(fileKey, vaultKey, AD.file);
  const parts = await sealChunks(fileKey, file, chunkSize, undefined, opts);
  return { wrappedKey, body: new Blob(parts, { type: "application/octet-stream" }), chunkSize };
}

// The header carries the recovery lock, so the recovery code alone can open a file copied out of storage.
export async function encryptSelfDescribing(
  vaultKey: CryptoKey,
  file: Blob,
  opts: EncryptOpts & { recovery: RecoveryLock; meta?: string },
): Promise<{ wrappedKey: string; body: Blob; chunkSize: number; format: number; headerSize: number }> {
  const chunkSize = opts.chunkSize ?? CHUNK_SIZE;
  const fileKey = await subtle().generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const wrappedKey = await wrap(fileKey, vaultKey, AD.file);
  const base = randomBytes(12);
  const header = encodeHeader({
    v: 2,
    alg: "AES-256-GCM",
    chunk: chunkSize,
    size: file.size,
    iv: toB64(base),
    fileKey: wrappedKey,
    recovery: { salt: opts.recovery.salt, wrappedKey: opts.recovery.wrappedKey },
    meta: opts.meta ?? null,
  });
  const parts = await sealChunks(fileKey, file, chunkSize, base, opts);
  return { wrappedKey, body: new Blob([header, ...parts], { type: "application/octet-stream" }), chunkSize, format: FILE_FORMAT, headerSize: header.length };
}

async function decryptWith(
  fileKey: CryptoKey,
  info: FileInfo,
  source: ReadableStream<Uint8Array> | ArrayBuffer | Uint8Array,
  opts: { type?: string; onProgress?: (done: number) => void },
): Promise<Blob> {
  const v2 = (info.format ?? 1) >= 2;
  const headerSize = v2 ? (info.headerSize ?? 0) : 0;
  const count = Math.max(1, Math.ceil(info.size / info.chunkSize));
  const full = info.chunkSize + TAG;
  const out: ArrayBuffer[] = [];
  let base: Uint8Array | undefined;
  let index = 0;
  let done = 0;
  let pending: Uint8Array = new Uint8Array(0);

  const take = async (bytes: Uint8Array<ArrayBuffer>) => {
    if (index >= count) throw new Error("This vault file is longer than expected and may have been tampered with.");
    const last = index === count - 1;
    let plain: ArrayBuffer;
    try {
      plain = await subtle().decrypt(gcm(chunkIv(index, base), chunkAd(index, last, v2)), fileKey, bytes);
    } catch {
      throw new Error("This vault file is damaged or was changed outside Drey, so it can't be opened.");
    }
    out.push(plain);
    done += plain.byteLength;
    index++;
    opts.onProgress?.(done);
  };

  const feed = async (data: Uint8Array) => {
    pending = pending.length ? concat(pending, data) : data;
    if (v2 && !base) {
      if (pending.length < headerSize) return;
      const header = decodeHeader(pending.subarray(0, headerSize));
      if (header.fileKey !== info.wrappedKey || header.chunk !== info.chunkSize || header.size !== info.size) {
        throw new Error("This vault file doesn't match its record in Drey and may have been swapped.");
      }
      base = fromB64(header.iv);
      pending = pending.subarray(headerSize);
    }
    while (pending.length >= full && index < count - 1) {
      await take(pending.slice(0, full));
      pending = pending.subarray(full);
    }
  };

  if (source instanceof ArrayBuffer || source instanceof Uint8Array) {
    await feed(source instanceof Uint8Array ? source : new Uint8Array(source));
  } else {
    const reader = source.getReader();
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      if (value) await feed(value);
    }
  }
  if ((v2 && !base) || index !== count - 1) throw new Error("This vault file is shorter than expected. The upload may not have finished.");
  await take(pending.slice());
  if (done !== info.size) throw new Error("This vault file doesn't match its recorded size.");
  return new Blob(out, { type: opts.type || "application/octet-stream" });
}

export async function decryptFile(
  vaultKey: CryptoKey,
  info: FileInfo,
  source: ReadableStream<Uint8Array> | ArrayBuffer | Uint8Array,
  opts: { type?: string; onProgress?: (done: number) => void } = {},
): Promise<Blob> {
  const fileKey = await unwrap(info.wrappedKey, vaultKey, AD.file, ["decrypt"], false);
  return decryptWith(fileKey, info, source, opts);
}

export async function recoverFile(file: Blob, code: string, opts: { onProgress?: (done: number) => void } = {}): Promise<{ blob: Blob; name: string | null; type: string }> {
  const length = headerLength(new Uint8Array(await file.slice(0, PREAMBLE).arrayBuffer()));
  const header = decodeHeader(new Uint8Array(await file.slice(0, length).arrayBuffer()));
  const vaultKey = await unlockWithRecovery(header.recovery, code);
  const meta = header.meta ? await openMeta(vaultKey, header.meta).catch(() => null) : null;
  const blob = await decryptFile(vaultKey, { wrappedKey: header.fileKey, chunkSize: header.chunk, size: header.size, format: FILE_FORMAT, headerSize: length }, file.stream(), {
    type: meta?.type,
    onProgress: opts.onProgress,
  });
  return { blob, name: meta?.name ?? null, type: meta?.type ?? "" };
}

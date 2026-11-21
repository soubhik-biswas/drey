import { pipeline, Readable, Transform } from "node:stream";
import zlib from "node:zlib";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { badRequest, HttpError } from "./errors";

const EOCD = 0x06054b50;
const EOCD64 = 0x06064b50;
const EOCD64_LOCATOR = 0x07064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_CENTRAL_BYTES = 64 * 1024 ** 2;
export const MAX_ENTRIES = 100_000;

export type ZipEntry = {
  index: number;
  path: string;
  folder: boolean;
  size: number;
  compressedSize: number;
  modified: number | null;
  // DOS times carry no zone, so the client shows them as recorded.
  modifiedLocal: boolean;
  encrypted: boolean;
  method: number;
  supported: boolean;
  offset: number;
};

export type ZipListing = { entries: ZipEntry[]; comment: string };

const notZip = () => badRequest("This doesn't look like a zip file, or it's damaged.", "not_zip");

export async function readRange(bucket: BucketRow, key: string, start: number, end: number): Promise<Buffer> {
  try {
    const r = await s3(bucket).send(new GetObjectCommand({ Bucket: bucket.name, Key: key, Range: `bytes=${start}-${end}` }));
    return Buffer.from(await r.Body.transformToByteArray());
  } catch (err) {
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
}

function decodeName(raw: Buffer, utf8: boolean): string {
  if (utf8) return raw.toString("utf8");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    return raw.toString("latin1");
  }
}

function dosTime(date: number, time: number): number | null {
  if (!date) return null;
  const year = ((date >> 9) & 0x7f) + 1980;
  const month = Math.max(1, (date >> 5) & 0xf) - 1;
  const day = Math.max(1, date & 0x1f);
  return Date.UTC(year, month, day, (time >> 11) & 0x1f, (time >> 5) & 0x3f, (time & 0x1f) * 2);
}

function cleanPath(name: string): string {
  return name
    .replaceAll("\\", "/")
    .split("/")
    .filter((s, i, all) => s !== "." && (s !== "" || i === all.length - 1))
    .join("/");
}

function u64(buf: Buffer, at: number): number {
  const n = buf.readBigUInt64LE(at);
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw notZip();
  return Number(n);
}

export function parseCentral(cd: Buffer, count: number): ZipEntry[] {
  const out: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cd.length || cd.readUInt32LE(p) !== CENTRAL) throw notZip();
    const flags = cd.readUInt16LE(p + 8);
    const method = cd.readUInt16LE(p + 10);
    const time = cd.readUInt16LE(p + 12);
    const date = cd.readUInt16LE(p + 14);
    let compressedSize = cd.readUInt32LE(p + 20);
    let size = cd.readUInt32LE(p + 24);
    const nameLen = cd.readUInt16LE(p + 28);
    const extraLen = cd.readUInt16LE(p + 30);
    const commentLen = cd.readUInt16LE(p + 32);
    let offset = cd.readUInt32LE(p + 42);
    const nameStart = p + 46;
    const extraStart = nameStart + nameLen;
    const next = extraStart + extraLen + commentLen;
    if (next > cd.length) throw notZip();
    let name = decodeName(cd.subarray(nameStart, extraStart), (flags & 0x800) !== 0);
    let modified = dosTime(date, time);
    let modifiedLocal = modified !== null;
    for (let e = extraStart; e + 4 <= extraStart + extraLen;) {
      const id = cd.readUInt16LE(e);
      const len = cd.readUInt16LE(e + 2);
      const body = cd.subarray(e + 4, Math.min(e + 4 + len, extraStart + extraLen));
      if (id === 0x0001) {
        let q = 0;
        if (size === 0xffffffff && q + 8 <= body.length) ((size = u64(body, q)), (q += 8));
        if (compressedSize === 0xffffffff && q + 8 <= body.length) ((compressedSize = u64(body, q)), (q += 8));
        if (offset === 0xffffffff && q + 8 <= body.length) offset = u64(body, q);
      } else if (id === 0x5455 && body.length >= 5 && body[0] & 1) {
        modified = body.readUInt32LE(1) * 1000;
        modifiedLocal = false;
      } else if (id === 0x7075 && body.length > 5 && body[0] === 1) {
        name = body.subarray(5).toString("utf8");
      }
      e += 4 + len;
    }
    const path = cleanPath(name);
    const folder = path.endsWith("/");
    if (path && path !== "/") {
      out.push({
        index: i,
        path,
        folder,
        size: folder ? 0 : size,
        compressedSize,
        modified,
        modifiedLocal,
        encrypted: (flags & 1) !== 0,
        method,
        supported: method === 0 || method === 8,
        offset,
      });
    }
    p = next;
  }
  return out;
}

export async function listZip(bucket: BucketRow, key: string, size: number): Promise<ZipListing> {
  if (size < 22) throw notZip();
  const tailStart = Math.max(0, size - (22 + 0xffff + 20));
  const tail = await readRange(bucket, key, tailStart, size - 1);
  let at = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === EOCD && i + 22 + tail.readUInt16LE(i + 20) <= tail.length) {
      at = i;
      break;
    }
  }
  if (at < 0) throw notZip();
  if (tail.readUInt16LE(at + 4) !== 0 || tail.readUInt16LE(at + 6) !== 0)
    throw badRequest("This zip is split into parts. Put the parts back together first.", "split_zip");
  let count = tail.readUInt16LE(at + 10);
  let cdSize = tail.readUInt32LE(at + 12);
  let cdOffset = tail.readUInt32LE(at + 16);
  const comment = tail.subarray(at + 22, at + 22 + tail.readUInt16LE(at + 20)).toString("utf8");
  if ((count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) && at >= 20 && tail.readUInt32LE(at - 20) === EOCD64_LOCATOR) {
    const recAt = u64(tail, at - 20 + 8);
    if (recAt + 56 > size) throw notZip();
    const rec = recAt >= tailStart ? tail.subarray(recAt - tailStart, recAt - tailStart + 56) : await readRange(bucket, key, recAt, recAt + 55);
    if (rec.length < 56 || rec.readUInt32LE(0) !== EOCD64) throw notZip();
    count = u64(rec, 32);
    cdSize = u64(rec, 40);
    cdOffset = u64(rec, 48);
  }
  if (count > MAX_ENTRIES)
    throw badRequest(
      `This zip holds ${count.toLocaleString("en-GB")} files. Drey can look inside zips of up to ${MAX_ENTRIES.toLocaleString("en-GB")}.`,
      "too_many",
    );
  if (cdSize > MAX_CENTRAL_BYTES) throw badRequest("This zip's table of contents is too big to read here.", "too_many");
  if (cdOffset + cdSize > size) throw notZip();
  if (!count) return { entries: [], comment };
  const cd =
    cdOffset >= tailStart ? tail.subarray(cdOffset - tailStart, cdOffset - tailStart + cdSize) : await readRange(bucket, key, cdOffset, cdOffset + cdSize - 1);
  return { entries: parseCentral(cd, count), comment };
}

function capped(limit: number) {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, done) {
      seen += chunk.length;
      if (seen > limit) return done(new Error("The file inside is bigger than the zip says."));
      done(null, chunk);
    },
  });
}

export async function openEntry(bucket: BucketRow, key: string, entry: ZipEntry): Promise<ReadableStream<Uint8Array>> {
  if (entry.folder) throw badRequest("That's a folder inside the zip. Pick a file.");
  if (entry.encrypted) throw badRequest("This file is protected with a password inside the zip, so Drey can't open it.", "encrypted");
  if (!entry.supported) throw badRequest(`This file is packed in a way Drey can't open (method ${entry.method}).`, "unsupported");
  const head = await readRange(bucket, key, entry.offset, entry.offset + 29);
  if (head.length < 30 || head.readUInt32LE(0) !== LOCAL) throw notZip();
  const start = entry.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  if (!entry.compressedSize) return new ReadableStream({ start: (c) => c.close() });
  let body: { transformToWebStream?: () => ReadableStream<Uint8Array>; transformToByteArray: () => Promise<Uint8Array> };
  try {
    const r = await s3(bucket).send(new GetObjectCommand({ Bucket: bucket.name, Key: key, Range: `bytes=${start}-${start + entry.compressedSize - 1}` }));
    body = r.Body;
  } catch (err) {
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  const raw = body.transformToWebStream
    ? Readable.fromWeb(body.transformToWebStream() as import("node:stream/web").ReadableStream)
    : Readable.from([Buffer.from(await body.transformToByteArray())]);
  const done = () => {};
  const out = entry.method === 8 ? pipeline(raw, zlib.createInflateRaw(), capped(entry.size), done) : pipeline(raw, capped(entry.size), done);
  return Readable.toWeb(out) as ReadableStream<Uint8Array>;
}

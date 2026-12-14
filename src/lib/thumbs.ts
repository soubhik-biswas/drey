import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { dataDir, thumbnailsEnabled } from "./config";
import { getDb } from "./db";
import { s3, type BucketRow } from "./s3";
import type { ObjectRow } from "./indexer";
import { presignGet, ARCHIVED } from "./files";
import { hasTool, run } from "./tools";
import { extOf } from "./paths";
import { getSettings } from "./settings";
import { imageMeta, saveMeta, videoMeta } from "./media";
import { withCameraProfile } from "./colour-profile";

const MB = 1024 ** 2;
const SHARP_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp", "avif", "tif", "tiff", "svg", "heic", "heif"]);

export function thumbFile(bucketId: number, name: string) {
  return path.join(dataDir(), "thumbs", String(bucketId), name);
}

function thumbName(o: ObjectRow) {
  return crypto.createHash("sha1").update(`${o.key}\0${o.etag ?? o.last_modified}`).digest("hex") + ".webp";
}

function canPreview(o: ObjectRow, posters: boolean, pdf: boolean): boolean {
  if (o.thumb || ARCHIVED.has(o.storage_class ?? "")) return false;
  if (o.kind === "image") return SHARP_EXTS.has(extOf(o.name)) && o.size <= 40 * MB;
  if (o.kind === "video") return posters;
  if (o.kind === "pdf") return o.size <= 50 * MB && pdf;
  return false;
}

export function needsThumb(o: ObjectRow): boolean {
  return canPreview(o, getSettings().addons.posters && hasTool("ffmpeg"), hasTool("pdftoppm"));
}

// Tells, for a whole list at once, which files still have a preview on its way.
export function previewWaiting(): (o: ObjectRow) => boolean {
  if (!thumbnailsEnabled()) return () => false;
  const posters = getSettings().addons.posters && hasTool("ffmpeg");
  const pdf = hasTool("pdftoppm");
  return (o) => canPreview(o, posters, pdf);
}

const WANTED_FOR = 10 * 60_000;
const wanted: { bucketId: number; prefix: string; at: number }[] = [];

// A folder someone has open gets its previews made before the rest of the storage.
export function wantThumbs(bucketId: number, prefix: string) {
  const i = wanted.findIndex((w) => w.bucketId === bucketId && w.prefix === prefix);
  if (i >= 0) wanted.splice(i, 1);
  wanted.unshift({ bucketId, prefix, at: Date.now() });
  wanted.length = Math.min(wanted.length, 8);
}

async function download(bucket: BucketRow, key: string): Promise<Buffer> {
  const r = await s3(bucket).send(new GetObjectCommand({ Bucket: bucket.name, Key: key }));
  const bytes = await r.Body.transformToByteArray();
  return Buffer.from(bytes);
}

async function toWebp(input: Buffer): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  // Working in sRGB from the start converts 16-bit wide-colour pictures too, which the default path can leave as they are.
  return sharp(input, { failOn: "none", limitInputPixels: 268_402_689 }).pipelineColourspace("srgb").rotate().resize(480, 480, { fit: "inside", withoutEnlargement: true }).webp({ quality: 72 }).toBuffer();
}

export async function makeThumb(bucket: BucketRow, o: ObjectRow): Promise<"ok" | "fail"> {
  const name = thumbName(o);
  const file = thumbFile(bucket.id, name);
  try {
    let source: Buffer;
    if (o.kind === "image") {
      source = await download(bucket, o.key);
      saveMeta(bucket.id, o.key, await imageMeta(source));
      source = await withCameraProfile(source);
    } else if (o.kind === "video") {
      saveMeta(bucket.id, o.key, await videoMeta(bucket, o));
      const url = await presignGet(bucket, o.key, { expiresIn: 600 });
      source = await run("ffmpeg", ["-v", "error", "-ss", "1", "-i", url, "-frames:v", "1", "-vf", "scale=480:-2", "-f", "image2pipe", "-vcodec", "png", "-"], { timeoutMs: 45_000 });
      if (!source.length) {
        source = await run("ffmpeg", ["-v", "error", "-i", url, "-frames:v", "1", "-vf", "scale=480:-2", "-f", "image2pipe", "-vcodec", "png", "-"], { timeoutMs: 45_000 });
      }
    } else {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drey-pdf-"));
      try {
        const pdf = path.join(tmp, "in.pdf");
        fs.writeFileSync(pdf, await download(bucket, o.key));
        await run("pdftoppm", ["-png", "-f", "1", "-l", "1", "-scale-to", "480", "-singlefile", pdf, path.join(tmp, "out")], { timeoutMs: 30_000 });
        source = fs.readFileSync(path.join(tmp, "out.png"));
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    }
    const webp = await toWebp(source);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, webp);
    getDb().prepare("update objects set thumb = ? where bucket_id = ? and key = ?").run(name, bucket.id, o.key);
    return "ok";
  } catch {
    getDb().prepare("update objects set thumb = 'fail' where bucket_id = ? and key = ?").run(bucket.id, o.key);
    return "fail";
  }
}

const HEAD_BYTES = 256 * 1024;
// These formats may keep their EXIF block after the picture data.
const LATE_EXIF = new Set(["heic", "heif", "avif", "png", "webp", "tif", "tiff"]);

export async function metaOnly(bucket: BucketRow, o: ObjectRow) {
  try {
    if (o.kind === "image") {
      const r = await s3(bucket).send(new GetObjectCommand({ Bucket: bucket.name, Key: o.key, Range: `bytes=0-${HEAD_BYTES - 1}` }));
      const head = Buffer.from(await r.Body.transformToByteArray());
      let meta = await imageMeta(head);
      if (meta.lat == null && thumbnailsEnabled() && o.size > head.length && o.size <= 80 * MB && LATE_EXIF.has(extOf(o.name))) meta = await imageMeta(await download(bucket, o.key));
      saveMeta(bucket.id, o.key, meta);
    } else if (o.kind === "video") {
      saveMeta(bucket.id, o.key, await videoMeta(bucket, o));
    }
  } finally {
    getDb().prepare("update objects set meta_state = coalesce(meta_state, 'done') where bucket_id = ? and key = ?").run(bucket.id, o.key);
  }
}

export function pendingMeta(limit: number): ObjectRow[] {
  // With thumbnails off nothing else reads photos, so their details are read here from the start of each file.
  return getDb()
    .prepare(
      "select * from objects where meta_state is null and (thumb is not null or ? = 1) and kind in ('image', 'video') and storage_class not in ('GLACIER', 'DEEP_ARCHIVE') limit ?",
    )
    .all(thumbnailsEnabled() ? 0 : 1, limit) as ObjectRow[];
}

function previewFile(bucketId: number, o: ObjectRow) {
  const name = crypto.createHash("sha1").update(`preview\0${o.key}\0${o.etag ?? o.last_modified}`).digest("hex") + ".webp";
  return path.join(dataDir(), "previews", String(bucketId), name);
}

export function hasThumb(o: Pick<ObjectRow, "thumb">) {
  return !!o.thumb && o.thumb !== "fail" && o.thumb !== "none";
}

export function canResize(o: Pick<ObjectRow, "kind" | "name" | "size" | "storage_class">) {
  return o.kind === "image" && SHARP_EXTS.has(extOf(o.name)) && o.size <= 60 * MB && !ARCHIVED.has(o.storage_class ?? "");
}

export async function previewFor(bucket: BucketRow, o: ObjectRow): Promise<Buffer | null> {
  if (!canResize(o)) return null;
  const file = previewFile(bucket.id, o);
  if (fs.existsSync(file)) return fs.readFileSync(file);
  try {
    const sharp = (await import("sharp")).default;
    const out = await sharp(await withCameraProfile(await download(bucket, o.key)), { failOn: "none", limitInputPixels: 268_402_689 })
      .pipelineColourspace("srgb")
      .rotate()
      .resize(2048, 2048, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, out);
    return out;
  } catch {
    return null;
  }
}

function dirSize(dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? dirSize(p) : fs.statSync(p).size;
  }
  return total;
}

export function thumbnailDiskUse(): number {
  return dirSize(path.join(dataDir(), "thumbs")) + dirSize(path.join(dataDir(), "previews"));
}

export function clearThumbnails() {
  fs.rmSync(path.join(dataDir(), "thumbs"), { recursive: true, force: true });
  fs.rmSync(path.join(dataDir(), "previews"), { recursive: true, force: true });
  getDb().exec("update objects set thumb = null");
}

export function pendingThumbs(limit: number): ObjectRow[] {
  const d = getDb();
  const rows: ObjectRow[] = [];
  for (const w of wanted.filter((x) => x.at > Date.now() - WANTED_FOR)) {
    if (rows.length >= limit * 4) break;
    rows.push(
      ...(d
        .prepare("select * from objects where bucket_id = ? and parent = ? and thumb is null and kind in ('image', 'video', 'pdf') order by name limit ?")
        .all(w.bucketId, w.prefix, limit * 4) as ObjectRow[]),
    );
  }
  const have = new Set(rows.map((r) => `${r.bucket_id}\0${r.key}`));
  for (const r of d.prepare("select * from objects where thumb is null and kind in ('image', 'video', 'pdf') order by last_modified desc limit ?").all(limit * 4) as ObjectRow[]) {
    if (!have.has(`${r.bucket_id}\0${r.key}`)) rows.push(r);
  }
  const out: ObjectRow[] = [];
  for (const r of rows) {
    if (needsThumb(r)) out.push(r);
    else getDb().prepare("update objects set thumb = 'none' where bucket_id = ? and key = ?").run(r.bucket_id, r.key);
    if (out.length >= limit) break;
  }
  return out;
}

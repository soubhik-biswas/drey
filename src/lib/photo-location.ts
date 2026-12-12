import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getDb } from "./db";
import { s3, type BucketRow } from "./s3";
import { ARCHIVED, headObject } from "./files";
import { badRequest, conflict } from "./errors";
import { contentTypeFor, extOf } from "./paths";
import { putChecked, stamp, type By } from "./editors";
import { readExif } from "./exif";
import { lockedUntil } from "./storage-classes";
import { pool } from "./pool";

export const STRIP_EXTS = new Set(["jpg", "jpeg", "png", "webp", "avif", "tif", "tiff"]);
const STRIP_LIMIT = 60 * 1024 ** 2;
const PIXEL_LIMIT = 100_000_000;
export const STRIP_BATCH = 60;

type Kind = "a" | "r" | "s";
const IFD0: Record<number, [string, Kind]> = {
  270: ["ImageDescription", "a"],
  271: ["Make", "a"],
  272: ["Model", "a"],
  305: ["Software", "a"],
  306: ["DateTime", "a"],
  315: ["Artist", "a"],
  33432: ["Copyright", "a"],
};
const IFD2: Record<number, [string, Kind]> = {
  33434: ["ExposureTime", "r"],
  33437: ["FNumber", "r"],
  34850: ["ExposureProgram", "s"],
  34855: ["ISOSpeedRatings", "s"],
  36867: ["DateTimeOriginal", "a"],
  36868: ["DateTimeDigitized", "a"],
  36880: ["OffsetTime", "a"],
  36881: ["OffsetTimeOriginal", "a"],
  36882: ["OffsetTimeDigitized", "a"],
  37380: ["ExposureBiasValue", "r"],
  37383: ["MeteringMode", "s"],
  37385: ["Flash", "s"],
  37386: ["FocalLength", "r"],
  37521: ["SubSecTimeOriginal", "a"],
  41987: ["WhiteBalance", "s"],
  41989: ["FocalLengthIn35mmFilm", "s"],
  42035: ["LensMake", "a"],
  42036: ["LensModel", "a"],
};

function rational(v: number, name: string): string {
  if (name === "ExposureTime" && v > 0 && v < 1) return `1/${Math.round(1 / v)}`;
  return `${Math.round(v * 1000)}/1000`;
}

function pick(block: Record<string, unknown> | undefined, tags: Record<number, [string, Kind]>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, [name, kind]] of Object.entries(tags)) {
    const raw = block?.[id];
    const v = Array.isArray(raw) ? raw[0] : raw;
    if (kind === "a" && typeof v === "string" && v.replace(/\0/g, "").trim()) out[name] = v.replace(/\0/g, "").trim().slice(0, 200);
    else if (kind === "s" && typeof v === "number" && Number.isInteger(v)) out[name] = String(v);
    else if (kind === "r" && typeof v === "number" && Number.isFinite(v)) out[name] = rational(v, name);
  }
  return out;
}

// Keeps the date, camera and exposure details but leaves the GPS block out.
async function keptTags(input: Buffer) {
  try {
    const exifr = (await import("exifr")).default;
    const raw = (await exifr.parse(input, {
      tiff: true,
      exif: true,
      gps: false,
      ifd1: false,
      interop: false,
      xmp: false,
      icc: false,
      iptc: false,
      translateKeys: false,
      translateValues: false,
      reviveValues: false,
      mergeOutput: false,
    })) as { ifd0?: Record<string, unknown>; exif?: Record<string, unknown> } | undefined;
    return { IFD0: pick(raw?.ifd0, IFD0), IFD2: pick(raw?.exif, IFD2) };
  } catch {
    return { IFD0: {}, IFD2: {} };
  }
}

export async function withoutLocation(input: Buffer, ext: string): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const exif = await keptTags(input);
  let img = sharp(input, { failOn: "none", limitInputPixels: PIXEL_LIMIT }).rotate().keepIccProfile().withExif(exif);
  if (ext === "jpg" || ext === "jpeg") img = img.jpeg({ quality: 95, chromaSubsampling: "4:4:4" });
  else if (ext === "png") img = img.png();
  else if (ext === "webp") img = img.webp({ quality: 92 });
  else if (ext === "avif") img = img.avif({ quality: 80 });
  else img = img.tiff();
  const out = await img.toBuffer();
  if ((await readExif(out)).lat != null) throw new Error("The location is still there.");
  return out;
}

type Row = { bucket_id: number; key: string; name: string; kind: string; size: number; storage_class: string | null };

export type StripResult = {
  changed: number;
  remaining: number;
  skipped: { videos: number; format: number; tooBig: number; archived: number; locked: number; failed: number };
  needsVersions: { id: number; name: string; count: number }[];
  next: StripCursor | null;
};

export type StripCursor = { bucket: number; key: string };

export function stripCursor(v: unknown): StripCursor | null {
  if (v == null) return null;
  const c = v as Partial<StripCursor>;
  if (typeof v !== "object" || !Number.isInteger(c.bucket) || typeof c.key !== "string" || c.key.length > 1024) throw badRequest("That isn't a place to carry on from.");
  return { bucket: c.bucket!, key: c.key };
}

const afterCursor = (r: Row, c: StripCursor | null) => !c || r.bucket_id > c.bucket || (r.bucket_id === c.bucket && r.key > c.key);

// Photos that fail stay at the place, so each call carries on after the last one it tried.
export async function removePlaceLocation(placeId: number, by: By, buckets: (id: number) => BucketRow, after: StripCursor | null = null): Promise<StripResult> {
  const rows = getDb()
    .prepare("select bucket_id, key, name, kind, size, storage_class from objects where place_id = ? and kind in ('image', 'video') order by bucket_id, key")
    .all(placeId) as Row[];
  rows.sort((a, b) => a.bucket_id - b.bucket_id || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const skipped = { videos: 0, format: 0, tooBig: 0, archived: 0, locked: 0, failed: 0 };
  const versionsOff = new Map<number, { id: number; name: string; count: number }>();
  const todo: { row: Row; bucket: BucketRow }[] = [];
  for (const r of rows) {
    const bucket = buckets(r.bucket_id);
    if (r.kind === "video") skipped.videos++;
    else if (!STRIP_EXTS.has(extOf(r.name))) skipped.format++;
    else if (r.size > STRIP_LIMIT) skipped.tooBig++;
    else if (ARCHIVED.has(r.storage_class ?? "")) skipped.archived++;
    else if (lockedUntil(r.bucket_id, r.key)) skipped.locked++;
    else if (bucket.versioning !== "Enabled") {
      const v = versionsOff.get(bucket.id) ?? { id: bucket.id, name: bucket.name, count: 0 };
      v.count++;
      versionsOff.set(bucket.id, v);
    } else if (afterCursor(r, after)) todo.push({ row: r, bucket });
  }
  const needsVersions = [...versionsOff.values()];
  if (!todo.length && !after && needsVersions.length) {
    const names = needsVersions.map((v) => v.name).join(", ");
    throw conflict(
      `Turn on “Keep deleted files” for ${names} first. Drey saves each photo again without its location and keeps the original as an earlier version, so nothing is lost.`,
      "versions_off",
      { storage: needsVersions },
    );
  }
  const batch = todo.slice(0, STRIP_BATCH);
  let changed = 0;
  await pool(batch, 3, async ({ row, bucket }) => {
    try {
      const head = await headObject(bucket, row.key);
      if (!head) return void skipped.failed++;
      if (ARCHIVED.has(head.storageClass)) return void skipped.archived++;
      const r = await s3(bucket).send(new GetObjectCommand({ Bucket: bucket.name, Key: row.key }));
      const out = await withoutLocation(Buffer.from(await r.Body.transformToByteArray()), extOf(row.name));
      await putChecked(bucket, row.key, out, head.contentType ?? contentTypeFor(row.key), { ifMatch: head.etag ?? undefined });
      stamp(bucket, row.key, by);
      getDb().prepare("update objects set lat = null, lon = null, place_id = null where bucket_id = ? and key = ?").run(bucket.id, row.key);
      changed++;
    } catch {
      skipped.failed++;
    }
  });
  if (changed) getDb().prepare("update places set members = max(members - ?, 0) where id = ?").run(changed, placeId);
  const remaining = Math.max(todo.length - batch.length, 0);
  const last = batch.at(-1)?.row;
  return { changed, remaining, skipped, needsVersions, next: remaining && last ? { bucket: last.bucket_id, key: last.key } : null };
}

import fs from "node:fs";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getDb, now } from "./db";
import { s3, type BucketRow } from "./s3";
import type { ObjectRow } from "./indexer";
import { extOf } from "./paths";
import { thumbFile } from "./thumbs";
import { thumbnailsEnabled } from "./config";
import { bucketNames, cleanupFile, recoverableBuckets } from "./photo-tools";

const MB = 1024 ** 2;
const DOWNLOAD_LIMIT = 40 * MB;
const DECODE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp", "avif", "tif", "tiff", "heic", "heif"]);
const SIZE = 480;
const PIXEL_LIMIT = 268_402_689;

export const LOOKALIKE_DISTANCE = 5;
export const BLURRY_BELOW = 50;
const CHUNKS = LOOKALIKE_DISTANCE + 1;

export type Traits = { hash: string; sharpness: number };

export async function photoTraits(input: Buffer): Promise<Traits> {
  const sharp = (await import("sharp")).default;
  const grey = () => sharp(input, { failOn: "none", limitInputPixels: PIXEL_LIMIT }).rotate().flatten({ background: "#ffffff" }).greyscale();
  const small = await grey().resize(9, 8, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  const step = small.info.channels;
  let hash = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const i = (y * 9 + x) * step;
      hash = (hash << 1n) | (small.data[i] > small.data[i + step] ? 1n : 0n);
    }
  }
  const big = await grey().resize(SIZE, SIZE, { fit: "inside", withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
  return { hash: hash.toString(16).padStart(16, "0"), sharpness: laplacianVariance(big.data, big.info.width, big.info.height, big.info.channels) };
}

export function laplacianVariance(px: Uint8Array, w: number, h: number, step = 1): number {
  if (w < 3 || h < 3) return 0;
  const row = w * step;
  let sum = 0;
  let sq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * row + x * step;
      const l = px[i - row] + px[i + row] + px[i - step] + px[i + step] - 4 * px[i];
      sum += l;
      sq += l * l;
      n++;
    }
  }
  const mean = sum / n;
  return Math.round((sq / n - mean * mean) * 100) / 100;
}

const THUMB_READY = (t: string | null) => !!t && t !== "fail" && t !== "none";

// With thumbnails off, reading every photo in full would cost the download and decoding that setting avoids.
export function pendingTraits(limit: number): ObjectRow[] {
  if (!thumbnailsEnabled()) return [];
  return getDb()
    .prepare(
      `select o.* from objects o left join photo_traits t on t.bucket_id = o.bucket_id and t.key = o.key
       where o.kind = 'image' and (t.key is null or t.etag is not o.etag) and o.storage_class not in ('GLACIER', 'DEEP_ARCHIVE')
       and o.thumb is not null limit ?`,
    )
    .all(limit) as ObjectRow[];
}

function saveTraits(o: ObjectRow, state: "ok" | "fail" | "skip", t: Traits | null) {
  getDb()
    .prepare(
      `insert into photo_traits (bucket_id, key, etag, hash, sharpness, state, at)
       select ?, ?, ?, ?, ?, ?, ? where exists (select 1 from objects where bucket_id = ? and key = ?)
       on conflict(bucket_id, key) do update set etag = excluded.etag, hash = excluded.hash, sharpness = excluded.sharpness, state = excluded.state, at = excluded.at`,
    )
    .run(o.bucket_id, o.key, o.etag, t?.hash ?? null, t?.sharpness ?? null, state, now(), o.bucket_id, o.key);
}

async function sourceOf(bucket: BucketRow, o: ObjectRow): Promise<Buffer | null> {
  if (THUMB_READY(o.thumb)) {
    const file = thumbFile(o.bucket_id, o.thumb!);
    if (fs.existsSync(file)) return fs.readFileSync(file);
  }
  if (!DECODE_EXTS.has(extOf(o.name)) || o.size > DOWNLOAD_LIMIT || o.size === 0) return null;
  const r = await s3(bucket).send(new GetObjectCommand({ Bucket: bucket.name, Key: o.key }));
  return Buffer.from(await r.Body.transformToByteArray());
}

export async function analysePhoto(bucket: BucketRow, o: ObjectRow): Promise<"ok" | "fail" | "skip"> {
  let source: Buffer | null;
  try {
    source = await sourceOf(bucket, o);
  } catch {
    saveTraits(o, "fail", null);
    return "fail";
  }
  if (!source) {
    saveTraits(o, "skip", null);
    return "skip";
  }
  try {
    saveTraits(o, "ok", await photoTraits(source));
    return "ok";
  } catch {
    saveTraits(o, "fail", null);
    return "fail";
  }
}

export async function analysePending(getBucket: (id: number) => BucketRow, opts: { max?: number; maxMs?: number } = {}): Promise<number> {
  const started = Date.now();
  let done = 0;
  for (const o of pendingTraits(opts.max ?? 32)) {
    await analysePhoto(getBucket(o.bucket_id), o);
    done++;
    if (Date.now() - started > (opts.maxMs ?? 3000)) break;
  }
  return done;
}

function popcount32(v: number): number {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export function hammingDistance(a: string, b: string): number {
  return popcount32((parseInt(a.slice(0, 8), 16) ^ parseInt(b.slice(0, 8), 16)) >>> 0) + popcount32((parseInt(a.slice(8), 16) ^ parseInt(b.slice(8), 16)) >>> 0);
}

type Hashed = { hi: number; lo: number; parts: number[] };

function split(hex: string): Hashed {
  const big = BigInt("0x" + hex);
  const parts: number[] = [];
  let at = 0;
  for (let c = 0; c < CHUNKS; c++) {
    const bits = Math.floor(64 / CHUNKS) + (c < 64 % CHUNKS ? 1 : 0);
    parts.push(Number((big >> BigInt(at)) & ((1n << BigInt(bits)) - 1n)));
    at += bits;
  }
  return { hi: parseInt(hex.slice(0, 8), 16), lo: parseInt(hex.slice(8), 16), parts };
}

// Any two hashes within LOOKALIKE_DISTANCE bits share at least one identical chunk, so only those buckets are compared.
export function groupByHash(hashes: string[], distance = LOOKALIKE_DISTANCE): number[][] {
  const items = hashes.map(split);
  const parent = items.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let c = 0; c < CHUNKS; c++) {
    const buckets = new Map<number, number[]>();
    items.forEach((h, i) => {
      const list = buckets.get(h.parts[c]);
      if (list) list.push(i);
      else buckets.set(h.parts[c], [i]);
    });
    for (const list of buckets.values()) {
      for (let x = 0; x < list.length; x++) {
        for (let y = x + 1; y < list.length; y++) {
          const a = items[list[x]];
          const b = items[list[y]];
          if (popcount32((a.hi ^ b.hi) >>> 0) + popcount32((a.lo ^ b.lo) >>> 0) > distance) continue;
          const ra = find(list[x]);
          const rb = find(list[y]);
          if (ra !== rb) parent[rb] = ra;
        }
      }
    }
  }
  const groups = new Map<number, number[]>();
  items.forEach((_, i) => {
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), i]);
  });
  return [...groups.values()].filter((g) => g.length > 1);
}

// Chains of near matches can join photos that differ a lot, so every photo in a group must be close to the one that is kept.
export function aroundKept<T extends { hash: string }>(sorted: T[], distance = LOOKALIKE_DISTANCE): T[][] {
  const out: T[][] = [];
  for (const r of sorted) {
    const home = out.find((g) => hammingDistance(g[0].hash, r.hash) <= distance);
    if (home) home.push(r);
    else out.push([r]);
  }
  return out.filter((g) => g.length > 1);
}

function bucketFilter(bucketId?: number) {
  return bucketId ? { sql: " and o.bucket_id = ?", args: [bucketId] } : { sql: "", args: [] as number[] };
}

export function unreadPhotos(bucketId?: number): number {
  if (!thumbnailsEnabled()) return 0;
  const b = bucketFilter(bucketId);
  return (
    getDb()
      .prepare(
        `select count(*) as n from objects o left join photo_traits t on t.bucket_id = o.bucket_id and t.key = o.key
         where o.kind = 'image' and (t.key is null or t.etag is not o.etag) and o.storage_class not in ('GLACIER', 'DEEP_ARCHIVE')${b.sql}`,
      )
      .get(...b.args) as { n: number }
  ).n;
}

type TraitRow = ObjectRow & { hash: string; sharpness: number | null };

const MAX_GROUP_FILES = 50;

export function lookAlikes(opts: { bucketId?: number; limit?: number } = {}) {
  const b = bucketFilter(opts.bucketId);
  const d = getDb();
  const rows = d
    .prepare(
      `select o.bucket_id, o.key, o.size, o.etag, t.hash, t.sharpness from objects o join photo_traits t on t.bucket_id = o.bucket_id and t.key = o.key
       where o.kind = 'image' and t.state = 'ok' and t.hash is not null and t.etag is o.etag${b.sql}`,
    )
    .all(...b.args) as Pick<TraitRow, "bucket_id" | "key" | "size" | "etag" | "hash" | "sharpness">[];
  const better = (x: (typeof rows)[number], y: (typeof rows)[number]) => (y.sharpness ?? 0) - (x.sharpness ?? 0) || y.size - x.size;
  const raw = groupByHash(rows.map((r) => r.hash))
    .flatMap((g) => aroundKept(g.map((i) => rows[i]).sort(better)))
    // Groups made only of identical files already show under exact copies.
    .filter((g) => !g.every((r) => r.size === g[0].size && r.etag && r.etag === g[0].etag))
    .map((g) => ({ members: g, bytes: g.slice(1).reduce((s, r) => s + r.size, 0) }))
    .sort((x, y) => y.bytes - x.bytes || y.members.length - x.members.length);
  const limit = Math.min(Math.max(opts.limit ?? 120, 1), 300);
  const names = bucketNames();
  const full = d.prepare("select o.*, t.sharpness from objects o join photo_traits t on t.bucket_id = o.bucket_id and t.key = o.key where o.bucket_id = ? and o.key = ?");
  const groups = raw.slice(0, limit).map((g) => {
    const files = g.members.slice(0, MAX_GROUP_FILES).map((m) => {
      const o = full.get(m.bucket_id, m.key) as TraitRow;
      return { ...cleanupFile(o, names), sharpness: o.sharpness, width: o.width ?? null, height: o.height ?? null };
    });
    return { id: `${files[0].bucketId}:${files[0].key}`, count: g.members.length, bytes: g.bytes, files };
  });
  return {
    groups,
    totalGroups: raw.length,
    extra: raw.reduce((s, g) => s + g.members.length - 1, 0),
    bytes: raw.reduce((s, g) => s + g.bytes, 0),
    unread: unreadPhotos(opts.bucketId),
    readingOff: !thumbnailsEnabled(),
    recoverable: recoverableBuckets(),
  };
}

export function blurryPhotos(opts: { bucketId?: number; limit?: number } = {}) {
  const b = bucketFilter(opts.bucketId);
  const d = getDb();
  const where = `from objects o join photo_traits t on t.bucket_id = o.bucket_id and t.key = o.key
    where o.kind = 'image' and t.state = 'ok' and t.etag is o.etag and t.sharpness is not null and t.sharpness < ?${b.sql}`;
  const limit = Math.min(Math.max(opts.limit ?? 300, 1), 500);
  const rows = d.prepare(`select o.*, t.sharpness ${where} order by t.sharpness asc, o.key limit ?`).all(BLURRY_BELOW, ...b.args, limit) as TraitRow[];
  const sum = d.prepare(`select count(*) as n, coalesce(sum(o.size), 0) as bytes ${where}`).get(BLURRY_BELOW, ...b.args) as { n: number; bytes: number };
  const names = bucketNames();
  return {
    files: rows.map((o) => ({ ...cleanupFile(o, names), sharpness: o.sharpness })),
    total: sum.n,
    bytes: sum.bytes,
    unread: unreadPhotos(opts.bucketId),
    readingOff: !thumbnailsEnabled(),
    recoverable: recoverableBuckets(),
  };
}

const SCREEN_SIZES = [
  [640, 1136], [750, 1334], [828, 1792], [1080, 1920], [1080, 2160], [1080, 2220], [1080, 2280], [1080, 2340], [1080, 2400], [1080, 2408], [1125, 2436],
  [1170, 2532], [1179, 2556], [1206, 2622], [1242, 2208], [1242, 2688], [1284, 2778], [1290, 2796], [1320, 2868], [720, 1280], [720, 1600], [1440, 2560],
  [1440, 2960], [1440, 3040], [1440, 3088], [1440, 3120], [1440, 3200], [1536, 2048], [1620, 2160], [1640, 2360], [1668, 2224], [1668, 2388], [2048, 2732],
  [768, 1366], [900, 1440], [900, 1600], [800, 1280], [864, 1536], [1050, 1680], [1200, 1920], [1600, 2560], [1800, 2880],
  [1824, 2736], [1912, 2940], [1964, 3024], [2234, 3456], [2160, 3840], [1440, 3440], [1080, 2560],
];
const SCREENS = new Set(SCREEN_SIZES.flatMap(([a, b]) => [`${a}x${b}`, `${b}x${a}`]));
const SCREENSHOT_NAME = /(screenshot|screen[ _-]?shot|scrnshot|screencap|screen[ _-]?capture|bildschirmfoto|capture d.[ée]cran|captura de pantalla|schermata|schermafbeelding|zrzut ekranu|snímek obrazovky|スクリーンショット|截屏|屏幕截图)/i;
const SCREENSHOT_FOLDER = /(^|\/)(screenshots?|screen shots|screen captures|bildschirmfotos|captures d.[ée]cran|capturas de pantalla)\//i;

export function isScreenshot(o: Pick<ObjectRow, "name" | "parent" | "width" | "height">): boolean {
  if (SCREENSHOT_NAME.test(o.name) || SCREENSHOT_FOLDER.test(o.parent)) return true;
  const ext = extOf(o.name);
  return (ext === "png" || ext === "webp") && !!o.width && !!o.height && SCREENS.has(`${o.width}x${o.height}`);
}

export function screenshots(opts: { bucketId?: number; limit?: number } = {}) {
  const b = bucketFilter(opts.bucketId);
  const rows = getDb()
    .prepare(
      `select o.* from objects o where o.kind = 'image'
       and (lower(o.name) like '%.png' or lower(o.name) like '%.webp' or lower(o.name) like '%scr%' or lower(o.parent) like '%scr%'
         or o.name like '%bildschirm%' or o.name like '%capture%' or o.name like '%captura%' or o.name like '%schermata%'
         or o.name like '%zrzut%' or o.name like '%snímek%' or o.name like '%スクリーンショット%' or o.name like '%截%' or o.parent like '%capture%' or o.parent like '%captura%')${b.sql}
       order by coalesce(o.taken_at, o.last_modified) asc, o.key`,
    )
    .all(...b.args) as ObjectRow[];
  const found = rows.filter(isScreenshot);
  const limit = Math.min(Math.max(opts.limit ?? 300, 1), 500);
  const names = bucketNames();
  return {
    files: found.slice(0, limit).map((o) => ({ ...cleanupFile(o, names), width: o.width ?? null, height: o.height ?? null })),
    total: found.length,
    bytes: found.reduce((s, o) => s + o.size, 0),
    recoverable: recoverableBuckets(),
  };
}

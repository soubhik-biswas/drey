import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { badRequest, conflict, HttpError, notFound } from "./errors";
import { ARCHIVED, headObject, restoreStateOf, syncObject, type HeadInfo } from "./files";
import { getObjectRow } from "./indexer";
import { contentTypeFor, extOf, keepBothName, kindOf, nameOf, parentOf, validateKey } from "./paths";
import { getDb } from "./db";
import { withCameraProfile } from "./colour-profile";

export const TEXT_EDIT_LIMIT = 2 * 1024 ** 2;
export const IMAGE_EDIT_LIMIT = 60 * 1024 ** 2;
const IMAGE_PIXEL_LIMIT = 100_000_000;
export const IMAGE_EDIT_EXTS = new Set(["jpg", "jpeg", "png", "webp", "avif", "tif", "tiff"]);

export type Eol = "lf" | "crlf";
export type By = { label: string; via: string };

export function isTextFile(name: string, contentType: string | null) {
  return kindOf(name) === "text" || (!!contentType && contentType.startsWith("text/"));
}

async function readable(bucket: BucketRow, key: string): Promise<HeadInfo> {
  const head = await headObject(bucket, key);
  if (!head) throw notFound("This file isn't in your storage any more.");
  const restore = restoreStateOf(head.storageClass, head.restore);
  if (ARCHIVED.has(head.storageClass) && restore !== "restored") throw conflict("This file is resting in Archive. Restore it before editing.", "archived");
  return head;
}

async function getBytes(bucket: BucketRow, key: string): Promise<Buffer> {
  try {
    const r = await s3(bucket).send(new GetObjectCommand({ Bucket: bucket.name, Key: key }));
    return Buffer.from(await r.Body.transformToByteArray());
  } catch (err) {
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
}

export function stamp(bucket: BucketRow, key: string, by: By) {
  getDb().prepare("update objects set uploaded_by = ?, uploaded_via = ? where bucket_id = ? and key = ?").run(by.label, by.via, bucket.id, key);
}

export async function putChecked(bucket: BucketRow, key: string, body: Buffer, contentType: string, cond: { ifMatch?: string; ifNoneMatch?: boolean }) {
  try {
    await s3(bucket).send(
      new PutObjectCommand({
        Bucket: bucket.name,
        Key: key,
        Body: body,
        ContentType: contentType,
        IfMatch: cond.ifMatch ? `"${cond.ifMatch}"` : undefined,
        IfNoneMatch: cond.ifNoneMatch ? "*" : undefined,
      }),
    );
  } catch (err) {
    if ((err as { name?: string }).name === "PreconditionFailed") {
      if (cond.ifNoneMatch) throw conflict("Something with this name was added while you were editing.", "exists");
      throw conflict("This file changed somewhere else while you were editing.", "edit_conflict");
    }
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  const head = await syncObject(bucket, key);
  if (!head) throw new HttpError(502, "Your storage didn't keep the change. Try again.", "s3_error");
  return head;
}

export async function readText(bucket: BucketRow, key: string) {
  const head = await readable(bucket, key);
  if (!isTextFile(nameOf(key), head.contentType)) throw badRequest("Only text, code and Markdown files open in the editor.", "not_text");
  if (head.size > TEXT_EDIT_LIMIT) throw badRequest("This file is bigger than 2 MB, so it only opens as a download.", "too_big");
  const bytes = await getBytes(bucket, key);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw badRequest("This file isn't plain UTF-8 text, so it can't be edited here.", "not_text");
  }
  const bom = text.startsWith("﻿");
  if (bom) text = text.slice(1);
  const eol: Eol = text.includes("\r\n") ? "crlf" : "lf";
  return {
    text: text.replaceAll("\r\n", "\n"),
    etag: head.etag,
    size: head.size,
    lastModified: head.lastModified,
    eol,
    bom,
    versioning: bucket.versioning === "Enabled",
  };
}

export async function writeText(bucket: BucketRow, key: string, opts: { text: string; baseEtag: string; eol: Eol; bom: boolean; force: boolean; by: By }) {
  validateKey(key);
  const head = await readable(bucket, key);
  if (!isTextFile(nameOf(key), head.contentType)) throw badRequest("Only text, code and Markdown files open in the editor.", "not_text");
  if (!opts.force && head.etag !== opts.baseEtag) {
    throw conflict("This file changed somewhere else since you opened it.", "edit_conflict", { etag: head.etag, lastModified: head.lastModified });
  }
  const saved = await putChecked(bucket, key, textBytes(opts), head.contentType ?? contentTypeFor(key), { ifMatch: head.etag ?? undefined });
  stamp(bucket, key, opts.by);
  return { etag: saved.etag, size: saved.size, lastModified: saved.lastModified, versionId: saved.versionId };
}

function textBytes(opts: { text: string; eol: Eol; bom: boolean }): Buffer {
  let text = opts.text.replaceAll("\r\n", "\n");
  if (opts.eol === "crlf") text = text.replaceAll("\n", "\r\n");
  const body = Buffer.from((opts.bom ? "﻿" : "") + text, "utf8");
  if (body.length > TEXT_EDIT_LIMIT) throw badRequest("Files edited here can be up to 2 MB. Download it to edit something bigger.", "too_big");
  return body;
}

// The edited text goes into a new file beside the original, which is never written to.
export async function writeTextCopy(bucket: BucketRow, key: string, opts: { text: string; eol: Eol; bom: boolean; by: By; mayCreate: (key: string) => void }) {
  validateKey(key);
  const head = await readable(bucket, key);
  if (!isTextFile(nameOf(key), head.contentType)) throw badRequest("Only text, code and Markdown files open in the editor.", "not_text");
  const body = textBytes(opts);
  const parent = parentOf(key);
  const tried = new Set<string>();
  for (let attempt = 0; ; attempt++) {
    const name = keepBothName(nameOf(key), (candidate) => tried.has(candidate) || !!getObjectRow(bucket.id, parent + candidate));
    const target = validateKey(parent + name);
    opts.mayCreate(target);
    try {
      const saved = await putChecked(bucket, target, body, head.contentType ?? contentTypeFor(key), { ifNoneMatch: true });
      stamp(bucket, target, opts.by);
      return { key: target, name, size: saved.size, etag: saved.etag, lastModified: saved.lastModified };
    } catch (err) {
      if (!(err instanceof HttpError && err.code === "exists") || attempt >= 4) throw err;
      tried.add(name);
    }
  }
}

export type ImageEdit = {
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  crop: { x: number; y: number; w: number; h: number } | null;
  adjust: { brightness: number; contrast: number; warmth: number };
};

const clampNum = (v: unknown, lo: number, hi: number, fallback = 0) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

export function parseImageEdit(body: Record<string, unknown>): ImageEdit {
  const rotate = Number(body.rotate ?? 0);
  if (![0, 90, 180, 270].includes(rotate)) throw badRequest("Rotate in steps of 90 degrees.");
  let crop: ImageEdit["crop"] = null;
  if (body.crop && typeof body.crop === "object") {
    const c = body.crop as Record<string, unknown>;
    const x = clampNum(c.x, 0, 1);
    const y = clampNum(c.y, 0, 1);
    const w = clampNum(c.w, 0, 1 - x);
    const h = clampNum(c.h, 0, 1 - y);
    if (w <= 0 || h <= 0) throw badRequest("The crop area is empty.");
    if (x > 0 || y > 0 || w < 1 || h < 1) crop = { x, y, w, h };
  }
  const a = (body.adjust && typeof body.adjust === "object" ? body.adjust : {}) as Record<string, unknown>;
  return {
    rotate: rotate as ImageEdit["rotate"],
    flipH: body.flipH === true,
    flipV: body.flipV === true,
    crop,
    adjust: {
      brightness: Math.round(clampNum(a.brightness, -100, 100)),
      contrast: Math.round(clampNum(a.contrast, -100, 100)),
      warmth: Math.round(clampNum(a.warmth, -100, 100)),
    },
  };
}

export function isNoOp(e: ImageEdit) {
  return !e.rotate && !e.flipH && !e.flipV && !e.crop && !e.adjust.brightness && !e.adjust.contrast && !e.adjust.warmth;
}

export function imageEditable(name: string, size: number, storageClass: string | null) {
  if (!IMAGE_EDIT_EXTS.has(extOf(name))) return "Drey can edit JPEG, PNG, WebP, AVIF and TIFF pictures.";
  if (size > IMAGE_EDIT_LIMIT) return "Pictures over 60 MB can't be edited here.";
  if (ARCHIVED.has(storageClass ?? "")) return "This picture is resting in Archive. Restore it before editing.";
  return null;
}

type Raw = { data: Buffer; info: { width: number; height: number; channels: 1 | 2 | 3 | 4 } };

export const MAX_RENDERS = 2;
let rendering = 0;

export async function renderEdit(input: Buffer, ext: string, e: ImageEdit): Promise<Buffer> {
  if (rendering >= MAX_RENDERS) throw new HttpError(429, "Drey is busy saving other pictures. Try again in a moment.", "busy");
  rendering++;
  try {
    return await render(input, ext, e);
  } finally {
    rendering--;
  }
}

async function render(input: Buffer, ext: string, e: ImageEdit): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const opts = { failOn: "none" as const, limitInputPixels: IMAGE_PIXEL_LIMIT };
  const step = async (src: Raw | Buffer, fn: (img: import("sharp").Sharp) => import("sharp").Sharp): Promise<Raw> => {
    const img = Buffer.isBuffer(src) ? sharp(src, opts) : sharp(src.data, { raw: src.info, ...opts });
    return (await fn(img).raw().toBuffer({ resolveWithObject: true })) as Raw;
  };
  let raw: Raw;
  try {
    raw = await step(await withCameraProfile(input), (img) => img.pipelineColourspace("srgb").rotate().toColourspace("srgb"));
  } catch {
    throw badRequest("This picture couldn't be read. It may be damaged.", "bad_image");
  }
  if (e.rotate) raw = await step(raw, (img) => img.rotate(e.rotate));
  if (e.flipH) raw = await step(raw, (img) => img.flop());
  if (e.flipV) raw = await step(raw, (img) => img.flip());
  const { width, height, channels } = raw.info;
  let img = sharp(raw.data, { raw: raw.info, ...opts });
  if (e.crop) {
    const left = Math.min(width - 1, Math.round(e.crop.x * width));
    const top = Math.min(height - 1, Math.round(e.crop.y * height));
    img = img.extract({
      left,
      top,
      width: Math.max(1, Math.min(width - left, Math.round(e.crop.w * width))),
      height: Math.max(1, Math.min(height - top, Math.round(e.crop.h * height))),
    });
  }
  const { brightness, contrast, warmth } = e.adjust;
  if (brightness || contrast) {
    const b = 1 + brightness / 200;
    const c = 1 + contrast / 200;
    const colour = channels >= 3 ? 3 : 1;
    const alpha = channels - colour;
    img = img.linear([...Array(colour).fill(b * c), ...Array(alpha).fill(1)], [...Array(colour).fill(127.5 * (1 - c)), ...Array(alpha).fill(0)]);
  }
  if (warmth && channels >= 3) {
    const k = warmth / 400;
    img = img.recomb([
      [1 + k, 0, 0],
      [0, 1, 0],
      [0, 0, 1 - k],
    ]);
  }
  switch (ext) {
    case "jpg":
    case "jpeg":
      return img.jpeg({ quality: 92, mozjpeg: true }).toBuffer();
    case "png":
      return img.png().toBuffer();
    case "webp":
      return img.webp({ quality: 90 }).toBuffer();
    case "avif":
      return img.avif({ quality: 70 }).toBuffer();
    default:
      return img.tiff().toBuffer();
  }
}

export function editedName(name: string, taken: (candidate: string) => boolean): string {
  const ext = extOf(name);
  const base = ext ? name.slice(0, -(ext.length + 1)) : name;
  for (let i = 1; i < 1000; i++) {
    const label = i === 1 ? "edited" : `edited ${i}`;
    const candidate = ext ? `${base} (${label}).${ext}` : `${base} (${label})`;
    if (!taken(candidate)) return candidate;
  }
  throw badRequest("Too many edited copies with this name.");
}

export async function imageInfo(bucket: BucketRow, key: string, copy: boolean) {
  const head = await headObject(bucket, key);
  if (!head) throw notFound("This file isn't in your storage any more.");
  return { etag: head.etag, versioning: bucket.versioning === "Enabled", copy, reason: imageEditable(nameOf(key), head.size, head.storageClass) };
}

export async function saveImage(bucket: BucketRow, key: string, edit: ImageEdit, opts: { mode: "copy" | "replace"; baseEtag: string | null; by: By; mayCreate: (key: string) => void }) {
  validateKey(key);
  if (isNoOp(edit)) throw badRequest("Make a change before saving.", "no_change");
  const head = await readable(bucket, key);
  const reason = imageEditable(nameOf(key), head.size, head.storageClass);
  if (reason) throw badRequest(reason, "not_editable");
  if (opts.mode === "replace" && opts.baseEtag && head.etag !== opts.baseEtag) {
    throw conflict("This picture changed somewhere else since you opened it.", "edit_conflict", { etag: head.etag });
  }
  const ext = extOf(key);
  const out = await renderEdit(await getBytes(bucket, key), ext, edit);
  const type = head.contentType ?? contentTypeFor(key);
  if (opts.mode === "replace") {
    const saved = await putChecked(bucket, key, out, type, { ifMatch: head.etag ?? undefined });
    stamp(bucket, key, opts.by);
    return { key, size: saved.size, etag: saved.etag, replaced: true };
  }
  const parent = parentOf(key);
  const tried = new Set<string>();
  for (let attempt = 0; ; attempt++) {
    const name = editedName(nameOf(key), (candidate) => tried.has(candidate) || !!getObjectRow(bucket.id, parent + candidate));
    const target = validateKey(parent + name);
    opts.mayCreate(target);
    try {
      const saved = await putChecked(bucket, target, out, type, { ifNoneMatch: true });
      stamp(bucket, target, opts.by);
      return { key: target, size: saved.size, etag: saved.etag, replaced: false };
    } catch (err) {
      if (!(err instanceof HttpError && err.code === "exists") || attempt >= 4) throw err;
      tried.add(name);
    }
  }
}

/// <reference lib="webworker" />
import exifr from "exifr";
import { parseExifDate } from "@/lib/organise/facts";
import { HASH_SIDE, SHARP_SIDE, brightnessOf, perceptualHash, sharpness, toGray, toneOfPixels } from "@/lib/organise/vision";
import type { Tone } from "@/lib/organise/types";

export type FactsRequest = { token: number; id: string; file: File; exif: boolean; pixels: boolean; thumb: boolean; hash: boolean };
export type FactsReply = {
  token: number;
  id: string;
  taken?: number;
  camera?: string;
  hasLocation?: boolean;
  width?: number;
  height?: number;
  tone?: Tone;
  look?: { hash: string; brightness: number; sharpness: number };
  thumb?: ImageBitmap;
  hash?: string;
};

const MB = 1024 * 1024;
const THUMB = 96;

function camera(make: unknown, model: unknown): string | undefined {
  const mk = typeof make === "string" ? make.trim() : "";
  const md = typeof model === "string" ? model.trim() : "";
  if (!md) return mk || undefined;
  return mk && !md.toLowerCase().startsWith(mk.toLowerCase().split(" ")[0]) ? `${mk} ${md}` : md;
}

async function readExif(file: File, out: FactsReply) {
  try {
    const t = (await exifr.parse(file, {
      tiff: true,
      exif: true,
      gps: true,
      ifd1: false,
      interop: false,
      xmp: false,
      icc: false,
      iptc: false,
      jfif: false,
      ihdr: true,
      mergeOutput: true,
    })) as Record<string, unknown> | undefined;
    if (!t) return;
    out.taken = parseExifDate(t.DateTimeOriginal) ?? parseExifDate(t.CreateDate);
    out.camera = camera(t.Make, t.Model);
    const lat = t.latitude;
    const lon = t.longitude;
    out.hasLocation = typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0);
    const w = Number(t.ExifImageWidth ?? t.ImageWidth ?? 0);
    const h = Number(t.ExifImageHeight ?? t.ImageHeight ?? t.ImageLength ?? 0);
    if (w > 0 && h > 0) {
      const turned = [5, 6, 7, 8].includes(Number(t.Orientation));
      out.width = turned ? h : w;
      out.height = turned ? w : h;
    }
  } catch {
    // Unreadable or missing EXIF: the file's own change date is used instead.
  }
}

async function decode(file: File): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(file);
  } catch {
    try {
      const embedded = await exifr.thumbnail(file);
      return embedded ? await createImageBitmap(new Blob([embedded as BlobPart])) : null;
    } catch {
      return null;
    }
  }
}

function readPixels(bmp: ImageBitmap, out: FactsReply, wantThumb: boolean) {
  out.width ??= bmp.width;
  out.height ??= bmp.height;
  const scale = Math.min(1, SHARP_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(3, Math.round(bmp.width * scale));
  const h = Math.max(3, Math.round(bmp.height * scale));
  const work = new OffscreenCanvas(w, h);
  const g = work.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, w, h);
  const rgba = g.getImageData(0, 0, w, h).data;
  const gray = toGray(rgba, w, h);
  out.tone = toneOfPixels(rgba);
  const tiny = new OffscreenCanvas(HASH_SIDE, HASH_SIDE);
  const t = tiny.getContext("2d", { willReadFrequently: true })!;
  t.imageSmoothingQuality = "high";
  t.drawImage(bmp, 0, 0, HASH_SIDE, HASH_SIDE);
  const hashGray = toGray(t.getImageData(0, 0, HASH_SIDE, HASH_SIDE).data, HASH_SIDE, HASH_SIDE);
  out.look = { hash: perceptualHash(hashGray, HASH_SIDE, HASH_SIDE), brightness: brightnessOf(gray), sharpness: sharpness(gray, w, h) };
  if (wantThumb) {
    const side = Math.min(bmp.width, bmp.height);
    const c = new OffscreenCanvas(THUMB, THUMB);
    c.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, THUMB, THUMB);
    out.thumb = c.transferToImageBitmap();
  }
}

async function digest(file: File): Promise<string> {
  let data: Uint8Array;
  if (file.size <= 64 * MB) data = new Uint8Array(await file.arrayBuffer());
  else {
    const at = [0, Math.floor(file.size / 2) - 2 * MB, file.size - 4 * MB];
    const parts = await Promise.all(at.map((s) => file.slice(s, s + 4 * MB).arrayBuffer()));
    data = new Uint8Array(12 * MB);
    parts.forEach((p, i) => data.set(new Uint8Array(p), i * 4 * MB));
  }
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource));
  return Array.from(h, (x) => x.toString(16).padStart(2, "0")).join("");
}

const attempt = async (step: () => Promise<void>) => {
  try {
    await step();
  } catch {
    // Facts are best effort; one unreadable part must not hide the others.
  }
};

self.onmessage = async (ev: MessageEvent<FactsRequest>) => {
  const req = ev.data;
  const out: FactsReply = { token: req.token, id: req.id };
  if (req.exif) await attempt(() => readExif(req.file, out));
  if (req.pixels || req.thumb)
    await attempt(async () => {
      const bmp = await decode(req.file);
      if (!bmp) return;
      readPixels(bmp, out, req.thumb);
      bmp.close();
    });
  if (req.hash)
    await attempt(async () => {
      out.hash = await digest(req.file);
    });
  (self as unknown as Worker).postMessage(out, out.thumb ? [out.thumb] : []);
};

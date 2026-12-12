import { shutterLabel, tidyCamera } from "./camera-name";

export type Exif = { takenAt: number | null; make: string | null; model: string | null; lat: number | null; lon: number | null };

export type PhotoTags = Exif & { focal35: number | null; fNumber: number | null; exposure: number | null; iso: number | null; width: number | null; height: number | null };

const EMPTY: PhotoTags = { takenAt: null, make: null, model: null, lat: null, lon: null, focal35: null, fNumber: null, exposure: null, iso: null, width: null, height: null };

// Camera times carry no zone, so the wall clock is kept as if it were UTC and nothing can shift it.
export function exifDate(v: unknown): number | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return wall(v.getFullYear(), v.getMonth() + 1, v.getDate(), v.getHours(), v.getMinutes(), v.getSeconds());
  if (typeof v === "string") {
    const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(v);
    if (m) return wall(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6]);
  }
  return null;
}

function wall(y: number, mo: number, d: number, h: number, mi: number, s: number): number | null {
  if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return Date.UTC(y, mo - 1, d, h, mi, s);
}

function text(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\0/g, "").trim();
  return t ? t.slice(0, 120) : null;
}

function positive(v: unknown): number | null {
  const n = Array.isArray(v) ? Number(v[0]) : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function validCoords(lat: unknown, lon: unknown): lat is number {
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;
  // Cameras without a fix often write 0,0.
  return !(lat === 0 && lon === 0);
}

export async function readPhotoTags(buffer: Buffer | Uint8Array): Promise<PhotoTags> {
  try {
    const exifr = (await import("exifr")).default;
    const tags = (await exifr.parse(buffer, {
      tiff: true,
      exif: true,
      gps: true,
      ifd1: false,
      interop: false,
      xmp: false,
      icc: false,
      iptc: false,
      jfif: false,
      ihdr: false,
      mergeOutput: true,
    })) as Record<string, unknown> | undefined;
    if (!tags) return { ...EMPTY };
    const lat = tags.latitude;
    const lon = tags.longitude;
    const located = validCoords(lat, lon);
    const width = positive(tags.ExifImageWidth);
    const height = positive(tags.ExifImageHeight);
    return {
      takenAt: exifDate(tags.DateTimeOriginal) ?? exifDate(tags.CreateDate),
      make: text(tags.Make),
      model: text(tags.Model),
      lat: located ? (lat as number) : null,
      lon: located ? (lon as number) : null,
      focal35: positive(tags.FocalLengthIn35mmFormat),
      fNumber: positive(tags.FNumber),
      exposure: positive(tags.ExposureTime),
      iso: positive(tags.ISO),
      width: width && height ? width : null,
      height: width && height ? height : null,
    };
  } catch {
    return { ...EMPTY };
  }
}

export async function readExif(buffer: Buffer | Uint8Array): Promise<Exif> {
  const t = await readPhotoTags(buffer);
  return { takenAt: t.takenAt, make: t.make, model: t.model, lat: t.lat, lon: t.lon };
}

export function cameraLabel(t: Pick<PhotoTags, "make" | "model" | "focal35" | "fNumber" | "iso"> & { exposure?: number | null }): string | null {
  const make = t.make ?? "";
  const model = t.model ?? "";
  const joined = [make, model].filter(Boolean).join(" ").trim();
  const camera = make && model.startsWith(make) ? model : tidyCamera(joined);
  const lens = [t.focal35 ? `${t.focal35} mm` : null, t.fNumber ? `f/${t.fNumber}` : null, t.exposure ? shutterLabel(t.exposure) : null, t.iso ? `ISO ${t.iso}` : null].filter(Boolean).join(" · ");
  return [camera, lens].filter(Boolean).join(" · ") || null;
}

// Phones write ISO 6709 strings such as "+22.5726+088.3639+010.000/" into video metadata.
export function parseIso6709(v: unknown): { lat: number; lon: number } | null {
  if (typeof v !== "string") return null;
  const m = /^\s*([+-]\d{1,2}(?:\.\d+)?)([+-]\d{1,3}(?:\.\d+)?)/.exec(v);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return validCoords(lat, lon) ? { lat, lon } : null;
}

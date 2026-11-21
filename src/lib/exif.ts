export type Exif = { takenAt: number | null; make: string | null; model: string | null; lat: number | null; lon: number | null };

const EMPTY: Exif = { takenAt: null, make: null, model: null, lat: null, lon: null };

function exifDate(v: unknown): number | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.getTime();
  if (typeof v === "string") {
    const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(v);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
  }
  return null;
}

function text(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\0/g, "").trim();
  return t ? t.slice(0, 120) : null;
}

export function validCoords(lat: unknown, lon: unknown): lat is number {
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;
  // Cameras without a fix often write 0,0.
  return !(lat === 0 && lon === 0);
}

export async function readExif(buffer: Buffer | Uint8Array): Promise<Exif> {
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
    return {
      takenAt: exifDate(tags.DateTimeOriginal) ?? exifDate(tags.CreateDate),
      make: text(tags.Make),
      model: text(tags.Model),
      lat: located ? (lat as number) : null,
      lon: located ? (lon as number) : null,
    };
  } catch {
    return { ...EMPTY };
  }
}

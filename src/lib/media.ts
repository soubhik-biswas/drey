import { getDb } from "./db";
import type { ObjectRow } from "./indexer";
import type { BucketRow } from "./s3";
import { presignGet } from "./files";
import { hasTool, run } from "./tools";
import { cameraLabel, parseIso6709, readPhotoTags } from "./exif";
import { setLocation } from "./places";

export type MediaMeta = { takenAt?: number | null; width?: number | null; height?: number | null; camera?: string | null; duration?: number | null; info?: string | null; lat?: number | null; lon?: number | null };

export function saveMeta(bucketId: number, key: string, m: MediaMeta) {
  getDb()
    .prepare(
      `update objects set taken_at = coalesce(?, taken_at), width = coalesce(?, width), height = coalesce(?, height), camera = coalesce(?, camera),
       duration = coalesce(?, duration), media_info = coalesce(?, media_info), meta_state = 'ok' where bucket_id = ? and key = ?`,
    )
    .run(m.takenAt ?? null, m.width ?? null, m.height ?? null, m.camera ?? null, m.duration ?? null, m.info ?? null, bucketId, key);
  if (m.lat != null && m.lon != null) setLocation(bucketId, key, m.lat, m.lon);
}

export async function imageMeta(bytes: Buffer): Promise<MediaMeta> {
  const tags = await readPhotoTags(bytes);
  const out: MediaMeta = { takenAt: tags.takenAt, camera: cameraLabel(tags), width: tags.width, height: tags.height, lat: tags.lat, lon: tags.lon };
  try {
    const sharp = (await import("sharp")).default;
    const m = await sharp(bytes, { failOn: "none" }).metadata();
    if (m.width && m.height) {
      const rotated = (m.orientation ?? 1) >= 5;
      out.width = rotated ? m.height : m.width;
      out.height = rotated ? m.width : m.height;
    }
  } catch {}
  return out;
}

export async function videoMeta(bucket: BucketRow, o: ObjectRow): Promise<MediaMeta> {
  if (!hasTool("ffprobe")) return {};
  const url = await presignGet(bucket, o.key, { expiresIn: 600 });
  try {
    const raw = await run("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", url], { timeoutMs: 30_000, maxBytes: 4 * 1024 ** 2 });
    const j = JSON.parse(raw.toString("utf8")) as {
      format?: { duration?: string; format_long_name?: string; tags?: Record<string, string> };
      streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number; avg_frame_rate?: string; tags?: Record<string, string> }[];
    };
    const v = j.streams?.find((s) => s.codec_type === "video");
    const a = j.streams?.find((s) => s.codec_type === "audio");
    const [num, den] = (v?.avg_frame_rate ?? "0/1").split("/").map(Number);
    const fps = den ? Math.round(num / den) : null;
    const created = j.format?.tags?.creation_time ?? v?.tags?.creation_time;
    const ft = j.format?.tags ?? {};
    const where = parseIso6709(ft["com.apple.quicktime.location.ISO6709"] ?? ft.location ?? ft["location-eng"] ?? v?.tags?.location);
    const container = (j.format?.format_long_name ?? "").split("/")[0].replace("QuickTime", "MOV").trim();
    return {
      duration: j.format?.duration ? Number(j.format.duration) : null,
      width: v?.width ?? null,
      height: v?.height ?? null,
      takenAt: created ? new Date(created).getTime() || null : null,
      lat: where?.lat ?? null,
      lon: where?.lon ?? null,
      info: [container, v ? `${(v.codec_name ?? "").toUpperCase()} ${v.height ?? ""}p${fps ? ` ${fps} fps` : ""}`.trim() : null, a?.codec_name?.toUpperCase()].filter(Boolean).join(" · ") || null,
    };
  } catch {
    return {};
  }
}

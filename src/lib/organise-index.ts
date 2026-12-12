import { getDb } from "./db";
import { rangeEnd } from "./indexer";
import { BLURRY_BELOW } from "./photo-traits";

// Facts the organiser needs, read straight from the index so cloud files are never downloaded to be sorted.
export type IndexedFile = {
  key: string;
  size: number;
  modified: number;
  taken: number | null;
  camera: string | null;
  width: number | null;
  height: number | null;
  duration: number | null;
  located: boolean;
  etag: string | null;
  look: string | null;
  blurry: boolean | null;
};

export const ORGANISE_LIMIT = 200_000;

// Look-alike hashes and sharpness come from the photo analysis Drey already runs, only while they match the current file.
const COLUMNS = `select o.key, o.size, o.last_modified, o.taken_at, o.camera, o.width, o.height, o.duration, o.lat, o.etag, t.hash as look, t.sharpness
  from objects o left join photo_traits t on t.bucket_id = o.bucket_id and t.key = o.key and t.state = 'ok' and t.etag is o.etag`;

export function organiseFacts(bucketId: number, prefix: string, recursive: boolean): { files: IndexedFile[]; folders: string[]; truncated: boolean } {
  const d = getDb();
  const rows = (
    recursive
      ? d.prepare(`${COLUMNS} where o.bucket_id = ? and o.key >= ? and o.key < ? order by o.key limit ?`).all(bucketId, prefix, rangeEnd(prefix), ORGANISE_LIMIT + 1)
      : d.prepare(`${COLUMNS} where o.bucket_id = ? and o.parent = ? order by o.key limit ?`).all(bucketId, prefix, ORGANISE_LIMIT + 1)
  ) as { key: string; size: number; last_modified: number; taken_at: number | null; camera: string | null; width: number | null; height: number | null; duration: number | null; lat: number | null; etag: string | null; look: string | null; sharpness: number | null }[];
  const folders = (
    recursive
      ? d.prepare("select prefix from folders where bucket_id = ? and prefix >= ? and prefix < ? and prefix != ? order by prefix").all(bucketId, prefix, rangeEnd(prefix), prefix)
      : d.prepare("select prefix from folders where bucket_id = ? and parent = ? order by prefix").all(bucketId, prefix)
  ) as { prefix: string }[];
  const truncated = rows.length > ORGANISE_LIMIT;
  return {
    files: rows.slice(0, ORGANISE_LIMIT).filter((r) => !r.key.endsWith("/")).map((r) => ({
      key: r.key,
      size: r.size,
      modified: r.last_modified,
      taken: r.taken_at,
      camera: r.camera,
      width: r.width,
      height: r.height,
      duration: r.duration,
      located: r.lat !== null,
      etag: r.etag,
      look: r.look,
      blurry: r.sharpness === null ? null : r.sharpness < BLURRY_BELOW,
    })),
    folders: folders.map((f) => f.prefix),
    truncated,
  };
}

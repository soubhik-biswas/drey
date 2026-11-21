import { getDb } from "./db";
import { badRequest } from "./errors";
import type { ObjectRow } from "./indexer";
import { bucketNames, cleanupFile, recoverableBuckets } from "./photo-tools";

const MB = 1024 ** 2;
export const BIG_VIDEO_SIZES = [50, 100, 250, 500, 1024, 2048].map((mb) => mb * MB);
export const BIG_VIDEO_DEFAULT = 250 * MB;

export function bigVideos(opts: { min: number; bucketId?: number; limit?: number }) {
  if (!Number.isInteger(opts.min) || opts.min < MB) throw badRequest("Pick a size of at least 1 MB.");
  if (opts.min > 1024 * 1024 * MB) throw badRequest("Pick a smaller size.");
  const d = getDb();
  const bucketSql = opts.bucketId ? " and bucket_id = ?" : "";
  const bucketArgs = opts.bucketId ? [opts.bucketId] : [];
  const limit = Math.min(Math.max(opts.limit ?? 300, 1), 500);
  const rows = d
    .prepare(`select * from objects where kind = 'video' and size >= ?${bucketSql} order by size desc, key limit ?`)
    .all(opts.min, ...bucketArgs, limit) as ObjectRow[];
  const sum = d
    .prepare(`select count(*) as n, coalesce(sum(size), 0) as bytes from objects where kind = 'video' and size >= ?${bucketSql}`)
    .get(opts.min, ...bucketArgs) as { n: number; bytes: number };
  const names = bucketNames();
  return {
    min: opts.min,
    files: rows.map((o) => ({ ...cleanupFile(o, names), duration: typeof o.duration === "number" && o.duration > 0 ? o.duration : null })),
    total: sum.n,
    bytes: sum.bytes,
    recoverable: recoverableBuckets(),
  };
}

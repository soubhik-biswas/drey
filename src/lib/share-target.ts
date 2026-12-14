import { getBucket } from "./buckets";
import { HttpError, notFound } from "./errors";
import { folderExists, getObjectRow, refreshPrefix } from "./indexer";
import { parentOf } from "./paths";
import { s3ErrorMessage, type BucketRow } from "./s3";

export const FOLDER_GONE = "Drey can't find that folder in your storage. It may have been renamed, moved or deleted.";
export const FILE_GONE = "Drey can't find that file in your storage. It may have been renamed, moved or deleted.";
export const FILES_GONE = "One of these files can't be found in your storage any more.";

const LOOKS_LIKE_FILE = /\.[a-z0-9]{1,5}$/i;

async function lookIn(bucket: BucketRow, prefix: string) {
  try {
    await refreshPrefix(bucket, prefix, { force: true });
  } catch (err) {
    throw new HttpError(502, `Drey couldn't reach your storage to look for it. ${s3ErrorMessage(err)} Try again.`, "storage_unreachable");
  }
}

// Folders end with a slash in Drey's records; a path typed without one may still be a folder.
export async function findTarget(bucketId: number, raw: string, opts: { folderOnly?: boolean } = {}): Promise<string> {
  const path = raw.trim().replace(/^\/+/, "");
  if (!path) return "";
  const bucket = getBucket(bucketId);
  const folder = path.endsWith("/") ? path : path + "/";
  const mayBeFile = !path.endsWith("/") && !opts.folderOnly;
  const known = () => (mayBeFile && getObjectRow(bucket.id, path) ? path : folderExists(bucket.id, folder) ? folder : null);
  let hit = known();
  if (hit !== null) return hit;
  // One look at the folder above finds a file and a folder of that name alike.
  await lookIn(bucket, mayBeFile ? parentOf(path) : folder);
  hit = known();
  if (hit !== null) return hit;
  if (mayBeFile) {
    await lookIn(bucket, folder);
    if (folderExists(bucket.id, folder)) return folder;
  }
  throw notFound(mayBeFile && LOOKS_LIKE_FILE.test(path) ? FILE_GONE : FOLDER_GONE);
}

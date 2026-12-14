import { getBucket } from "./buckets";
import { badRequest, HttpError, notFound } from "./errors";
import { syncObject } from "./files";
import { folderExists, getObjectRow, refreshPrefix } from "./indexer";
import { validateKey } from "./paths";
import { s3ErrorMessage, type BucketRow } from "./s3";

export const FOLDER_GONE = "Drey can't find that folder in your storage. It may have been renamed, moved or deleted.";
export const FILE_GONE = "Drey can't find that file in your storage. It may have been renamed, moved or deleted.";
export const FILES_GONE = "One of these files can't be found in your storage any more.";
export const NO_FOLDER = "Choose a folder first.";
export const NO_TARGET = "Choose a folder or a file first.";

const LOOKS_LIKE_FILE = /\.[a-z0-9]{1,5}$/i;

const unreachable = (err: unknown) =>
  new HttpError(502, `Drey couldn't reach your storage to look for it. ${err instanceof HttpError ? err.message : s3ErrorMessage(err)} Try again.`, "storage_unreachable");

async function look<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    throw unreachable(err);
  }
}

// Folders end with a slash in Drey's records; a path typed without one may still be a folder.
async function find(bucket: BucketRow, path: string, folderOnly: boolean): Promise<string | null> {
  const folder = path.endsWith("/") ? path : path + "/";
  validateKey(folder);
  const mayBeFile = !path.endsWith("/") && !folderOnly;
  if (mayBeFile && getObjectRow(bucket.id, path)) return path;
  if (folderExists(bucket.id, folder)) return folder;
  // One file is asked for by name, so a miss never reads the whole folder around it.
  if (mayBeFile && (await look(() => syncObject(bucket, path)))) return path;
  await look(() => refreshPrefix(bucket, folder, { force: true }));
  return folderExists(bucket.id, folder) ? folder : null;
}

export async function findTarget(bucketId: number, raw: string, opts: { folderOnly?: boolean } = {}): Promise<string> {
  const exact = raw.replace(/^\/+/, "");
  if (!exact) return "";
  const folderOnly = !!opts.folderOnly;
  const bucket = getBucket(bucketId);
  // A name can really end in a space, so the path as given is tried before the tidied one.
  const asGiven = await find(bucket, exact, folderOnly);
  if (asGiven !== null) return asGiven;
  const tidy = exact.trim().replace(/^\/+/, "");
  if (!tidy) throw badRequest(folderOnly ? NO_FOLDER : NO_TARGET);
  const hit = tidy === exact ? null : await find(bucket, tidy, folderOnly);
  if (hit !== null) return hit;
  throw notFound(!folderOnly && !tidy.endsWith("/") && LOOKS_LIKE_FILE.test(tidy) ? FILE_GONE : FOLDER_GONE);
}

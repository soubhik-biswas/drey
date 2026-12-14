import { getDb } from "./db";
import { rangeEnd } from "./indexer";

export const COVERS_MAX = 6;
export const KINDS_MAX = 4;
// Past this many folders in one listing the rest keep the plain folder icon.
export const COVER_FOLDERS_MAX = 200;
// How many files of one folder are looked at, so a huge folder costs no more than a small one.
const LOOK_AT = 200;

export type FolderInside = { covers: string[]; kinds: string[] };

export function foldersInside(bucketId: number, prefixes: string[]): Map<string, FolderInside> {
  const d = getDb();
  const covers = d.prepare(
    `select key from (
       select key, coalesce(taken_at, last_modified) as at from objects indexed by objects_ready_thumb
       where bucket_id = ? and key >= ? and key < ? and thumb not in ('fail', 'none')
       order by key desc limit ${LOOK_AT}
     ) order by at desc, key limit ${COVERS_MAX}`,
  );
  const kinds = d.prepare(
    `select kind from (select kind from objects where bucket_id = ? and key >= ? and key < ? limit ${LOOK_AT})
     group by kind order by count(*) desc, kind limit ${KINDS_MAX}`,
  );
  const out = new Map<string, FolderInside>();
  for (const prefix of prefixes.slice(0, COVER_FOLDERS_MAX)) {
    const end = rangeEnd(prefix);
    const found = (covers.all(bucketId, prefix, end) as { key: string }[]).map((r) => r.key);
    out.set(prefix, { covers: found, kinds: found.length ? [] : (kinds.all(bucketId, prefix, end) as { kind: string }[]).map((r) => r.kind) });
  }
  return out;
}

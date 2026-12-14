import { ListObjectsV2Command, type _Object } from "@aws-sdk/client-s3";
import { getDb, now, tx } from "./db";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { ancestorsOf, isHidden, kindOf, nameOf, parentOf } from "./paths";
import { errorCode, getBucket, markReachable } from "./buckets";
import { logActivity } from "./activity";
import { notifyStorage } from "./notifications";

export const rangeEnd = (prefix: string) => prefix + "\u{10FFFF}";

export type ObjectRow = {
  bucket_id: number;
  key: string;
  parent: string;
  name: string;
  size: number;
  etag: string | null;
  last_modified: number;
  storage_class: string | null;
  kind: string;
  generation: number;
  thumb: string | null;
  content_state: string | null;
  uploaded_by?: string | null;
  uploaded_via?: string | null;
  taken_at?: number | null;
  width?: number | null;
  height?: number | null;
  camera?: string | null;
  duration?: number | null;
  media_info?: string | null;
  meta_state?: string | null;
};

type S3Item = Pick<_Object, "Key" | "Size" | "ETag" | "LastModified" | "StorageClass">;

function upsertObjectRow(bucketId: number, o: S3Item, generation: number) {
  const key = o.Key!;
  const name = nameOf(key);
  const etag = o.ETag?.replaceAll('"', "") ?? null;
  getDb()
    .prepare(
      `insert into objects (bucket_id, key, parent, name, size, etag, last_modified, storage_class, kind, generation)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict(bucket_id, key) do update set
         size = excluded.size, last_modified = excluded.last_modified, storage_class = excluded.storage_class,
         generation = excluded.generation,
         thumb = case when objects.etag is excluded.etag then objects.thumb else null end,
         content_state = case when objects.etag is excluded.etag then objects.content_state else null end,
         meta_state = case when objects.etag is excluded.etag then objects.meta_state else null end,
         lat = case when objects.etag is excluded.etag then objects.lat else null end,
         lon = case when objects.etag is excluded.etag then objects.lon else null end,
         place_id = case when objects.etag is excluded.etag then objects.place_id else null end,
         etag = excluded.etag`,
    )
    .run(bucketId, key, parentOf(key), name, o.Size ?? 0, etag, o.LastModified ? new Date(o.LastModified).getTime() : now(), o.StorageClass ?? "STANDARD", kindOf(name), generation);
}

function upsertFolderRow(bucketId: number, prefix: string, generation: number) {
  getDb()
    .prepare(
      `insert into folders (bucket_id, prefix, parent, name, generation) values (?, ?, ?, ?, ?)
       on conflict(bucket_id, prefix) do update set generation = max(folders.generation, excluded.generation)`,
    )
    .run(bucketId, prefix, parentOf(prefix), nameOf(prefix), generation);
}

function recordItem(bucketId: number, o: S3Item, generation: number, seenFolders: Set<string>) {
  const key = o.Key;
  if (!key || isHidden(key)) return;
  for (const a of ancestorsOf(key)) {
    if (!seenFolders.has(a)) {
      upsertFolderRow(bucketId, a, generation);
      seenFolders.add(a);
    }
  }
  if (key.endsWith("/")) {
    if (!seenFolders.has(key)) upsertFolderRow(bucketId, key, generation);
    seenFolders.add(key);
    return;
  }
  upsertObjectRow(bucketId, o, generation);
}

export function indexObject(bucketId: number, o: S3Item) {
  const b = getBucket(bucketId);
  tx(() => recordItem(bucketId, o, b.scan_generation, new Set()));
}

export function indexFolder(bucketId: number, prefix: string) {
  const b = getBucket(bucketId);
  tx(() => recordItem(bucketId, { Key: prefix, Size: 0 }, b.scan_generation, new Set()));
}

export function unindexKeys(bucketId: number, keys: string[]) {
  tx(() => {
    const del = getDb().prepare("delete from objects where bucket_id = ? and key = ?");
    const delFts = getDb().prepare("delete from content_fts where bucket_id = ? and key = ?");
    for (const k of keys) {
      del.run(bucketId, k);
      delFts.run(bucketId, k);
    }
  });
}

export function unindexPrefix(bucketId: number, prefix: string) {
  tx(() => {
    getDb().prepare("delete from objects where bucket_id = ? and key >= ? and key < ?").run(bucketId, prefix, rangeEnd(prefix));
    getDb().prepare("delete from folders where bucket_id = ? and prefix >= ? and prefix < ?").run(bucketId, prefix, rangeEnd(prefix));
    getDb().prepare("delete from content_fts where bucket_id = ? and key >= ? and key < ?").run(bucketId, prefix, rangeEnd(prefix));
  });
}

const runningScans = new Map<number, Promise<void>>();

export function isScanning(bucketId: number) {
  return runningScans.has(bucketId);
}

export function startScan(bucketId: number, opts: { rebuild?: boolean } = {}): Promise<void> {
  const running = runningScans.get(bucketId);
  if (running) return running;
  const p = fullScan(bucketId, opts).finally(() => runningScans.delete(bucketId));
  runningScans.set(bucketId, p);
  return p;
}

async function fullScan(bucketId: number, opts: { rebuild?: boolean }) {
  const bucket = getBucket(bucketId);
  const generation = bucket.scan_generation + 1;
  const d = getDb();
  if (opts.rebuild) {
    tx(() => {
      d.prepare("delete from objects where bucket_id = ?").run(bucketId);
      d.prepare("delete from folders where bucket_id = ?").run(bucketId);
      d.prepare("delete from content_fts where bucket_id = ?").run(bucketId);
    });
  }
  const previousTotal = d.prepare("select count(*) as n from objects where bucket_id = ?").get(bucketId) as { n: number };
  d.prepare(
    "update buckets set scan_state = 'running', scan_listed = 0, scan_total = ?, scan_current = null, scan_started_at = ?, scan_error = null, scan_generation = ? where id = ?",
  ).run(previousTotal.n || null, now(), generation, bucketId);

  const client = s3(bucket);
  let token: string | undefined;
  let listed = 0;
  const seenFolders = new Set<string>();
  try {
    do {
      const page = await client.send(new ListObjectsV2Command({ Bucket: bucket.name, ContinuationToken: token, MaxKeys: 1000 }));
      const items: S3Item[] = page.Contents ?? [];
      tx(() => {
        for (const o of items) recordItem(bucketId, o, generation, seenFolders);
      });
      listed += items.length;
      const last = items.at(-1)?.Key ?? null;
      d.prepare("update buckets set scan_listed = ?, scan_current = ? where id = ?").run(listed, last, bucketId);
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);

    let removed = 0;
    tx(() => {
      const gone = d.prepare("select key from objects where bucket_id = ? and generation < ?").all(bucketId, generation) as { key: string }[];
      removed = gone.length;
      const delFts = d.prepare("delete from content_fts where bucket_id = ? and key = ?");
      for (const g of gone) delFts.run(bucketId, g.key);
      d.prepare("delete from objects where bucket_id = ? and generation < ?").run(bucketId, generation);
      d.prepare("delete from folders where bucket_id = ? and generation < ?").run(bucketId, generation);
      d.prepare("delete from file_tags where bucket_id = ? and not exists (select 1 from objects o where o.bucket_id = file_tags.bucket_id and o.key = file_tags.key)").run(bucketId);
      d.prepare("delete from folder_looks where bucket_id = ? and not exists (select 1 from folders f where f.bucket_id = folder_looks.bucket_id and f.prefix = folder_looks.prefix)").run(bucketId);
    });
    const after = (d.prepare("select count(*) as n from objects where bucket_id = ?").get(bucketId) as { n: number }).n;
    const added = Math.max(0, after - (previousTotal.n - removed));
    d.prepare(
      "update buckets set scan_state = 'done', scan_total = ?, scan_current = null, scan_finished_at = ?, last_good_scan_at = ?, scan_added = ?, scan_removed = ?, last_rebuild_at = case when ? then ? else last_rebuild_at end where id = ?",
    ).run(listed, now(), now(), opts.rebuild ? null : added, opts.rebuild ? null : removed, opts.rebuild ? 1 : 0, now(), bucketId);
    markReachable(bucketId, true);
    if (!opts.rebuild && bucket.scan_finished_at && (added || removed)) logActivity(null, "scan.found", bucketId, null, { added, removed });
  } catch (err) {
    const msg = s3ErrorMessage(err);
    d.prepare("update buckets set scan_state = 'error', scan_error = ?, scan_finished_at = ? where id = ?").run(msg, now(), bucketId);
    notifyStorage(bucketId, "scan", msg);
    markReachable(bucketId, false, msg, errorCode(err));
  }
}

const lastRefresh = new Map<string, number>();

// When this folder was last compared with the storage, in this run of the server.
export function storageRead(bucketId?: number | null): { at: number | null; running: boolean } {
  const r = getDb()
    .prepare(`select min(coalesce(last_good_scan_at, 0)) as at, coalesce(sum(scan_state = 'running'), 0) as running from buckets where ${bucketId ? "id = ?" : "1"}`)
    .get(...(bucketId ? [bucketId] : [])) as { at: number | null; running: number };
  return { at: r.at || null, running: r.running > 0 };
}

export function lastChecked(bucketId: number, prefix: string): number | null {
  return lastRefresh.get(`${bucketId}:${prefix}`) ?? null;
}

// A folder Drey has just made is known to be empty, so opening it need not wait for the storage.
export function markChecked(bucketId: number, prefix: string) {
  lastRefresh.set(`${bucketId}:${prefix}`, now());
}

export async function refreshPrefix(bucket: BucketRow, prefix: string, opts: { force?: boolean } = {}): Promise<boolean> {
  const cacheKey = `${bucket.id}:${prefix}`;
  if (!opts.force && (lastRefresh.get(cacheKey) ?? 0) > now() - 20_000) return false;
  lastRefresh.set(cacheKey, now());
  const client = s3(bucket);
  const files: S3Item[] = [];
  const folders: string[] = [];
  let found = false;
  let token: string | undefined;
  let pages = 0;
  try {
    do {
      const page = await client.send(
        new ListObjectsV2Command({ Bucket: bucket.name, Prefix: prefix || undefined, Delimiter: "/", ContinuationToken: token, MaxKeys: 1000 }),
      );
      if (page.Contents?.length || page.CommonPrefixes?.length) found = true;
      for (const o of page.Contents ?? []) if (o.Key && o.Key !== prefix) files.push(o);
      for (const cp of page.CommonPrefixes ?? []) if (cp.Prefix) folders.push(cp.Prefix);
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
      pages++;
    } while (token && pages < 50);
    markReachable(bucket.id, true);
  } catch (err) {
    markReachable(bucket.id, false, s3ErrorMessage(err), errorCode(err));
    lastRefresh.delete(cacheKey);
    throw err;
  }
  const truncated = !!token;
  const d = getDb();
  tx(() => {
    const gen = getBucket(bucket.id).scan_generation;
    const seen = new Set<string>();
    // A path with nothing under it is not a folder; indexing it would show a folder that isn't there.
    if (prefix && found) for (const a of [...ancestorsOf(prefix), prefix]) upsertFolderRow(bucket.id, a, gen);
    for (const f of files) recordItem(bucket.id, f, gen, seen);
    for (const p of folders) if (!isHidden(p)) upsertFolderRow(bucket.id, p, gen);
    if (truncated) return;
    const liveFiles = new Set(files.map((f) => f.Key!));
    const liveFolders = new Set(folders);
    const indexedFiles = d.prepare("select key from objects where bucket_id = ? and parent = ?").all(bucket.id, prefix) as { key: string }[];
    for (const r of indexedFiles) {
      if (!liveFiles.has(r.key)) {
        d.prepare("delete from objects where bucket_id = ? and key = ?").run(bucket.id, r.key);
        d.prepare("delete from content_fts where bucket_id = ? and key = ?").run(bucket.id, r.key);
        d.prepare("delete from file_tags where bucket_id = ? and key = ?").run(bucket.id, r.key);
      }
    }
    const indexedFolders = d.prepare("select prefix from folders where bucket_id = ? and parent = ?").all(bucket.id, prefix) as { prefix: string }[];
    for (const r of indexedFolders) {
      if (!liveFolders.has(r.prefix) && !liveFiles.has(r.prefix)) {
        d.prepare("delete from objects where bucket_id = ? and key >= ? and key < ?").run(bucket.id, r.prefix, rangeEnd(r.prefix));
        d.prepare("delete from folders where bucket_id = ? and prefix >= ? and prefix < ?").run(bucket.id, r.prefix, rangeEnd(r.prefix));
        d.prepare("delete from file_tags where bucket_id = ? and key >= ? and key < ?").run(bucket.id, r.prefix, rangeEnd(r.prefix));
        d.prepare("delete from folder_looks where bucket_id = ? and prefix >= ? and prefix < ?").run(bucket.id, r.prefix, rangeEnd(r.prefix));
      }
    }
  });
  return true;
}

export type FolderSummary = { prefix: string; name: string; items: number; bytes: number; lastModified: number | null };

export function folderStats(bucketId: number, prefix: string) {
  const d = getDb();
  const totals = d
    .prepare("select count(*) as items, coalesce(sum(size), 0) as bytes, max(last_modified) as last from objects where bucket_id = ? and key >= ? and key < ?")
    .get(bucketId, prefix, rangeEnd(prefix)) as { items: number; bytes: number; last: number | null };
  const kinds = d
    .prepare("select kind, count(*) as n from objects where bucket_id = ? and key >= ? and key < ? group by kind")
    .all(bucketId, prefix, rangeEnd(prefix)) as { kind: string; n: number }[];
  const folders = d.prepare("select count(*) as n from folders where bucket_id = ? and prefix > ? and prefix < ?").get(bucketId, prefix, rangeEnd(prefix)) as {
    n: number;
  };
  return { items: totals.items, bytes: totals.bytes, lastModified: totals.last, folders: folders.n, kinds: Object.fromEntries(kinds.map((k) => [k.kind, k.n])) };
}

export function hasArchived(bucketId: number, prefix: string): boolean {
  return !!getDb()
    .prepare("select 1 from objects where bucket_id = ? and storage_class in ('GLACIER', 'DEEP_ARCHIVE') and key >= ? and key < ? limit 1")
    .get(bucketId, prefix, rangeEnd(prefix));
}

export function listChildren(bucketId: number, prefix: string): { folders: FolderSummary[]; files: ObjectRow[] } {
  const d = getDb();
  const folderRows = d.prepare("select prefix, name from folders where bucket_id = ? and parent = ? order by name collate nocase").all(bucketId, prefix) as {
    prefix: string;
    name: string;
  }[];
  const stat = d.prepare(
    "select count(*) as items, coalesce(sum(size), 0) as bytes, max(last_modified) as last from objects where bucket_id = ? and key >= ? and key < ?",
  );
  const folders = folderRows.map((f) => {
    const s = stat.get(bucketId, f.prefix, rangeEnd(f.prefix)) as { items: number; bytes: number; last: number | null };
    return { prefix: f.prefix, name: f.name, items: s.items, bytes: s.bytes, lastModified: s.last };
  });
  const files = d.prepare("select * from objects where bucket_id = ? and parent = ? order by name collate nocase").all(bucketId, prefix) as ObjectRow[];
  return { folders, files };
}

export function getObjectRow(bucketId: number, key: string): ObjectRow | null {
  return (getDb().prepare("select * from objects where bucket_id = ? and key = ?").get(bucketId, key) as ObjectRow | undefined) ?? null;
}

export function folderExists(bucketId: number, prefix: string): boolean {
  if (!prefix) return true;
  return !!getDb().prepare("select 1 from folders where bucket_id = ? and prefix = ?").get(bucketId, prefix);
}

export function keysUnder(bucketId: number, prefix: string): ObjectRow[] {
  return getDb().prepare("select * from objects where bucket_id = ? and key >= ? and key < ? order by key").all(bucketId, prefix, rangeEnd(prefix)) as ObjectRow[];
}

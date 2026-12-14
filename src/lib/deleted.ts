import {
  CopyObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetBucketLifecycleConfigurationCommand,
  ListObjectVersionsCommand,
  type ListObjectVersionsCommandOutput,
} from "@aws-sdk/client-s3";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { badRequest, conflict, HttpError } from "./errors";
import { isHidden, keepBothName, nameOf, parentOf, validateKey } from "./paths";
import { headObject, reindexFolder, syncObject, type DeleteMarker } from "./files";
import { getDb, now, tx } from "./db";
import { pool } from "./pool";
import { plural } from "@/client/format";

export type DeletedItem = {
  type: "deleted" | "version";
  key: string;
  name: string;
  deletedAt: number;
  versionId: string;
  size: number | null;
  deletedBy: string | null;
  goneAt: number | null;
  group: string | null;
};

type Lifecycle = { prefix: string; days: number }[];

async function noncurrentRules(bucket: BucketRow): Promise<Lifecycle> {
  try {
    const r = await s3(bucket).send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket.name }));
    return (r.Rules ?? [])
      .filter((rule: { Status?: string; NoncurrentVersionExpiration?: { NoncurrentDays?: number } }) => rule.Status === "Enabled" && rule.NoncurrentVersionExpiration?.NoncurrentDays)
      .map((rule: { Filter?: { Prefix?: string; And?: { Prefix?: string } }; Prefix?: string; NoncurrentVersionExpiration: { NoncurrentDays: number } }) => ({
        prefix: rule.Filter?.Prefix ?? rule.Filter?.And?.Prefix ?? rule.Prefix ?? "",
        days: rule.NoncurrentVersionExpiration.NoncurrentDays,
      }));
  } catch {
    return [];
  }
}

function goneAt(rules: Lifecycle, key: string, since: number): number | null {
  const days = rules.filter((r) => key.startsWith(r.prefix)).map((r) => r.days);
  return days.length ? since + Math.min(...days) * 86400_000 : null;
}

type DeleteEvent = { actor: string; at: number; keys: string[] };

function deleteEvents(bucketId: number): DeleteEvent[] {
  const rows = getDb()
    .prepare("select actor, at, key, detail from activity where bucket_id = ? and action = 'file.delete' order by at desc limit 2000")
    .all(bucketId) as { actor: string; at: number; key: string | null; detail: string | null }[];
  return rows.map((r) => {
    let keys: string[] = [];
    try {
      keys = (JSON.parse(r.detail ?? "{}").keys as string[]) ?? [];
    } catch {}
    if (r.key && !keys.includes(r.key)) keys.push(r.key);
    return { actor: r.actor, at: r.at, keys };
  });
}

function whoDeleted(events: DeleteEvent[], key: string, at: number): { actor: string; folder: string | null } | null {
  for (const e of events) {
    if (Math.abs(e.at - at) > 10 * 60_000) continue;
    for (const k of e.keys) {
      if (k === key) return { actor: e.actor, folder: null };
      if (k.endsWith("/") && key.startsWith(k)) return { actor: e.actor, folder: k };
    }
  }
  return null;
}

export async function listDeleted(bucket: BucketRow, opts: { prefix?: string; keyMarker?: string; versionIdMarker?: string } = {}) {
  if (bucket.versioning !== "Enabled" && bucket.versioning !== "Suspended") {
    return { versioning: false as const, items: [] as DeletedItem[], next: null };
  }
  try {
    const r: ListObjectVersionsCommandOutput = await s3(bucket).send(
      new ListObjectVersionsCommand({
        Bucket: bucket.name,
        Prefix: opts.prefix || undefined,
        KeyMarker: opts.keyMarker,
        VersionIdMarker: opts.versionIdMarker,
        MaxKeys: 1000,
      }),
    );
    const rules = await noncurrentRules(bucket);
    const events = deleteEvents(bucket.id);
    const byKey = new Map<string, { versionId: string; size: number; at: number; latest: boolean }[]>();
    for (const v of r.Versions ?? []) {
      if (!v.Key) continue;
      byKey.set(v.Key, [...(byKey.get(v.Key) ?? []), { versionId: v.VersionId ?? "", size: v.Size ?? 0, at: v.LastModified ? new Date(v.LastModified).getTime() : 0, latest: !!v.IsLatest }]);
    }
    const items: DeletedItem[] = [];
    const markerKeys = new Set<string>();
    for (const m of r.DeleteMarkers ?? []) {
      if (!m.IsLatest || !m.Key || isHidden(m.Key) || m.Key.endsWith("/")) continue;
      markerKeys.add(m.Key);
      const at = m.LastModified ? new Date(m.LastModified).getTime() : 0;
      const who = whoDeleted(events, m.Key, at);
      items.push({
        type: "deleted",
        key: m.Key,
        name: nameOf(m.Key),
        deletedAt: at,
        versionId: m.VersionId!,
        size: byKey.get(m.Key)?.[0]?.size ?? null,
        deletedBy: who?.actor ?? null,
        goneAt: goneAt(rules, m.Key, at),
        group: who?.folder ?? null,
      });
    }
    for (const [key, versions] of byKey) {
      if (markerKeys.has(key) || isHidden(key) || key.endsWith("/")) continue;
      const sorted = [...versions].sort((a, b) => b.at - a.at);
      if (!sorted[0]?.latest) continue;
      for (let i = 1; i < sorted.length; i++) {
        const replacedAt = sorted[i - 1].at;
        items.push({
          type: "version",
          key,
          name: nameOf(key),
          deletedAt: replacedAt,
          versionId: sorted[i].versionId,
          size: sorted[i].size,
          deletedBy: null,
          goneAt: goneAt(rules, key, replacedAt),
          group: null,
        });
      }
    }
    items.sort((a, b) => b.deletedAt - a.deletedAt);
    return {
      versioning: true as const,
      lifecycle: rules,
      items,
      next: r.IsTruncated ? { keyMarker: r.NextKeyMarker ?? "", versionIdMarker: r.NextVersionIdMarker ?? "" } : null,
    };
  } catch (err) {
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
}

export async function restoreDeleted(bucket: BucketRow, key: string, versionId: string, type: "deleted" | "version" = "deleted"): Promise<string> {
  validateKey(key);
  if (!versionId) throw badRequest("Missing version.");
  try {
    if (type === "deleted") {
      await s3(bucket).send(new DeleteObjectCommand({ Bucket: bucket.name, Key: key, VersionId: versionId }));
      await syncObject(bucket, key);
      return key;
    }
    let dest = key;
    if (await headObject(bucket, key)) {
      const parent = parentOf(key);
      const tried = new Set<string>();
      let candidate = keepBothName(nameOf(key), (c) => tried.has(c));
      while (await headObject(bucket, parent + candidate)) {
        tried.add(candidate);
        candidate = keepBothName(nameOf(key), (c) => tried.has(c));
      }
      dest = parent + candidate;
    }
    await s3(bucket).send(
      new CopyObjectCommand({ Bucket: bucket.name, Key: dest, CopySource: `${bucket.name}/${encodeURIComponent(key).replace(/%2F/g, "/")}?versionId=${encodeURIComponent(versionId)}` }),
    );
    await syncObject(bucket, dest);
    return dest;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
}

export async function purgeDeleted(bucket: BucketRow, key: string, onlyVersionId?: string): Promise<number> {
  validateKey(key);
  const versions: { Key: string; VersionId: string }[] = [];
  let keyMarker: string | undefined;
  let versionIdMarker: string | undefined;
  try {
    if (onlyVersionId) {
      versions.push({ Key: key, VersionId: onlyVersionId });
    } else {
      do {
        const r: ListObjectVersionsCommandOutput = await s3(bucket).send(
          new ListObjectVersionsCommand({ Bucket: bucket.name, Prefix: key, KeyMarker: keyMarker, VersionIdMarker: versionIdMarker }),
        );
        for (const v of [...(r.Versions ?? []), ...(r.DeleteMarkers ?? [])]) {
          if (v.Key === key && v.VersionId) versions.push({ Key: key, VersionId: v.VersionId });
        }
        keyMarker = r.IsTruncated ? r.NextKeyMarker : undefined;
        versionIdMarker = r.IsTruncated ? r.NextVersionIdMarker : undefined;
      } while (keyMarker);
    }
    for (let i = 0; i < versions.length; i += 1000) {
      await s3(bucket).send(new DeleteObjectsCommand({ Bucket: bucket.name, Delete: { Objects: versions.slice(i, i + 1000), Quiet: true } }));
    }
  } catch (err) {
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  return versions.length;
}

export async function versionsOf(bucket: BucketRow, key: string) {
  const r: ListObjectVersionsCommandOutput = await s3(bucket).send(new ListObjectVersionsCommand({ Bucket: bucket.name, Prefix: key, MaxKeys: 200 }));
  return (r.Versions ?? [])
    .filter((v) => v.Key === key)
    .map((v) => ({ versionId: v.VersionId ?? "null", size: v.Size ?? 0, lastModified: v.LastModified ? new Date(v.LastModified).getTime() : 0, latest: !!v.IsLatest }))
    .sort((a, b) => b.lastModified - a.lastModified);
}

export const UNDO_WINDOW_MS = 5 * 60_000;
export const UNDO_MAX_KEYS = 1000;

export function rememberDeletes(bucket: BucketRow, actor: string, markers: DeleteMarker[]): boolean {
  if (bucket.versioning !== "Enabled" || !markers.length) return false;
  const at = now();
  tx(() => {
    const d = getDb();
    d.prepare("delete from recent_deletes where at < ?").run(at - UNDO_WINDOW_MS);
    const insert = d.prepare("insert into recent_deletes (bucket_id, actor, target, key, marker, at) values (?, ?, ?, ?, ?, ?)");
    for (const m of markers) insert.run(bucket.id, actor, m.target, m.key, m.marker, at);
  });
  return true;
}

type RecentDelete = { id: number; target: string; key: string; marker: string; at: number };

export async function undoDeletes(bucket: BucketRow, actor: string, targets: string[]): Promise<{ restored: string[]; files: number; missing: string[] }> {
  if (bucket.versioning !== "Enabled") {
    throw conflict("“Keep deleted files” is off for this storage, so deletes here can't be undone.", "versioning_off");
  }
  const since = now() - UNDO_WINDOW_MS;
  // Claim the rows first so a second, overlapping undo finds nothing to do.
  const rows = tx(() => {
    const d = getDb();
    const find = d.prepare("select id, target, key, marker, at from recent_deletes where bucket_id = ? and actor = ? and target = ? and at >= ?");
    const drop = d.prepare("delete from recent_deletes where id = ?");
    const found = targets.flatMap((t) => find.all(bucket.id, actor, t, since) as RecentDelete[]);
    for (const r of found) drop.run(r.id);
    return found;
  });
  if (!rows.length) {
    throw new HttpError(410, "This delete can't be undone any more. The owner can still bring it back from Recently deleted.", "undo_expired");
  }
  const restored = targets.filter((t) => rows.some((r) => r.target === t));
  const singles = rows.filter((r) => !r.target.endsWith("/"));
  const inFolders = rows.filter((r) => r.target.endsWith("/"));
  const done = new Set<number>();
  let failure: unknown = null;
  // Let every worker finish before deciding which rows to hand back.
  await pool(singles, 8, async (r) => {
    try {
      await restoreDeleted(bucket, r.key, r.marker, "deleted");
      done.add(r.id);
    } catch (err) {
      failure ??= err;
    }
  });
  try {
    if (failure) throw failure;
    for (let i = 0; i < inFolders.length; i += 1000) {
      const chunk = inFolders.slice(i, i + 1000);
      const r = await s3(bucket).send(
        new DeleteObjectsCommand({ Bucket: bucket.name, Delete: { Objects: chunk.map((m) => ({ Key: m.key, VersionId: m.marker })), Quiet: true } }),
      );
      const failed = new Set((r.Errors ?? []).map((e: { Key?: string; VersionId?: string }) => `${e.Key}\n${e.VersionId}`));
      for (const m of chunk) if (!failed.has(`${m.key}\n${m.marker}`)) done.add(m.id);
      if (r.Errors?.length) throw new HttpError(502, `Your storage couldn't bring back ${plural(r.Errors.length, "file")}: ${r.Errors[0].Message ?? r.Errors[0].Code}`, "s3_error");
    }
  } catch (err) {
    const left = rows.filter((r) => !done.has(r.id));
    tx(() => {
      const insert = getDb().prepare("insert into recent_deletes (bucket_id, actor, target, key, marker, at) values (?, ?, ?, ?, ?, ?)");
      for (const r of left) insert.run(bucket.id, actor, r.target, r.key, r.marker, r.at);
    });
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  // The files are back in S3 by now; a stale index catches up on the next refresh.
  for (const folder of restored.filter((t) => t.endsWith("/"))) await reindexFolder(bucket, folder).catch(() => {});
  const files = rows.filter((r) => !r.key.endsWith("/")).length;
  return { restored, files, missing: targets.filter((t) => !restored.includes(t)) };
}

import {
  CopyObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetBucketLifecycleConfigurationCommand,
  ListObjectVersionsCommand,
  type ListObjectVersionsCommandOutput,
} from "@aws-sdk/client-s3";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { badRequest, HttpError } from "./errors";
import { isHidden, keepBothName, nameOf, parentOf, validateKey } from "./paths";
import { headObject, syncObject } from "./files";
import { getDb } from "./db";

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

import crypto from "node:crypto";
import type { S3Port } from "@/lib/s3";

type Version = { versionId: string; marker: boolean; body: Buffer; lastModified: Date; storageClass: string; contentType?: string; retention?: { mode: string; until: Date } };
type BucketState = {
  keys: Map<string, Version[]>;
  cors: unknown[] | null;
  versioning: "Enabled" | "Suspended" | null;
  multipart: Map<string, { key: string; parts: Map<number, Buffer>; contentType?: string; storageClass?: string }>;
  restores: Map<string, { ongoing: boolean; days: number; tier: string; expiry?: Date }>;
  objectLock: boolean;
  lifecycle: any[] | null;
  r2: boolean;
};

const ARCHIVE_CLASSES = new Set(["GLACIER", "DEEP_ARCHIVE"]);
// What Cloudflare's S3 compatibility list leaves out, as of 2026-11.
const NOT_ON_R2 = new Set(["GetBucketVersioning", "PutBucketVersioning", "ListObjectVersions", "RestoreObject", "GetObjectLockConfiguration", "GetObjectRetention", "PutObjectRetention"]);
const err = (name: string, status = 400) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });
let counter = 0;
const vid = () => `v${++counter}`;
const restoreHeader = (r?: { ongoing: boolean; expiry?: Date }) =>
  !r ? undefined : r.ongoing ? 'ongoing-request="true"' : `ongoing-request="false", expiry-date="${r.expiry!.toUTCString()}"`;
const etagOf = (b: Buffer) => `"${crypto.createHash("md5").update(b).digest("hex")}"`;

export class FakeS3 {
  buckets = new Map<string, BucketState>();
  calls: string[] = [];

  addBucket(name: string, opts: { versioning?: boolean; cors?: boolean; objectLock?: boolean; r2?: boolean } = {}) {
    this.buckets.set(name, {
      keys: new Map(),
      cors: opts.cors ? [{}] : null,
      versioning: opts.versioning || opts.objectLock ? "Enabled" : null,
      multipart: new Map(),
      restores: new Map(),
      objectLock: !!opts.objectLock,
      lifecycle: null,
      r2: !!opts.r2,
    });
    return this;
  }

  finishRestore(bucket: string, key: string) {
    const b = this.b(bucket);
    const r = b.restores.get(key) ?? { ongoing: true, days: 1, tier: "Standard" };
    r.ongoing = false;
    r.expiry = new Date(Date.now() + r.days * 86400_000);
    b.restores.set(key, r);
  }

  lifecycleOf(bucket: string) {
    return this.b(bucket).lifecycle;
  }

  setLifecycle(bucket: string, rules: any[] | null) {
    this.b(bucket).lifecycle = rules;
  }

  restoreOf(bucket: string, key: string) {
    return this.b(bucket).restores.get(key) ?? null;
  }

  put(bucket: string, key: string, body: string | Buffer = "x", storageClass = "STANDARD", lastModified = new Date(), contentType?: string) {
    const b = this.b(bucket);
    const v: Version = { versionId: vid(), marker: false, body: Buffer.from(body), lastModified, storageClass, contentType };
    const list = b.keys.get(key) ?? [];
    if (b.versioning) list.push(v);
    else list.splice(0, list.length, v);
    b.keys.set(key, list);
    b.restores.delete(key);
  }

  current(bucket: string, key: string): Version | null {
    const list = this.b(bucket).keys.get(key);
    const last = list?.at(-1);
    return last && !last.marker ? last : null;
  }

  liveKeys(bucket: string): string[] {
    return [...this.b(bucket).keys.keys()].filter((k) => this.current(bucket, k)).sort();
  }

  private b(name: string): BucketState {
    const b = this.buckets.get(name);
    if (!b) throw err("NoSuchBucket", 404);
    return b;
  }

  private remove(bucket: string, key: string, versionId?: string): string | null {
    const b = this.b(bucket);
    const list = b.keys.get(key) ?? [];
    if (versionId) {
      const i = list.findIndex((v) => v.versionId === versionId);
      if (i >= 0) list.splice(i, 1);
      if (!list.length) b.keys.delete(key);
      return null;
    }
    let marker: string | null = null;
    if (b.versioning === "Enabled") {
      if (this.current(bucket, key)) {
        marker = vid();
        list.push({ versionId: marker, marker: true, body: Buffer.alloc(0), lastModified: new Date(), storageClass: "STANDARD" });
      }
      b.keys.set(key, list);
    } else b.keys.delete(key);
    return marker;
  }

  port(): S3Port {
    return {
      send: async (command: { constructor: { name: string }; input: Record<string, any> }) => this.handle(command.constructor.name.replace(/Command$/, ""), command.input),
      presign: async (command: { constructor: { name: string }; input: Record<string, any> }) =>
        `https://fake-s3.test/${command.input.Bucket}/${encodeURIComponent(command.input.Key)}?op=${command.constructor.name}${command.input.PartNumber ? `&part=${command.input.PartNumber}` : ""}`,
    };
  }

  async handle(op: string, i: Record<string, any>): Promise<any> {
    this.calls.push(op);
    const b = this.b(i.Bucket);
    if (b.r2 && NOT_ON_R2.has(op)) throw err("NotImplemented", 501);
    switch (op) {
      case "HeadBucket":
        return {};
      case "ListObjectsV2": {
        const prefix = i.Prefix ?? "";
        const keys = this.liveKeys(i.Bucket).filter((k) => k.startsWith(prefix));
        const start = i.ContinuationToken ? keys.findIndex((k) => k > i.ContinuationToken) : 0;
        const contents: any[] = [];
        const prefixes = new Set<string>();
        const max = i.MaxKeys ?? 1000;
        let last = "";
        let n = 0;
        for (let j = start < 0 ? keys.length : start; j < keys.length; j++) {
          const k = keys[j];
          if (n >= max) return { Contents: contents, CommonPrefixes: [...prefixes].map((Prefix) => ({ Prefix })), IsTruncated: true, NextContinuationToken: last, KeyCount: n };
          if (i.Delimiter) {
            const rest = k.slice(prefix.length);
            const d = rest.indexOf(i.Delimiter);
            if (d >= 0) {
              const p = prefix + rest.slice(0, d + 1);
              if (!prefixes.has(p)) (prefixes.add(p), n++);
              last = k;
              continue;
            }
          }
          const v = this.current(i.Bucket, k)!;
          contents.push({ Key: k, Size: v.body.length, ETag: etagOf(v.body), LastModified: v.lastModified, StorageClass: v.storageClass });
          last = k;
          n++;
        }
        return { Contents: contents, CommonPrefixes: [...prefixes].map((Prefix) => ({ Prefix })), IsTruncated: false, KeyCount: n };
      }
      case "PutObject": {
        if (i.IfNoneMatch === "*" && this.current(i.Bucket, i.Key)) throw err("PreconditionFailed", 412);
        this.put(i.Bucket, i.Key, i.Body ?? "", i.StorageClass ?? "STANDARD", new Date(), i.ContentType);
        const v = this.current(i.Bucket, i.Key)!;
        return { VersionId: b.versioning ? v.versionId : undefined, ETag: etagOf(v.body) };
      }
      case "GetObject":
      case "HeadObject": {
        const v = this.current(i.Bucket, i.Key);
        if (!v) throw err(op === "HeadObject" ? "NotFound" : "NoSuchKey", 404);
        return {
          ContentLength: v.body.length,
          LastModified: v.lastModified,
          ETag: etagOf(v.body),
          StorageClass: v.storageClass === "STANDARD" ? undefined : v.storageClass,
          ContentType: v.contentType,
          Restore: restoreHeader(b.restores.get(i.Key)),
          ObjectLockMode: v.retention?.mode,
          ObjectLockRetainUntilDate: v.retention?.until,
          Body: { transformToString: async () => v.body.toString(), transformToByteArray: async () => new Uint8Array(v.body) },
        };
      }
      case "DeleteObject":
        this.remove(i.Bucket, i.Key, i.VersionId);
        return {};
      case "DeleteObjects": {
        const deleted = i.Delete.Objects.map((o: { Key: string; VersionId?: string }) => {
          const marker = this.remove(i.Bucket, o.Key, o.VersionId);
          return marker ? { Key: o.Key, DeleteMarker: true, DeleteMarkerVersionId: marker } : { Key: o.Key, VersionId: o.VersionId };
        });
        return { Errors: [], Deleted: i.Delete.Quiet ? undefined : deleted };
      }
      case "CopyObject": {
        const v = this.copySource(i.Bucket, i.CopySource);
        if (this.sourceKey(i.CopySource) === i.Key && !i.StorageClass) throw err("InvalidRequest", 400);
        this.put(i.Bucket, i.Key, v.body, i.StorageClass ?? "STANDARD", new Date(), v.contentType);
        return { CopyObjectResult: { ETag: etagOf(v.body) } };
      }
      case "UploadPart": {
        const mp = b.multipart.get(i.UploadId);
        if (!mp) throw err("NoSuchUpload", 404);
        const part = Buffer.from(i.Body ?? "");
        mp.parts.set(i.PartNumber, part);
        return { ETag: etagOf(part) };
      }
      case "UploadPartCopy": {
        const mp = b.multipart.get(i.UploadId);
        if (!mp) throw err("NoSuchUpload", 404);
        const v = this.copySource(i.Bucket, i.CopySource);
        const m = /^bytes=(\d+)-(\d+)$/.exec(i.CopySourceRange ?? "");
        const part = m ? v.body.subarray(Number(m[1]), Number(m[2]) + 1) : v.body;
        mp.parts.set(i.PartNumber, Buffer.from(part));
        return { CopyPartResult: { ETag: etagOf(part) } };
      }
      case "CreateMultipartUpload": {
        const id = `mp${++counter}`;
        b.multipart.set(id, { key: i.Key, parts: new Map(), contentType: i.ContentType, storageClass: i.StorageClass });
        return { UploadId: id };
      }
      case "AbortMultipartUpload":
        b.multipart.delete(i.UploadId);
        return {};
      case "ListParts": {
        const mp = b.multipart.get(i.UploadId);
        if (!mp) throw err("NoSuchUpload", 404);
        return { Parts: [...mp.parts].map(([n, body]) => ({ PartNumber: n, ETag: etagOf(body), Size: body.length })), IsTruncated: false };
      }
      case "CompleteMultipartUpload": {
        const mp = b.multipart.get(i.UploadId);
        if (!mp) throw err("NoSuchUpload", 404);
        if (i.IfNoneMatch === "*" && this.current(i.Bucket, i.Key)) throw err("PreconditionFailed", 412);
        const body = Buffer.concat(i.MultipartUpload.Parts.map((p: any) => mp.parts.get(p.PartNumber) ?? Buffer.alloc(0)));
        this.put(i.Bucket, i.Key, body, mp.storageClass ?? "STANDARD", new Date(), mp.contentType);
        b.multipart.delete(i.UploadId);
        return {};
      }
      case "GetBucketCors":
        if (!b.cors) throw err("NoSuchCORSConfiguration", 404);
        return { CORSRules: b.cors };
      case "PutBucketCors":
        b.cors = i.CORSConfiguration.CORSRules;
        return {};
      case "GetBucketVersioning":
        return { Status: b.versioning ?? undefined };
      case "PutBucketVersioning":
        b.versioning = i.VersioningConfiguration.Status;
        return {};
      case "GetBucketEncryption":
        return { ServerSideEncryptionConfiguration: { Rules: [{ ApplyServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } }] } };
      case "ListObjectVersions": {
        const prefix = i.Prefix ?? "";
        const Versions: any[] = [];
        const DeleteMarkers: any[] = [];
        for (const [key, list] of [...b.keys].sort(([a], [c]) => (a < c ? -1 : 1))) {
          if (!key.startsWith(prefix)) continue;
          [...list].reverse().forEach((v, idx) => {
            const entry = { Key: key, VersionId: v.versionId, IsLatest: idx === 0, LastModified: v.lastModified, Size: v.body.length };
            (v.marker ? DeleteMarkers : Versions).push(entry);
          });
        }
        return { Versions, DeleteMarkers, IsTruncated: false };
      }
      case "GetBucketLifecycleConfiguration":
        if (!b.lifecycle) throw err("NoSuchLifecycleConfiguration", 404);
        return { Rules: structuredClone(b.lifecycle) };
      case "PutBucketLifecycleConfiguration": {
        const rules = i.LifecycleConfiguration?.Rules ?? [];
        if (!rules.length || rules.length > 1000) throw err("MalformedXML", 400);
        const ids = new Set<string>();
        for (const r of rules) {
          if (!r.ID || ids.has(r.ID) || r.ID.length > 255) throw err("InvalidArgument", 400);
          ids.add(r.ID);
          for (const t of r.Transitions ?? []) if (!(t.Days >= 0) || !["GLACIER", "DEEP_ARCHIVE", "STANDARD_IA", "ONEZONE_IA", "GLACIER_IR", "INTELLIGENT_TIERING"].includes(t.StorageClass)) throw err("InvalidArgument", 400);
        }
        b.lifecycle = structuredClone(rules);
        return {};
      }
      case "DeleteBucketLifecycle":
        b.lifecycle = null;
        return {};
      case "GetObjectLockConfiguration":
        if (!b.objectLock) throw err("ObjectLockConfigurationNotFoundError", 404);
        return { ObjectLockConfiguration: { ObjectLockEnabled: "Enabled" } };
      case "RestoreObject": {
        const v = this.current(i.Bucket, i.Key);
        if (!v) throw err("NoSuchKey", 404);
        if (!ARCHIVE_CLASSES.has(v.storageClass)) throw err("InvalidObjectState", 403);
        const tier = i.RestoreRequest?.GlacierJobParameters?.Tier ?? "Standard";
        if (v.storageClass === "DEEP_ARCHIVE" && tier === "Expedited") throw err("InvalidArgument", 400);
        if (b.restores.get(i.Key)?.ongoing) throw err("RestoreAlreadyInProgress", 409);
        b.restores.set(i.Key, { ongoing: true, days: i.RestoreRequest?.Days ?? 1, tier });
        return {};
      }
      case "PutObjectRetention": {
        if (!b.objectLock) throw Object.assign(err("InvalidRequest", 400), { message: "Bucket is missing Object Lock Configuration" });
        const v = this.current(i.Bucket, i.Key);
        if (!v) throw err("NoSuchKey", 404);
        const until = new Date(i.Retention.RetainUntilDate);
        if (v.retention?.mode === "COMPLIANCE" && until < v.retention.until) throw err("AccessDenied", 403);
        v.retention = { mode: i.Retention.Mode, until };
        return {};
      }
      case "GetObjectRetention": {
        if (!b.objectLock) throw Object.assign(err("InvalidRequest", 400), { message: "Bucket is missing Object Lock Configuration" });
        const v = this.current(i.Bucket, i.Key);
        if (!v) throw err("NoSuchKey", 404);
        if (!v.retention) throw err("NoSuchObjectLockConfiguration", 404);
        return { Retention: { Mode: v.retention.mode, RetainUntilDate: v.retention.until } };
      }
      default:
        throw new Error(`FakeS3 doesn't support ${op}`);
    }
  }

  private sourceKey(copySource: string): string {
    const [path] = String(copySource).split("?");
    return decodeURIComponent(path.slice(path.indexOf("/") + 1));
  }

  private copySource(bucket: string, copySource: string): Version {
    const query = String(copySource).split("?")[1];
    const src = this.sourceKey(copySource);
    const versionId = query ? decodeURIComponent(query.replace(/^versionId=/, "")) : null;
    const v = versionId ? (this.b(bucket).keys.get(src) ?? []).find((x) => x.versionId === versionId && !x.marker) ?? null : this.current(bucket, src);
    if (!v) throw err("NoSuchKey", 404);
    if (ARCHIVE_CLASSES.has(v.storageClass) && this.b(bucket).restores.get(src)?.ongoing !== false) throw err("InvalidObjectState", 403);
    return v;
  }

  uploadPart(bucket: string, uploadId: string, n: number, body: string) {
    this.b(bucket).multipart.get(uploadId)!.parts.set(n, Buffer.from(body));
    return etagOf(Buffer.from(body));
  }
}

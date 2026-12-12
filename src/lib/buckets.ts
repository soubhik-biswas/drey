import {
  AbortMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetBucketCorsCommand,
  GetBucketEncryptionCommand,
  GetBucketVersioningCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutBucketCorsCommand,
  PutBucketVersioningCommand,
  PutObjectCommand,
  type CORSRule,
} from "@aws-sdk/client-s3";
import { getDb, now } from "./db";
import { encrypt, randomToken } from "./crypto";
import { badRequest, conflict, notFound } from "./errors";
import { s3, s3ErrorMessage, type BucketConnection, type BucketRow } from "./s3";
import { HIDDEN_PREFIX } from "./paths";
import { logActivity } from "./activity";

export const REGIONS: [string, string][] = [
  ["us-east-1", "N. Virginia"], ["us-east-2", "Ohio"], ["us-west-1", "N. California"], ["us-west-2", "Oregon"],
  ["ca-central-1", "Canada"], ["sa-east-1", "São Paulo"], ["eu-west-1", "Ireland"], ["eu-west-2", "London"],
  ["eu-west-3", "Paris"], ["eu-central-1", "Frankfurt"], ["eu-north-1", "Stockholm"], ["eu-south-1", "Milan"],
  ["ap-south-1", "Mumbai"], ["ap-south-2", "Hyderabad"], ["ap-southeast-1", "Singapore"], ["ap-southeast-2", "Sydney"],
  ["ap-northeast-1", "Tokyo"], ["ap-northeast-2", "Seoul"], ["ap-east-1", "Hong Kong"], ["me-central-1", "UAE"],
  ["af-south-1", "Cape Town"],
];

const STORAGE_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const REGION_ID = /^[a-z]{2}(-[a-z]+)+-\d$/;

type RegionAnswer = { status: number; region: string | null };
type RegionLookup = (name: string) => Promise<RegionAnswer>;

// Amazon says where a storage lives to anyone who asks by name, so no sign-in is needed for this.
const askAmazon: RegionLookup = async (name) => {
  const r = await fetch(`https://s3.amazonaws.com/${name}`, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(6000) });
  return { status: r.status, region: r.headers.get("x-amz-bucket-region") };
};

let regionLookup: RegionLookup = askAmazon;

export function setRegionLookup(f: RegionLookup | null) {
  regionLookup = f ?? askAmazon;
}

export async function findRegion(nameInput: unknown): Promise<{ region: string | null; regionName: string | null; missing: boolean }> {
  const name = String(nameInput ?? "").trim();
  if (!STORAGE_NAME.test(name)) throw badRequest("Storage names are 3 to 63 lowercase letters, numbers, dots and hyphens.");
  try {
    const r = await regionLookup(name);
    const region = r.region && REGION_ID.test(r.region) ? r.region : null;
    return { region, regionName: REGIONS.find(([id]) => id === region)?.[1] ?? null, missing: !region && r.status === 404 };
  } catch {
    return { region: null, regionName: null, missing: false };
  }
}

export function validateConnection(input: Record<string, unknown>): BucketConnection {
  const name = String(input.name ?? "").trim();
  if (!STORAGE_NAME.test(name)) throw badRequest("Storage names are 3 to 63 lowercase letters, numbers, dots and hyphens.");
  const region = String(input.region ?? "").trim();
  if (!REGION_ID.test(region)) throw badRequest("Pick the region this storage is in.");
  const auth = input.auth === "role" ? "role" : "key";
  const accessKeyId = auth === "key" ? String(input.accessKeyId ?? "").trim() : null;
  const secret = auth === "key" ? String(input.secretAccessKey ?? "").trim() : null;
  if (auth === "key" && (!accessKeyId || !secret)) throw badRequest("Enter the sign-in ID and sign-in secret.");
  return { name, region, auth, access_key_id: accessKeyId, secret };
}

export async function testConnection(conn: BucketConnection): Promise<{ ok: true; sample: number; more: boolean } | { ok: false; error: string }> {
  try {
    const client = s3(conn);
    const list = await client.send(new ListObjectsV2Command({ Bucket: conn.name, MaxKeys: 1000 }));
    return { ok: true, sample: list.KeyCount ?? list.Contents?.length ?? 0, more: !!list.IsTruncated };
  } catch (err) {
    return { ok: false, error: s3ErrorMessage(err) };
  }
}

export function listBuckets(): BucketRow[] {
  return getDb().prepare("select * from buckets order by id").all() as BucketRow[];
}

export function getBucket(id: number): BucketRow {
  const row = getDb().prepare("select * from buckets where id = ?").get(id) as BucketRow | undefined;
  if (!row) throw notFound("That storage isn't connected.");
  return row;
}

export function getBucketByName(name: string): BucketRow {
  const row = getDb().prepare("select * from buckets where name = ?").get(name) as BucketRow | undefined;
  if (!row) throw notFound("That storage isn't connected.");
  return row;
}

export function addBucket(conn: BucketConnection): BucketRow {
  const existing = getDb().prepare("select id from buckets where name = ?").get(conn.name);
  if (existing) throw conflict("This storage is already connected.", "exists");
  const r = getDb()
    .prepare("insert into buckets (name, region, auth, access_key_id, secret_enc, created_at) values (?, ?, ?, ?, ?, ?)")
    .run(conn.name, conn.region, conn.auth, conn.access_key_id, conn.secret ? encrypt(conn.secret) : null, now());
  return getBucket(Number(r.lastInsertRowid));
}

export async function refreshVersioning(bucket: BucketRow): Promise<string | null> {
  try {
    const v = await s3(bucket).send(new GetBucketVersioningCommand({ Bucket: bucket.name }));
    const status = v.Status ?? "Off";
    getDb().prepare("update buckets set versioning = ? where id = ?").run(status, bucket.id);
    return status;
  } catch {
    return null;
  }
}

export function updateBucketCredentials(id: number, conn: BucketConnection) {
  getDb()
    .prepare("update buckets set region = ?, auth = ?, access_key_id = ?, secret_enc = ?, reachable = 1, last_error = null where id = ?")
    .run(conn.region, conn.auth, conn.access_key_id, conn.secret ? encrypt(conn.secret) : null, id);
}

export function removeBucket(id: number) {
  getDb().prepare("delete from content_fts where bucket_id = ?").run(id);
  getDb().prepare("delete from buckets where id = ?").run(id);
}

export function markReachable(bucketId: number, ok: boolean, error?: string, code?: string) {
  const before = getDb().prepare("select reachable from buckets where id = ?").get(bucketId) as { reachable: number } | undefined;
  if (!before) return;
  if (ok) {
    getDb().prepare("update buckets set reachable = 1, last_error = null, last_error_code = null, last_error_at = null where id = ?").run(bucketId);
    if (!before.reachable) logActivity(null, "bucket.reachable", bucketId);
    return;
  }
  getDb()
    .prepare("update buckets set reachable = 0, last_error = ?, last_error_code = ?, last_error_at = coalesce(last_error_at, ?) where id = ?")
    .run(error ?? null, code ?? null, now(), bucketId);
  if (before.reachable) logActivity(null, "bucket.unreachable", bucketId, null, { error, code });
}

export function errorCode(err: unknown): string | undefined {
  const e = err as { name?: string; Code?: string };
  return e?.Code ?? e?.name;
}

export function bucketStats(id: number): { objects: number; bytes: number } {
  const r = getDb().prepare("select count(*) as objects, coalesce(sum(size), 0) as bytes from objects where bucket_id = ?").get(id) as {
    objects: number;
    bytes: number;
  };
  return r;
}

export function corsRule(origin: string): CORSRule {
  return {
    AllowedOrigins: [origin],
    AllowedMethods: ["GET", "PUT", "POST", "HEAD"],
    AllowedHeaders: ["*"],
    ExposeHeaders: ["ETag"],
    MaxAgeSeconds: 3600,
  };
}

export function corsAllows(rules: CORSRule[] | undefined, origin: string): boolean {
  return (rules ?? []).some((r) => {
    const origins = r.AllowedOrigins ?? [];
    const methods = (r.AllowedMethods ?? []).map((m) => m.toUpperCase());
    const exposes = (r.ExposeHeaders ?? []).map((h) => h.toLowerCase());
    const headers = r.AllowedHeaders ?? [];
    return (
      (origins.includes(origin) || origins.includes("*")) &&
      ["GET", "PUT", "HEAD"].every((m) => methods.includes(m)) &&
      exposes.includes("etag") &&
      headers.includes("*")
    );
  });
}

export type CheckStatus = "pass" | "fail" | "warn";
export type Check = { id: string; label: string; status: CheckStatus; detail: string; fix?: "cors" | "versioning" };
export type CheckReport = { checks: Check[]; ready: boolean; corsRule: CORSRule };

function errName(err: unknown): string {
  return (err as { name?: string })?.name ?? "";
}

export async function runChecks(bucket: BucketRow, origin: string): Promise<CheckReport> {
  const client = s3(bucket);
  const B = bucket.name;
  const checks: Check[] = [];
  const testKey = `${HIDDEN_PREFIX}check-${randomToken(8)}`;

  const perms: string[] = [];
  const missing: string[] = [];
  try {
    await client.send(new ListObjectsV2Command({ Bucket: B, MaxKeys: 1 }));
    perms.push("ListBucket");
  } catch (err) {
    missing.push(`list files (${s3ErrorMessage(err)})`);
  }
  let putVersion: string | undefined;
  let wrote = false;
  try {
    const put = await client.send(new PutObjectCommand({ Bucket: B, Key: testKey, Body: "drey check", ContentType: "text/plain" }));
    putVersion = put.VersionId;
    wrote = true;
    perms.push("Put");
  } catch (err) {
    missing.push(`write files (${s3ErrorMessage(err)})`);
  }
  if (wrote) {
    try {
      const got = await client.send(new GetObjectCommand({ Bucket: B, Key: testKey }));
      await got.Body?.transformToString?.();
      perms.push("Get");
    } catch (err) {
      missing.push(`read files (${s3ErrorMessage(err)})`);
    }
    try {
      await client.send(new DeleteObjectCommand({ Bucket: B, Key: testKey, VersionId: putVersion }));
      perms.push("Delete");
    } catch (err) {
      missing.push(`delete files (${s3ErrorMessage(err)})`);
    }
  }
  checks.push({
    id: "permissions",
    label: "List, read, write and delete files",
    status: missing.length ? "fail" : "pass",
    detail: missing.length ? `Drey's sign-in can't ${missing.join(", ")}.` : "Listing, reading, writing and deleting all work.",
  });

  try {
    const mp = await client.send(new CreateMultipartUploadCommand({ Bucket: B, Key: testKey + "-mp" }));
    await client.send(new AbortMultipartUploadCommand({ Bucket: B, Key: testKey + "-mp", UploadId: mp.UploadId }));
    checks.push({ id: "multipart", label: "Large uploads in parts", status: "pass", detail: "Large files can upload in pieces." });
  } catch (err) {
    checks.push({
      id: "multipart",
      label: "Large uploads in parts",
      status: "fail",
      detail: `Large uploads in pieces were refused: ${s3ErrorMessage(err)} The permissions Drey needs are listed in docs/iam-policy.md.`,
    });
  }

  let encryption = "unknown";
  try {
    const enc = await client.send(new GetBucketEncryptionCommand({ Bucket: B }));
    const algo = enc.ServerSideEncryptionConfiguration?.Rules?.[0]?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm;
    encryption = algo === "aws:kms" || algo === "aws:kms:dsse" ? "SSE-KMS" : algo === "AES256" ? "SSE-S3" : algo ?? "none";
    checks.push({ id: "encryption", label: "Encryption at rest", status: encryption === "none" ? "warn" : "pass", detail: encryption });
  } catch (err) {
    const notSet = errName(err) === "ServerSideEncryptionConfigurationNotFoundError";
    encryption = notSet ? "none" : "unknown";
    checks.push({
      id: "encryption",
      label: "Encryption at rest",
      status: "warn",
      detail: notSet ? "No default encryption is set on this storage." : "Drey couldn't read the encryption setting.",
    });
  }

  let corsOk = false;
  try {
    const cors = await client.send(new GetBucketCorsCommand({ Bucket: B }));
    corsOk = corsAllows(cors.CORSRules, origin);
  } catch (err) {
    corsOk = false;
    if (errName(err) !== "NoSuchCORSConfiguration") {
      checks.push({
        id: "cors-read",
        label: "Reading browser upload rules",
        status: "warn",
        detail: `Drey couldn't read the browser upload rules: ${s3ErrorMessage(err)}`,
      });
    }
  }
  checks.push({
    id: "cors",
    label: corsOk ? "Browsers can upload straight to your storage" : "Browsers can't upload straight to your storage yet",
    status: corsOk ? "pass" : "fail",
    detail: corsOk
      ? `Allows ${origin}`
      : "Without it, uploads and previews fail in the browser. Drey can add this rule if its sign-in is allowed to, or you can paste it into the Amazon S3 console under Permissions.",
    fix: corsOk ? undefined : "cors",
  });

  let versioning = "Off";
  try {
    const v = await client.send(new GetBucketVersioningCommand({ Bucket: B }));
    versioning = v.Status ?? "Off";
  } catch {
    versioning = "unknown";
  }
  checks.push({
    id: "versioning",
    label: versioning === "Enabled" ? "Versioning is on · deleted files can be recovered" : "Versioning is off · deleted files can't be recovered",
    status: versioning === "Enabled" ? "pass" : "warn",
    detail: versioning === "unknown" ? "Drey couldn't read the versioning setting." : versioning,
    fix: versioning === "Enabled" ? undefined : "versioning",
  });

  getDb()
    .prepare("update buckets set cors_ok = ?, versioning = ?, encryption = ?, reachable = ?, last_error = ? where id = ?")
    .run(corsOk ? 1 : 0, versioning, encryption, missing.length ? 0 : 1, missing.length ? missing.join("; ") : null, bucket.id);

  const ready = checks.every((c) => c.status !== "fail");
  return { checks, ready, corsRule: corsRule(origin) };
}

export async function applyCors(bucket: BucketRow, origin: string) {
  const client = s3(bucket);
  let rules: CORSRule[] = [];
  try {
    const cors = await client.send(new GetBucketCorsCommand({ Bucket: bucket.name }));
    rules = cors.CORSRules ?? [];
  } catch (err) {
    if (errName(err) !== "NoSuchCORSConfiguration") throw badRequest(`Couldn't read the browser upload rules: ${s3ErrorMessage(err)}`);
  }
  if (corsAllows(rules, origin)) return;
  try {
    await client.send(new PutBucketCorsCommand({ Bucket: bucket.name, CORSConfiguration: { CORSRules: [...rules, corsRule(origin)] } }));
  } catch (err) {
    throw badRequest(`Amazon refused to add the browser upload rule: ${s3ErrorMessage(err)} Paste the rule into the Amazon S3 console instead.`, "cors_denied");
  }
  getDb().prepare("update buckets set cors_ok = 1 where id = ?").run(bucket.id);
}

export async function enableVersioning(bucket: BucketRow) {
  try {
    await s3(bucket).send(new PutBucketVersioningCommand({ Bucket: bucket.name, VersioningConfiguration: { Status: "Enabled" } }));
  } catch (err) {
    throw badRequest(`“Keep deleted files” couldn't be turned on: ${s3ErrorMessage(err)}`, "versioning_denied");
  }
  getDb().prepare("update buckets set versioning = 'Enabled' where id = ?").run(bucket.id);
}

export function publicBucket(b: BucketRow) {
  const stats = bucketStats(b.id);
  return {
    id: b.id,
    name: b.name,
    region: b.region,
    auth: b.auth,
    accessKeyHint: b.access_key_id ? b.access_key_id.slice(0, 4) + "…" + b.access_key_id.slice(-4) : null,
    reachable: !!b.reachable,
    lastError: b.last_error,
    lastErrorCode: b.last_error_code,
    lastErrorAt: b.last_error_at,
    lastGoodScanAt: b.last_good_scan_at,
    lastRebuildAt: b.last_rebuild_at,
    scanEveryMin: b.scan_every_min,
    scanAdded: b.scan_added,
    scanRemoved: b.scan_removed,
    versioning: b.versioning,
    corsOk: b.cors_ok === null ? null : !!b.cors_ok,
    encryption: b.encryption,
    scan: {
      state: b.scan_state,
      listed: b.scan_listed,
      total: b.scan_total,
      current: b.scan_current,
      startedAt: b.scan_started_at,
      finishedAt: b.scan_finished_at,
      error: b.scan_error,
    },
    objects: stats.objects,
    bytes: stats.bytes,
  };
}

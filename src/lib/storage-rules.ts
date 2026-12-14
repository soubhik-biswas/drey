import crypto from "node:crypto";
import { DeleteBucketLifecycleCommand, GetBucketLifecycleConfigurationCommand, PutBucketLifecycleConfigurationCommand, type LifecycleRule, type TransitionDefaultMinimumObjectSize } from "@aws-sdk/client-s3";
import { getDb, now } from "./db";
import { badRequest, conflict, HttpError, notFound } from "./errors";
import { isFolderKey, isHidden, nameOf, validateKey } from "./paths";
import { folderExists, rangeEnd } from "./indexer";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { NO_ARCHIVE_ON_R2 } from "./r2";
export type RulePlace = "archive" | "freeze";
const CLASS_OF = { archive: "GLACIER", freeze: "DEEP_ARCHIVE" } as const;
type RuleRow = { id: number; bucket_id: number; prefix: string; place: RulePlace; days: number; created_at: number; created_by: string | null };

const RULE_ID_PREFIX = "drey-folder-";
const MAX_RULES = 100;
const MAX_DAYS = 3650;
const DAY = 86400_000;
export const SMALLEST_MOVED = 128 * 1024;

const ruleId = (prefix: string) => RULE_ID_PREFIX + crypto.createHash("sha256").update(prefix).digest("hex").slice(0, 24);

export function rulePlaceFrom(v: unknown): RulePlace {
  if (v === "archive" || v === "freeze") return v;
  throw badRequest("Pick Archive or Deep freeze.");
}

export function ruleDaysFrom(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isInteger(n) || n < 1 || n > MAX_DAYS) throw badRequest(`Pick a whole number of days from 1 to ${MAX_DAYS.toLocaleString("en-GB")}.`);
  return n;
}

function ruleFolder(prefix: string): string {
  validateKey(prefix);
  if (!isFolderKey(prefix)) throw badRequest("Rules are for folders. Pick a folder.");
  if (isHidden(prefix)) throw badRequest("Drey's own folder can't have a rule.");
  return prefix;
}

function rows(bucketId: number): RuleRow[] {
  return getDb().prepare("select * from storage_rules where bucket_id = ? order by prefix").all(bucketId) as RuleRow[];
}

export function ruleJson(r: RuleRow) {
  return { id: r.id, bucketId: r.bucket_id, prefix: r.prefix, name: nameOf(r.prefix), place: r.place, days: r.days, createdAt: r.created_at, createdBy: r.created_by };
}

export function listRules(bucketId?: number) {
  const all = bucketId
    ? rows(bucketId)
    : (getDb().prepare("select * from storage_rules order by bucket_id, prefix").all() as RuleRow[]);
  return all.map(ruleJson);
}

export function ruleFor(bucketId: number, prefix: string) {
  const r = getDb().prepare("select * from storage_rules where bucket_id = ? and prefix = ?").get(bucketId, prefix) as RuleRow | undefined;
  return r ? ruleJson(r) : null;
}

export function rulesAbove(bucketId: number, prefix: string) {
  return rows(bucketId)
    .filter((r) => r.prefix !== prefix && prefix.startsWith(r.prefix))
    .map(ruleJson);
}

function rulesError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
  if (e.name === "AccessDenied" || e.$metadata?.httpStatusCode === 403) {
    return new HttpError(502, "Your storage refused to change its rules. Let Drey's sign-in read and change storage rules, then try again.", "rules_denied");
  }
  return new HttpError(502, s3ErrorMessage(err), "s3_error");
}

async function currentRules(bucket: BucketRow): Promise<{ rules: LifecycleRule[]; minSize?: TransitionDefaultMinimumObjectSize }> {
  try {
    const r = await s3(bucket).send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket.name }));
    return { rules: (r.Rules ?? []) as LifecycleRule[], minSize: r.TransitionDefaultMinimumObjectSize };
  } catch (err) {
    if ((err as { name?: string }).name === "NoSuchLifecycleConfiguration") return { rules: [] };
    throw rulesError(err);
  }
}

const writing = new Map<number, Promise<unknown>>();

// Amazon replaces the whole rule list on every write, so writes to one storage run one at a time.
function oneAtATime<T>(bucketId: number, fn: () => Promise<T>): Promise<T> {
  const run = (writing.get(bucketId) ?? Promise.resolve()).catch(() => {}).then(fn);
  writing.set(bucketId, run);
  void run.finally(() => writing.get(bucketId) === run && writing.delete(bucketId)).catch(() => {});
  return run;
}

// Amazon keeps one rule list per storage, so rules made outside Drey are kept as they are.
async function writeRules(bucket: BucketRow, ours: { prefix: string; place: RulePlace; days: number }[]) {
  const current = await currentRules(bucket);
  const others = current.rules.filter((r) => !r.ID?.startsWith(RULE_ID_PREFIX));
  const mine: LifecycleRule[] = ours.map((r) => ({
    ID: ruleId(r.prefix),
    Status: "Enabled",
    Filter: { Prefix: r.prefix },
    Transitions: [{ Days: r.days, StorageClass: CLASS_OF[r.place] }],
  }));
  const all = [...others, ...mine];
  try {
    if (all.length) await s3(bucket).send(new PutBucketLifecycleConfigurationCommand({ Bucket: bucket.name, LifecycleConfiguration: { Rules: all }, TransitionDefaultMinimumObjectSize: current.minSize }));
    else await s3(bucket).send(new DeleteBucketLifecycleCommand({ Bucket: bucket.name }));
  } catch (err) {
    throw rulesError(err);
  }
  return { others: others.length };
}

export async function setRule(bucket: BucketRow, rawPrefix: string, place: RulePlace, days: number, by: string) {
  if (bucket.endpoint) throw conflict(NO_ARCHIVE_ON_R2, "archive_unavailable");
  const prefix = ruleFolder(rawPrefix);
  if (!folderExists(bucket.id, prefix)) throw notFound("This folder isn't in your storage any more.");
  return oneAtATime(bucket.id, () => saveRule(bucket, prefix, place, days, by));
}

async function saveRule(bucket: BucketRow, prefix: string, place: RulePlace, days: number, by: string) {
  const existing = rows(bucket.id);
  const others = existing.filter((r) => r.prefix !== prefix);
  if (others.length >= MAX_RULES) throw badRequest(`One storage can have up to ${MAX_RULES} folder rules. Remove one first.`);
  await writeRules(bucket, [...others, { prefix, place, days }]);
  getDb()
    .prepare(
      `insert into storage_rules (bucket_id, prefix, place, days, created_at, created_by) values (?, ?, ?, ?, ?, ?)
       on conflict(bucket_id, prefix) do update set place = excluded.place, days = excluded.days, created_at = excluded.created_at, created_by = excluded.created_by`,
    )
    .run(bucket.id, prefix, place, days, now(), by);
  return ruleFor(bucket.id, prefix)!;
}

export async function removeRule(bucket: BucketRow, rawPrefix: string) {
  const prefix = ruleFolder(rawPrefix);
  return oneAtATime(bucket.id, () => dropRule(bucket, prefix));
}

async function dropRule(bucket: BucketRow, prefix: string) {
  const existing = rows(bucket.id);
  if (!existing.some((r) => r.prefix === prefix)) throw notFound("This folder has no rule.");
  await writeRules(
    bucket,
    existing.filter((r) => r.prefix !== prefix),
  );
  getDb().prepare("delete from storage_rules where bucket_id = ? and prefix = ?").run(bucket.id, prefix);
  return { removed: true };
}

export function nextAmazonRun(at = now()): number {
  const d = new Date(at);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

export function ruleProgress(bucketId: number, prefix: string, days: number, at = now()) {
  const cutoff = at - days * DAY;
  const d = getDb();
  const ready = `(storage_class is null or storage_class = 'STANDARD') and size >= ${SMALLEST_MOVED}`;
  const small = d
    .prepare(`select count(*) as n from objects where bucket_id = ? and key >= ? and key < ? and (storage_class is null or storage_class = 'STANDARD') and size < ${SMALLEST_MOVED}`)
    .get(bucketId, prefix, rangeEnd(prefix)) as { n: number };
  const due = d
    .prepare(`select count(*) as n, coalesce(sum(size), 0) as bytes from objects where bucket_id = ? and key >= ? and key < ? and ${ready} and last_modified <= ?`)
    .get(bucketId, prefix, rangeEnd(prefix), cutoff) as { n: number; bytes: number };
  const later = d
    .prepare(
      `select count(*) as n, coalesce(sum(size), 0) as bytes, min(last_modified) as first from objects where bucket_id = ? and key >= ? and key < ? and ${ready} and last_modified > ?`,
    )
    .get(bucketId, prefix, rangeEnd(prefix), cutoff) as { n: number; bytes: number; first: number | null };
  return {
    due: { files: due.n, bytes: due.bytes, startsAt: due.n ? nextAmazonRun(at) : null },
    later: { files: later.n, bytes: later.bytes, nextAt: later.first ? nextAmazonRun(later.first + days * DAY) : null },
    small: { files: small.n },
  };
}

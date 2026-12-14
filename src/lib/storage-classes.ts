import { GetObjectLockConfigurationCommand, GetObjectRetentionCommand, ListObjectsV2Command, PutObjectRetentionCommand, RestoreObjectCommand, type StorageClass, type _Object } from "@aws-sdk/client-s3";
import { formatDay, formatWhen, plural } from "@/client/format";
import { getDb, now } from "./db";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { badRequest, conflict, HttpError, notFound } from "./errors";
import { isFolderKey, isHidden, nameOf, validateKey } from "./paths";
import { getObjectRow, keysUnder, rangeEnd } from "./indexer";
import { ARCHIVED, copyObject, headObject, restoreStateOf, syncObject } from "./files";
import { pool } from "./pool";
import { getSettings } from "./settings";
import { mailEnabled, sendMail } from "./mail";
import { publicUrl } from "./config";
import { getProtection, pricesFor } from "./cost";
import { ruleFor } from "./storage-rules";
import { recordUsage } from "./usage";
import { NO_ARCHIVE_ON_R2, NO_LOCK_ON_R2 } from "./r2";

export type Place = "ready" | "archive" | "freeze";
export type Tier = "Expedited" | "Standard" | "Bulk";

export const CLASS_OF: Record<Place, StorageClass> = { ready: "STANDARD", archive: "GLACIER", freeze: "DEEP_ARCHIVE" };
export const PLACE_NAME: Record<Place, string> = { ready: "Ready", archive: "Archive", freeze: "Deep freeze" };

const MIN_DAYS: Record<string, number> = { GLACIER: 90, DEEP_ARCHIVE: 180 };
const SPEEDS: Record<string, Partial<Record<Tier, { hours: number; perGb: number; per1000: number }>>> = {
  GLACIER: { Expedited: { hours: 5 / 60, perGb: 0.03, per1000: 10 }, Standard: { hours: 5, perGb: 0.01, per1000: 0.05 }, Bulk: { hours: 12, perGb: 0, per1000: 0.025 } },
  DEEP_ARCHIVE: { Standard: { hours: 12, perGb: 0.02, per1000: 0.1 }, Bulk: { hours: 48, perGb: 0.0025, per1000: 0.025 } },
};

function speedOf(storageClass: string, tier: Tier) {
  const table = SPEEDS[storageClass];
  const useTier: Tier = table?.[tier] ? tier : "Standard";
  return { tier: useTier, speed: table?.[useTier] ?? SPEEDS.GLACIER.Standard! };
}

export function bringBackUsd(storageClass: string, tier: Tier, bytes: number, files = 1) {
  const { speed } = speedOf(storageClass, tier);
  return (bytes / GB) * speed.perGb + (files / 1000) * speed.per1000;
}

const cents = (n: number) => Math.round(n * 100) / 100;
const GB = 1024 ** 3;
const MAX_FILES = 1000;
const LOCK_MAX_YEARS = 100;

export function placeOf(storageClass: string | null | undefined): Place | "other" {
  const c = (storageClass ?? "STANDARD").toUpperCase();
  if (c === "STANDARD") return "ready";
  if (c === "GLACIER") return "archive";
  if (c === "DEEP_ARCHIVE") return "freeze";
  return "other";
}

export function placeFrom(v: unknown): Place {
  if (v === "ready" || v === "archive" || v === "freeze") return v;
  throw badRequest("Pick Ready, Archive or Deep freeze.");
}

export function tierFrom(v: unknown): Tier {
  if (v === "Expedited" || v === "Standard" || v === "Bulk") return v;
  throw badRequest("Pick how fast it should come back.");
}

const monthly = (region: string, bytes: number, cls: "STANDARD" | "GLACIER" | "DEEP_ARCHIVE") => cents((bytes / GB) * pricesFor(region).prices[cls]);

export function speedsFor(storageClass: string, bytes: number) {
  const table = SPEEDS[storageClass] ?? {};
  return (Object.keys(table) as Tier[]).map((tier) => {
    const s = table[tier]!;
    return { tier, hours: s.hours, cost: cents(bringBackUsd(storageClass, tier, bytes)), readyBy: now() + s.hours * 3600_000 };
  });
}

const tz = () => getSettings().timeZone;
const dayText = (ms: number) => formatDay(ms, { timeZone: tz() });

type Target = { key: string; size: number; storageClass: string; lastModified: number };

function indexedTargets(bucket: BucketRow, key: string): Target[] {
  if (isFolderKey(key)) {
    return keysUnder(bucket.id, key).map((o) => ({ key: o.key, size: o.size, storageClass: o.storage_class ?? "STANDARD", lastModified: o.last_modified }));
  }
  const row = getObjectRow(bucket.id, key);
  return row ? [{ key: row.key, size: row.size, storageClass: row.storage_class ?? "STANDARD", lastModified: row.last_modified }] : [];
}

async function liveTargets(bucket: BucketRow, key: string): Promise<Target[]> {
  if (!isFolderKey(key)) {
    const h = await headObject(bucket, key);
    if (!h) throw notFound("This file isn't in your storage any more.");
    return [{ key, size: h.size, storageClass: h.storageClass, lastModified: h.lastModified }];
  }
  const out: Target[] = [];
  let token: string | undefined;
  do {
    const page = await s3(bucket).send(new ListObjectsV2Command({ Bucket: bucket.name, Prefix: key, ContinuationToken: token }));
    for (const o of (page.Contents ?? []) as _Object[]) {
      if (!o.Key || o.Key.endsWith("/") || isHidden(o.Key)) continue;
      out.push({ key: o.Key, size: o.Size ?? 0, storageClass: o.StorageClass ?? "STANDARD", lastModified: o.LastModified ? new Date(o.LastModified).getTime() : 0 });
    }
    if (out.length > MAX_FILES) throw badRequest(`This folder has more than ${MAX_FILES.toLocaleString("en-GB")} files. Pick a smaller folder.`);
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return out;
}

export function lockedUntil(bucketId: number, key: string): number | null {
  const row = getDb().prepare("select until from file_locks where bucket_id = ? and key = ? and until > ?").get(bucketId, key, now()) as { until: number } | undefined;
  return row?.until ?? null;
}

export function locksIn(bucketId: number, prefix: string): { key: string; until: number }[] {
  return getDb()
    .prepare("select key, until from file_locks where bucket_id = ? and key >= ? and key < ? and until > ? order by key")
    .all(bucketId, prefix, rangeEnd(prefix), now()) as { key: string; until: number }[];
}

export function assertUnlocked(bucketId: number, keys: string[]) {
  for (const key of keys) {
    const lock = isFolderKey(key) ? locksIn(bucketId, key)[0] : (() => {
      const until = lockedUntil(bucketId, key);
      return until ? { key, until } : undefined;
    })();
    if (lock) {
      throw conflict(`“${nameOf(lock.key)}” is locked. It can’t be deleted or changed until ${dayText(lock.until)}.`, "locked", { key: lock.key, until: lock.until });
    }
  }
}

export function summary(bucket: BucketRow, key: string) {
  validateKey(key);
  const targets = indexedTargets(bucket, key);
  if (!targets.length && !isFolderKey(key)) throw notFound("This file isn't in your storage any more.");
  const bytes = targets.reduce((a, t) => a + t.size, 0);
  const by = { ready: { files: 0, bytes: 0 }, archive: { files: 0, bytes: 0 }, freeze: { files: 0, bytes: 0 }, other: { files: 0, bytes: 0 } };
  for (const t of targets) {
    const p = placeOf(t.storageClass);
    by[p].files++;
    by[p].bytes += t.size;
  }
  const current = targets.length === 1 ? placeOf(targets[0].storageClass) : null;
  const prices = pricesFor(bucket.region);
  return {
    key,
    name: nameOf(key),
    folder: isFolderKey(key),
    files: targets.length,
    bytes,
    lastModified: targets.reduce((a, t) => Math.max(a, t.lastModified), 0) || null,
    current,
    by,
    monthly: { ready: monthly(bucket.region, bytes, "STANDARD"), archive: monthly(bucket.region, bytes, "GLACIER"), freeze: monthly(bucket.region, bytes, "DEEP_ARCHIVE") },
    pricedAs: prices.place,
    estimatedFrom: { ready: prices.estimatedFrom.STANDARD ?? null, archive: prices.estimatedFrom.GLACIER ?? null, freeze: prices.estimatedFrom.DEEP_ARCHIVE ?? null },
    rule: isFolderKey(key) ? ruleFor(bucket.id, key) : null,
    minDays: { archive: MIN_DAYS.GLACIER, freeze: MIN_DAYS.DEEP_ARCHIVE },
    speeds: { archive: speedsFor("GLACIER", bytes), freeze: speedsFor("DEEP_ARCHIVE", bytes) },
    locked: isFolderKey(key) ? locksIn(bucket.id, key).length : lockedUntil(bucket.id, key) ? 1 : 0,
  };
}

function requireArchive(bucket: BucketRow) {
  if (bucket.endpoint) throw conflict(NO_ARCHIVE_ON_R2, "archive_unavailable");
}

export async function changePlace(bucket: BucketRow, key: string, place: Place) {
  validateKey(key);
  requireArchive(bucket);
  const target = CLASS_OF[place];
  const folder = isFolderKey(key);
  const targets = await liveTargets(bucket, key);
  const skipped = { already: 0, needsBringBack: 0, locked: 0 };
  const todo: Target[] = [];
  for (const t of targets) {
    if (t.storageClass === target) skipped.already++;
    else if (lockedUntil(bucket.id, t.key)) skipped.locked++;
    else todo.push(t);
  }
  if (!folder && skipped.locked) assertUnlocked(bucket.id, [key]);
  let changed = 0;
  try {
    await pool(todo, 4, async (t) => {
      if (ARCHIVED.has(t.storageClass)) {
        const h = await headObject(bucket, t.key);
        if (restoreStateOf(h?.storageClass ?? null, h?.restore ?? null) !== "restored") {
          skipped.needsBringBack++;
          return;
        }
      }
      await copyObject(bucket, t.key, t.key, t.size, target);
      getDb().prepare("delete from restore_requests where bucket_id = ? and key = ?").run(bucket.id, t.key);
      await syncObject(bucket, t.key);
      changed++;
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, `${s3ErrorMessage(err)}${changed ? ` ${plural(changed, "file")} moved before it stopped.` : ""}`, "s3_error");
  }
  if (!folder && skipped.needsBringBack) {
    throw conflict(`Bring “${nameOf(key)}” back first. Files in ${placeOf(targets[0].storageClass) === "freeze" ? "Deep freeze" : "Archive"} can only move once a copy is out.`, "needs_bring_back");
  }
  return { changed, skipped, place };
}

type RestoreRow = {
  bucket_id: number;
  key: string;
  storage_class: string;
  tier: Tier;
  days: number;
  requested_at: number;
  ready_by: number;
  requested_by: string | null;
  notify_email: string | null;
  done_at: number | null;
  expires_at: number | null;
  notified_at: number | null;
  checked_at: number | null;
};

function parseExpiry(header: string | null): number | null {
  const m = header?.match(/expiry-date="([^"]+)"/);
  const t = m ? Date.parse(m[1]) : NaN;
  return Number.isFinite(t) ? t : null;
}

function restoreJson(r: RestoreRow) {
  return {
    key: r.key,
    name: nameOf(r.key),
    state: r.done_at ? ("restored" as const) : ("restoring" as const),
    place: placeOf(r.storage_class),
    tier: r.tier,
    days: r.days,
    requestedAt: r.requested_at,
    readyBy: r.ready_by,
    expiresAt: r.expires_at,
    notify: !!r.notify_email,
  };
}

export async function bringBack(bucket: BucketRow, key: string, tier: Tier, days: number, by: string, opts: { confirmCost?: boolean } = {}) {
  validateKey(key);
  requireArchive(bucket);
  if (!Number.isInteger(days) || days < 1 || days > 30) throw badRequest("Keep the copy out for 1 to 30 days.");
  const folder = isFolderKey(key);
  const targets = (await liveTargets(bucket, key)).filter((t) => ARCHIVED.has(t.storageClass));
  if (!targets.length) throw conflict(folder ? "Nothing in this folder is in Archive or Deep freeze." : "This file is already ready to open.", "not_archived");
  if (!folder && !SPEEDS[targets[0].storageClass]?.[tier]) throw badRequest("Deep freeze can’t bring files back that fast. Pick 12 or 48 hours.");
  const prot = getProtection();
  const onTheWay = comingBackUnder(bucket.id, key);
  const frozen = targets.filter((t) => t.storageClass === "DEEP_ARCHIVE" && !onTheWay.has(t.key));
  const frozenUsd = frozen.reduce((a, t) => a + bringBackUsd(t.storageClass, tier, t.size), 0);
  if (prot.askFreeze && frozenUsd > prot.askFreezeUsd && !opts.confirmCost) {
    throw conflict(
      `Bringing this back from Deep freeze costs about $${frozenUsd.toFixed(2)}, more than the $${prot.askFreezeUsd.toFixed(2)} you asked to check first. Confirm to go ahead.`,
      "confirm_cost",
      { usd: cents(frozenUsd), limitUsd: prot.askFreezeUsd, files: frozen.length },
    );
  }
  let requested = 0;
  let already = 0;
  let readyBy = 0;
  for (const t of targets) {
    const { tier: useTier, speed } = speedOf(t.storageClass, tier);
    try {
      await s3(bucket).send(new RestoreObjectCommand({ Bucket: bucket.name, Key: t.key, RestoreRequest: { Days: days, GlacierJobParameters: { Tier: useTier } } }));
    } catch (err) {
      const name = (err as { name?: string }).name;
      if (name === "RestoreAlreadyInProgress") {
        already++;
        continue;
      }
      if (name === "GlacierExpeditedRetrievalNotAvailable") throw new HttpError(503, "The fastest speed isn’t available right now. Pick a slower one.", "speed_unavailable");
      throw new HttpError(502, s3ErrorMessage(err), "s3_error");
    }
    const ready = now() + speed.hours * 3600_000;
    readyBy = Math.max(readyBy, ready);
    recordUsage(bucket.region, "restore", 1, t.size, bringBackUsd(t.storageClass, useTier, t.size));
    getDb()
      .prepare(
        `insert into restore_requests (bucket_id, key, storage_class, tier, days, requested_at, ready_by, requested_by)
         values (?, ?, ?, ?, ?, ?, ?, ?)
         on conflict(bucket_id, key) do update set storage_class = excluded.storage_class, tier = excluded.tier, days = excluded.days,
           requested_at = excluded.requested_at, ready_by = excluded.ready_by, requested_by = excluded.requested_by,
           done_at = null, expires_at = null, notified_at = null, checked_at = null`,
      )
      .run(bucket.id, t.key, t.storageClass, useTier, days, now(), ready, by);
    requested++;
  }
  return { requested, already, readyBy: readyBy || null, days };
}

function comingBackUnder(bucketId: number, key: string): Set<string> {
  const rows = getDb().prepare("select key from restore_requests where bucket_id = ? and key >= ? and key < ? and done_at is null").all(bucketId, key, rangeEnd(key)) as { key: string }[];
  return new Set(rows.map((r) => r.key));
}

export function bringBackPlan(bucket: BucketRow, key: string) {
  validateKey(key);
  if (!isFolderKey(key)) throw badRequest("Pick a folder.");
  const targets = indexedTargets(bucket, key);
  const archive = targets.filter((t) => t.storageClass === "GLACIER");
  const freeze = targets.filter((t) => t.storageClass === "DEEP_ARCHIVE");
  const sum = (list: Target[]) => ({ files: list.length, bytes: list.reduce((a, t) => a + t.size, 0) });
  const onTheWay = comingBackUnder(bucket.id, key);
  const restoring = { n: onTheWay.size };
  const tiers: Tier[] = archive.length ? ["Expedited", "Standard", "Bulk"] : ["Standard", "Bulk"];
  const options = tiers.map((tier) => {
    const all = [...archive, ...freeze];
    const asked = all.filter((t) => !onTheWay.has(t.key));
    const hours = Math.max(0, ...all.map((t) => speedOf(t.storageClass, tier).speed.hours));
    const usd = asked.reduce((a, t) => a + bringBackUsd(t.storageClass, tier, t.size), 0);
    const freezeUsd = asked.filter((t) => t.storageClass === "DEEP_ARCHIVE").reduce((a, t) => a + bringBackUsd(t.storageClass, tier, t.size), 0);
    return { tier, hours, cost: cents(usd), freezeCost: cents(freezeUsd), readyBy: now() + hours * 3600_000 };
  });
  const prot = getProtection();
  return {
    key,
    name: nameOf(key),
    files: targets.length,
    archive: sum(archive),
    freeze: sum(freeze),
    restoring: restoring.n,
    options,
    askOverUsd: prot.askFreeze ? prot.askFreezeUsd : null,
    tooMany: targets.length > MAX_FILES,
    maxFiles: MAX_FILES,
    canNotify: mailEnabled(),
  };
}

export async function pendingBringBacks(getBucketById: (id: number) => BucketRow | null) {
  const rows = getDb()
    .prepare("select * from restore_requests where done_at is null or expires_at is null or expires_at > ? order by requested_at desc limit 200")
    .all(now()) as RestoreRow[];
  const out: (ReturnType<typeof restoreJson> & { bucketId: number })[] = [];
  let checks = 0;
  for (const r of rows) {
    let next: RestoreRow | null = r;
    const bucket = getBucketById(r.bucket_id);
    if (!bucket) continue;
    if (!r.done_at && (r.checked_at ?? 0) < now() - 60_000 && checks < 10) {
      checks++;
      next = await refreshRow(bucket, r).catch(() => r);
    }
    if (next) out.push({ ...restoreJson(next), bucketId: r.bucket_id });
  }
  return out;
}

function rowFor(bucketId: number, key: string): RestoreRow | null {
  return (getDb().prepare("select * from restore_requests where bucket_id = ? and key = ?").get(bucketId, key) as RestoreRow | undefined) ?? null;
}

async function refreshRow(bucket: BucketRow, r: RestoreRow): Promise<RestoreRow | null> {
  const h = await headObject(bucket, r.key);
  const state = restoreStateOf(h?.storageClass ?? null, h?.restore ?? null);
  if (!h || state === "none" || state === "archived") {
    getDb().prepare("delete from restore_requests where bucket_id = ? and key = ?").run(bucket.id, r.key);
    return null;
  }
  const done = state === "restored" ? (r.done_at ?? now()) : null;
  const expires = parseExpiry(h.restore);
  getDb().prepare("update restore_requests set done_at = ?, expires_at = ?, checked_at = ? where bucket_id = ? and key = ?").run(done, expires, now(), bucket.id, r.key);
  return { ...r, done_at: done, expires_at: expires, checked_at: now() };
}

export async function restoreStatus(bucket: BucketRow, key: string) {
  validateKey(key);
  const h = await headObject(bucket, key);
  if (!h) throw notFound("This file isn't in your storage any more.");
  const state = restoreStateOf(h.storageClass, h.restore);
  let row = rowFor(bucket.id, key);
  if (row) row = await refreshRow(bucket, row);
  const speeds = ARCHIVED.has(h.storageClass) ? speedsFor(h.storageClass, h.size) : [];
  return {
    key,
    name: nameOf(key),
    place: placeOf(h.storageClass),
    state,
    size: h.size,
    readyBy: row && !row.done_at ? row.ready_by : null,
    expiresAt: parseExpiry(h.restore),
    days: row?.days ?? null,
    tier: row?.tier ?? null,
    notify: !!row?.notify_email,
    speeds,
    lockedUntil: lockedUntil(bucket.id, key),
    canNotify: mailEnabled(),
  };
}

export async function folderStatus(bucket: BucketRow, prefix: string) {
  const rows = (
    getDb()
      .prepare("select * from restore_requests where bucket_id = ? and key >= ? and key < ? order by requested_at desc")
      .all(bucket.id, prefix, rangeEnd(prefix)) as RestoreRow[]
  ).filter((r) => !r.key.slice(prefix.length).includes("/"));
  const fresh: RestoreRow[] = [];
  let checks = 0;
  for (const r of rows) {
    if (r.done_at && r.expires_at && r.expires_at < now()) {
      getDb().prepare("delete from restore_requests where bucket_id = ? and key = ?").run(bucket.id, r.key);
      continue;
    }
    const stale = !r.done_at && (r.checked_at ?? 0) < now() - 60_000;
    if (stale && checks < 20) {
      checks++;
      const next = await refreshRow(bucket, r).catch(() => r);
      if (next) fresh.push(next);
    } else fresh.push(r);
  }
  return {
    restores: fresh.map(restoreJson),
    locks: locksIn(bucket.id, prefix).filter((l) => !l.key.slice(prefix.length).includes("/")),
    canNotify: mailEnabled(),
  };
}

export function notifyWhenBack(bucket: BucketRow, key: string, email: string) {
  const r = getDb()
    .prepare("update restore_requests set notify_email = ? where bucket_id = ? and key = ? and done_at is null")
    .run(email, bucket.id, key);
  if (!r.changes) throw conflict("This file isn’t on its way back, so there’s nothing to wait for.", "not_restoring");
  return { notify: true };
}

export async function checkRestores(getBucketById: (id: number) => BucketRow) {
  if (!mailEnabled()) return;
  const rows = getDb()
    .prepare("select * from restore_requests where notify_email is not null and notified_at is null and (checked_at is null or checked_at < ?) limit 20")
    .all(now() - 10 * 60_000) as RestoreRow[];
  for (const r of rows) {
    const next = await Promise.resolve().then(() => refreshRow(getBucketById(r.bucket_id), r)).catch(() => null);
    if (!next?.done_at) continue;
    const until = next.expires_at ? ` until ${formatWhen(next.expires_at, { timeZone: tz(), style: "sentence" })}` : "";
    const sent = await sendMail(
      r.notify_email!,
      `${nameOf(r.key)} is back`,
      `${nameOf(r.key)} is ready to open${until}. After that it goes back to ${PLACE_NAME[placeOf(r.storage_class) as Place] ?? "Archive"}.\n\n${publicUrl()}`,
    );
    if (sent) getDb().prepare("update restore_requests set notified_at = ? where bucket_id = ? and key = ?").run(now(), r.bucket_id, r.key);
  }
}

const LOCK_UNAVAILABLE =
  "This storage wasn’t set up to allow locks. Locking only works on storage that had locking turned on when it was created, so make a new storage with locking on and keep files you want locked there.";

function lockUnavailable(err: unknown) {
  const e = err as { name?: string; message?: string };
  return e.name === "ObjectLockConfigurationNotFoundError" || (e.name === "InvalidRequest" && /object lock/i.test(e.message ?? ""));
}

const lockReason = (bucket: BucketRow) => (bucket.endpoint ? NO_LOCK_ON_R2 : LOCK_UNAVAILABLE);

async function lockAvailable(bucket: BucketRow): Promise<boolean> {
  if (bucket.endpoint) return false;
  try {
    const r = await s3(bucket).send(new GetObjectLockConfigurationCommand({ Bucket: bucket.name }));
    return r.ObjectLockConfiguration?.ObjectLockEnabled === "Enabled";
  } catch (err) {
    if (lockUnavailable(err)) return false;
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
}

function lockPlan(bucket: BucketRow, prefix: string) {
  const targets = indexedTargets(bucket, prefix);
  const locks = new Map(locksIn(bucket.id, prefix).map((l) => [l.key, l.until]));
  const locked = targets.filter((t) => locks.has(t.key));
  return {
    files: targets.length,
    bytes: targets.reduce((a, t) => a + t.size, 0),
    locked: locked.length,
    lockedUntil: locked.length ? Math.max(...locked.map((t) => locks.get(t.key)!)) : null,
    tooMany: targets.length > MAX_FILES,
    maxFiles: MAX_FILES,
  };
}

export async function lockFolderStatus(bucket: BucketRow, prefix: string) {
  const available = await lockAvailable(bucket);
  return { available, until: null, mode: null, reason: available ? null : lockReason(bucket), folder: true as const, ...lockPlan(bucket, prefix) };
}

export async function lockFolder(bucket: BucketRow, prefix: string, until: number, by: string) {
  if (!Number.isFinite(until) || until < now() + 3600_000) throw badRequest("Pick a date after today.");
  if (until > now() + LOCK_MAX_YEARS * 365.25 * 86400_000) throw badRequest(`Pick a date within ${LOCK_MAX_YEARS} years.`);
  if (!(await lockAvailable(bucket))) throw conflict(lockReason(bucket), "lock_unavailable");
  const targets = await liveTargets(bucket, prefix);
  if (!targets.length) throw conflict("This folder has no files to lock yet.", "empty_folder");
  let locked = 0;
  let longer = 0;
  let bytes = 0;
  const todo = targets.filter((t) => {
    const existing = lockedUntil(bucket.id, t.key);
    if (existing && existing >= until) {
      longer++;
      return false;
    }
    return true;
  });
  try {
    await pool(todo, 4, async (t) => {
      await s3(bucket).send(new PutObjectRetentionCommand({ Bucket: bucket.name, Key: t.key, Retention: { Mode: "COMPLIANCE", RetainUntilDate: new Date(until) } }));
      saveLock(bucket.id, t.key, "COMPLIANCE", until, by);
      locked++;
      bytes += t.size;
    });
  } catch (err) {
    if (lockUnavailable(err)) throw conflict(LOCK_UNAVAILABLE, "lock_unavailable");
    throw new HttpError(502, `${s3ErrorMessage(err)}${locked ? ` ${plural(locked, "file")} ${locked === 1 ? "was" : "were"} locked before it stopped.` : ""}`, "s3_error", { locked });
  }
  return { until, locked, longer, files: targets.length, bytes };
}

export async function lockStatus(bucket: BucketRow, key: string) {
  validateKey(key);
  if (isFolderKey(key)) return lockFolderStatus(bucket, key);
  if (bucket.endpoint) return { available: false, until: null, mode: null, reason: NO_LOCK_ON_R2 };
  try {
    const r = await s3(bucket).send(new GetObjectRetentionCommand({ Bucket: bucket.name, Key: key }));
    const until = r.Retention?.RetainUntilDate ? new Date(r.Retention.RetainUntilDate).getTime() : null;
    if (until && until > now()) saveLock(bucket.id, key, r.Retention?.Mode ?? "COMPLIANCE", until, null);
    return { available: true, until: until && until > now() ? until : null, mode: r.Retention?.Mode ?? null, reason: null };
  } catch (err) {
    const name = (err as { name?: string }).name;
    if (name === "NoSuchObjectLockConfiguration") return { available: true, until: null, mode: null, reason: null };
    if (name === "NoSuchKey" || name === "NotFound") throw notFound("This file isn't in your storage any more.");
    if (lockUnavailable(err)) return { available: false, until: null, mode: null, reason: LOCK_UNAVAILABLE };
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
}

function saveLock(bucketId: number, key: string, mode: string, until: number, by: string | null) {
  getDb()
    .prepare(
      `insert into file_locks (bucket_id, key, mode, until, locked_at, locked_by) values (?, ?, ?, ?, ?, ?)
       on conflict(bucket_id, key) do update set mode = excluded.mode, until = excluded.until, locked_by = coalesce(excluded.locked_by, file_locks.locked_by)`,
    )
    .run(bucketId, key, mode, until, now(), by);
}

export async function lockFile(bucket: BucketRow, key: string, until: number, by: string) {
  validateKey(key);
  if (isFolderKey(key)) return lockFolder(bucket, key, until, by);
  if (bucket.endpoint) throw conflict(NO_LOCK_ON_R2, "lock_unavailable");
  if (!Number.isFinite(until) || until < now() + 3600_000) throw badRequest("Pick a date after today.");
  if (until > now() + LOCK_MAX_YEARS * 365.25 * 86400_000) throw badRequest(`Pick a date within ${LOCK_MAX_YEARS} years.`);
  const existing = lockedUntil(bucket.id, key);
  if (existing && until < existing) throw conflict(`It’s already locked until ${dayText(existing)}. A lock can be made longer, never shorter.`, "lock_shorter");
  try {
    await s3(bucket).send(new PutObjectRetentionCommand({ Bucket: bucket.name, Key: key, Retention: { Mode: "COMPLIANCE", RetainUntilDate: new Date(until) } }));
  } catch (err) {
    const name = (err as { name?: string }).name;
    if (name === "NoSuchKey" || name === "NotFound") throw notFound("This file isn't in your storage any more.");
    if (lockUnavailable(err)) throw conflict(LOCK_UNAVAILABLE, "lock_unavailable");
    throw new HttpError(502, s3ErrorMessage(err), "s3_error");
  }
  saveLock(bucket.id, key, "COMPLIANCE", until, by);
  return { until };
}

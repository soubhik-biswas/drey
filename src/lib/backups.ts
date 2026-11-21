import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { DeleteObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { getDb, getMeta, now, setMeta } from "./db";
import { dataDir } from "./config";
import { badRequest, HttpError, notFound } from "./errors";
import { getBucket, listBuckets } from "./buckets";
import { s3, s3ErrorMessage } from "./s3";
import { getSettings } from "./settings";
import { logActivity } from "./activity";
import { ancestorsOf, HIDDEN_PREFIX, isHidden } from "./paths";

export const BACKUP_PREFIX = HIDDEN_PREFIX + "backups/";
const NAME = /^drey-\d{8}-\d{6}(-\d+)?\.db$/;

export type BackupSettings = { nightly: boolean; hour: number; keep: number; storeIn: number | null };

export function getBackupSettings(): BackupSettings {
  const hour = Number(getMeta("backup_hour"));
  const storeIn = Number(getMeta("backup_store_in"));
  return {
    nightly: getMeta("backup_nightly") !== "off",
    hour: Number.isInteger(hour) && hour >= 0 && hour <= 23 && getMeta("backup_hour") !== null ? hour : 2,
    keep: Number(getMeta("backup_keep")) || 14,
    storeIn: storeIn > 0 ? storeIn : null,
  };
}

export function updateBackupSettings(body: Record<string, unknown>): BackupSettings {
  if ("nightly" in body) {
    if (typeof body.nightly !== "boolean") throw badRequest("Expected on or off.");
    setMeta("backup_nightly", body.nightly ? "on" : "off");
  }
  if ("hour" in body) {
    const h = Number(body.hour);
    if (!Number.isInteger(h) || h < 0 || h > 23) throw badRequest("Pick an hour of the day.");
    setMeta("backup_hour", String(h));
  }
  if ("keep" in body) {
    const k = Number(body.keep);
    if (!Number.isInteger(k) || k < 1 || k > 365) throw badRequest("Keep between 1 and 365 backups.");
    setMeta("backup_keep", String(k));
  }
  if ("storeIn" in body) {
    if (body.storeIn === null) setMeta("backup_store_in", "");
    else {
      const id = Number(body.storeIn);
      if (!Number.isInteger(id) || id < 1) throw badRequest("Pick a storage to keep copies in.");
      getBucket(id);
      setMeta("backup_store_in", String(id));
    }
  }
  return getBackupSettings();
}

export type BackupRow = {
  id: number;
  file: string;
  size: number;
  created_at: number;
  reason: "scheduled" | "manual";
  stored_bucket_id: number | null;
  stored_key: string | null;
  store_error: string | null;
};

export const backupDir = () => {
  const dir = path.join(dataDir(), "backups");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
};

export function listBackups(): BackupRow[] {
  return getDb().prepare("select * from db_backups order by created_at desc, id desc").all() as BackupRow[];
}

function stamp(ms: number) {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

let running: Promise<BackupRow> | null = null;

export function createBackup(reason: "scheduled" | "manual"): Promise<BackupRow> {
  if (running) return running;
  running = makeBackup(reason).finally(() => (running = null));
  return running;
}

async function makeBackup(reason: "scheduled" | "manual"): Promise<BackupRow> {
  const at = now();
  const dir = backupDir();
  let file = `drey-${stamp(at)}.db`;
  for (let n = 2; fs.existsSync(path.join(dir, file)); n++) file = `drey-${stamp(at)}-${n}.db`;
  const full = path.join(dir, file);
  getDb().prepare("vacuum into ?").run(full);
  fs.chmodSync(full, 0o600);
  const size = fs.statSync(full).size;
  const info = getDb().prepare("insert into db_backups (file, size, created_at, reason) values (?, ?, ?, ?)").run(file, size, at, reason);
  const id = Number(info.lastInsertRowid);
  const target = getBackupSettings().storeIn;
  if (target) {
    try {
      const bucket = getBucket(target);
      const key = BACKUP_PREFIX + file;
      await s3(bucket).send(new PutObjectCommand({ Bucket: bucket.name, Key: key, Body: fs.readFileSync(full), ContentType: "application/vnd.sqlite3" }));
      getDb().prepare("update db_backups set stored_bucket_id = ?, stored_key = ? where id = ?").run(bucket.id, key, id);
    } catch (err) {
      getDb().prepare("update db_backups set store_error = ? where id = ?").run(err instanceof HttpError ? err.message : s3ErrorMessage(err), id);
    }
  }
  await prune(getBackupSettings().keep);
  logActivity(null, "backup.create", null, null, { reason, size });
  return getDb().prepare("select * from db_backups where id = ?").get(id) as BackupRow;
}

async function prune(keep: number) {
  const old = listBackups().slice(keep);
  for (const b of old) {
    fs.rmSync(path.join(backupDir(), b.file), { force: true });
    if (b.stored_bucket_id && b.stored_key) {
      try {
        const bucket = getBucket(b.stored_bucket_id);
        await s3(bucket).send(new DeleteObjectCommand({ Bucket: bucket.name, Key: b.stored_key }));
      } catch {}
    }
    getDb().prepare("delete from db_backups where id = ?").run(b.id);
  }
}

export function backupPath(name: string): string {
  if (!NAME.test(name)) throw notFound("That backup isn't known.");
  const row = getDb().prepare("select file from db_backups where file = ?").get(name);
  const full = path.join(backupDir(), name);
  if (!row || !fs.existsSync(full)) throw notFound("That backup isn't on this machine any more.");
  return full;
}

function zoneDay(ms: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

export function scheduledBackupDue(at = now()): boolean {
  const s = getBackupSettings();
  if (!s.nightly) return false;
  const tz = getSettings().timeZone;
  const today = zoneDay(at, tz);
  if (today.hour < s.hour) return false;
  const last = getDb().prepare("select created_at from db_backups where reason = 'scheduled' order by created_at desc limit 1").get() as { created_at: number } | undefined;
  return !last || zoneDay(last.created_at, tz).day !== today.day;
}

export async function runScheduledBackup(): Promise<BackupRow | null> {
  if (!scheduledBackupDue()) return null;
  return createBackup("scheduled");
}

export type DrillBucket = {
  id: number;
  name: string;
  found: { files: number; folders: number; bytes: number };
  indexed: { files: number; folders: number; bytes: number };
  match: boolean;
  error?: string;
};
export type DrillRow = { id: number; started_at: number; finished_at: number | null; state: "running" | "passed" | "differs" | "failed"; result: string | null; error: string | null };

let drilling: Promise<DrillRow> | null = null;

export function latestDrill(): DrillRow | null {
  return (getDb().prepare("select * from rebuild_drills order by id desc limit 1").get() as DrillRow | undefined) ?? null;
}

export function currentDrill(): Promise<DrillRow> | null {
  return drilling;
}

export function startDrill(): { drill: DrillRow; done: Promise<DrillRow> } {
  if (drilling) return { drill: latestDrill()!, done: drilling };
  getDb().prepare("update rebuild_drills set state = 'failed', finished_at = ?, error = 'Drey restarted during the drill.' where state = 'running'").run(now());
  const info = getDb().prepare("insert into rebuild_drills (started_at, state) values (?, 'running')").run(now());
  const id = Number(info.lastInsertRowid);
  drilling = runDrill(id).finally(() => (drilling = null));
  return { drill: latestDrill()!, done: drilling };
}

async function runDrill(id: number): Promise<DrillRow> {
  const file = path.join(os.tmpdir(), `drey-drill-${crypto.randomBytes(6).toString("hex")}.db`);
  const temp = new DatabaseSync(file);
  const results: DrillBucket[] = [];
  try {
    temp.exec(`
      pragma journal_mode = off; pragma synchronous = off;
      create table objects (bucket_id integer not null, key text not null, size integer not null, primary key (bucket_id, key)) without rowid;
      create table folders (bucket_id integer not null, prefix text not null, primary key (bucket_id, prefix)) without rowid;
    `);
    const addObject = temp.prepare("insert or replace into objects (bucket_id, key, size) values (?, ?, ?)");
    const addFolder = temp.prepare("insert or ignore into folders (bucket_id, prefix) values (?, ?)");
    for (const bucket of listBuckets()) {
      let error: string | undefined;
      let open = false;
      try {
        const client = s3(bucket);
        let token: string | undefined;
        do {
          const page = await client.send(new ListObjectsV2Command({ Bucket: bucket.name, ContinuationToken: token, MaxKeys: 1000 }));
          temp.exec("begin");
          open = true;
          for (const o of page.Contents ?? []) {
            const key: string | undefined = o.Key;
            if (!key || isHidden(key)) continue;
            for (const a of ancestorsOf(key)) addFolder.run(bucket.id, a);
            if (key.endsWith("/")) addFolder.run(bucket.id, key);
            else addObject.run(bucket.id, key, o.Size ?? 0);
          }
          temp.exec("commit");
          open = false;
          token = page.IsTruncated ? page.NextContinuationToken : undefined;
        } while (token);
      } catch (err) {
        if (open) temp.exec("rollback");
        error = s3ErrorMessage(err);
      }
      const f = temp.prepare("select count(*) as files, coalesce(sum(size), 0) as bytes from objects where bucket_id = ?").get(bucket.id) as { files: number; bytes: number };
      const fd = temp.prepare("select count(*) as n from folders where bucket_id = ?").get(bucket.id) as { n: number };
      const i = getDb().prepare("select count(*) as files, coalesce(sum(size), 0) as bytes from objects where bucket_id = ?").get(bucket.id) as { files: number; bytes: number };
      const id2 = getDb().prepare("select count(*) as n from folders where bucket_id = ?").get(bucket.id) as { n: number };
      const found = { files: f.files, folders: fd.n, bytes: f.bytes };
      const indexed = { files: i.files, folders: id2.n, bytes: i.bytes };
      results.push({
        id: bucket.id,
        name: bucket.name,
        found,
        indexed,
        match: !error && found.files === indexed.files && found.folders === indexed.folders && found.bytes === indexed.bytes,
        ...(error ? { error } : {}),
      });
    }
    const state = results.some((r) => r.error) ? "failed" : results.every((r) => r.match) ? "passed" : "differs";
    getDb()
      .prepare("update rebuild_drills set state = ?, finished_at = ?, result = ?, error = ? where id = ?")
      .run(state, now(), JSON.stringify(results), results.find((r) => r.error)?.error ?? null, id);
    logActivity(null, "drill.run", null, null, { state, files: results.reduce((a, r) => a + r.found.files, 0) });
  } catch (err) {
    getDb().prepare("update rebuild_drills set state = 'failed', finished_at = ?, result = ?, error = ? where id = ?").run(now(), JSON.stringify(results), (err as Error).message, id);
  } finally {
    temp.close();
    fs.rmSync(file, { force: true });
  }
  return getDb().prepare("select * from rebuild_drills where id = ?").get(id) as DrillRow;
}

export function publicDrill(d: DrillRow | null) {
  if (!d) return null;
  let buckets: DrillBucket[] = [];
  try {
    buckets = d.result ? JSON.parse(d.result) : [];
  } catch {}
  return { id: d.id, startedAt: d.started_at, finishedAt: d.finished_at, state: d.state, error: d.error, buckets };
}

export function publicBackup(b: BackupRow) {
  return {
    file: b.file,
    size: b.size,
    createdAt: b.created_at,
    reason: b.reason,
    stored: b.stored_key ? { bucketId: b.stored_bucket_id, path: b.stored_key } : null,
    storeError: b.store_error,
  };
}

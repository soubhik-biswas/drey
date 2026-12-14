import fs from "node:fs";
import path from "node:path";
import { ListObjectsV2Command } from "@aws-sdk/client-s3";
import { getDb, now } from "./db";
import { dataDir, scanEveryMs, thumbnailsEnabled } from "./config";
import { errorCode, listBuckets, markReachable } from "./buckets";
import { s3, s3ErrorMessage, type BucketRow } from "./s3";
import { isScanning } from "./indexer";
import { workerInfo } from "./worker";
import { getSettings } from "./settings";
import { pendingDeliveryCount } from "./webhooks";
import { indexAge } from "./index-age";
import { whereStored } from "./r2";

export type Tone = "ok" | "warn" | "bad" | "busy" | "idle";
export type StatusCheck = { id: string; group: "app" | "storage"; label: string; tone: Tone; state: string; note: string; at?: number | null; atLabel?: string; fix?: { label: string; href: string } };

const STATE: Record<Tone, string> = { ok: "Working", warn: "Needs you", bad: "Down", busy: "Working", idle: "Off" };
const GB = 1024 ** 3;

const check = (c: Omit<StatusCheck, "state"> & { state?: string }): StatusCheck => ({ ...c, state: c.state ?? STATE[c.tone] });

export function bytesText(n: number): string {
  if (n >= 1024 ** 4) return `${(n / 1024 ** 4).toFixed(1)} TB`;
  if (n >= GB) return `${(n / GB).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

function fileSize(file: string) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

function databaseCheck(): StatusCheck {
  const started = performance.now();
  try {
    const db = getDb();
    db.prepare("select count(*) from users").get();
    const ms = Math.round(performance.now() - started);
    const file = process.env.DREY_DB_FILE || path.join(dataDir(), "drey.db");
    const size = fileSize(file) + fileSize(file + "-wal");
    return check({ id: "database", group: "app", label: "Database", tone: ms > 500 ? "warn" : "ok", state: ms > 500 ? "Slow" : undefined, note: `${bytesText(size)} · answered in ${ms} ms` });
  } catch (err) {
    return check({ id: "database", group: "app", label: "Database", tone: "bad", note: `Couldn't read it: ${(err as Error).message}` });
  }
}

function diskCheck(): StatusCheck {
  try {
    const st = fs.statfsSync(dataDir());
    const free = st.bavail * st.bsize;
    const total = st.blocks * st.bsize;
    const share = total ? free / total : 1;
    const note = `${bytesText(free)} free of ${bytesText(total)} where Drey keeps its database and thumbnails`;
    if (free < 512 * 1024 ** 2 || share < 0.02) return check({ id: "disk", group: "app", label: "Disk space", tone: "bad", state: "Almost full", note });
    if (free < 2 * GB || share < 0.1) return check({ id: "disk", group: "app", label: "Disk space", tone: "warn", state: "Running low", note });
    return check({ id: "disk", group: "app", label: "Disk space", tone: "ok", note });
  } catch (err) {
    return check({ id: "disk", group: "app", label: "Disk space", tone: "warn", state: "Unknown", note: `Couldn't measure the data folder: ${(err as Error).message}` });
  }
}

function count(sql: string): number {
  return (getDb().prepare(sql).get() as { n: number }).n;
}

function workerCheck(): StatusCheck {
  const w = workerInfo();
  const queue: string[] = [];
  const thumbs = thumbnailsEnabled() ? count("select count(*) as n from objects where thumb is null and kind in ('image', 'video', 'pdf')") : 0;
  if (thumbs) queue.push(`${thumbs.toLocaleString("en-GB")} thumbnails`);
  const s = getSettings().addons;
  const reading = s.search && !s.searchPaused ? count("select count(*) as n from objects where content_state is null and kind in ('text', 'pdf', 'document')") : 0;
  if (reading) queue.push(`${reading.toLocaleString("en-GB")} files to read for search`);
  const hooks = pendingDeliveryCount();
  if (hooks) queue.push(`${hooks} webhook ${hooks === 1 ? "delivery" : "deliveries"}`);
  const waiting = queue.length ? `Waiting: ${queue.join(", ")}` : "Nothing waiting";
  if (!w.running) {
    return check({ id: "worker", group: "app", label: "Background worker", tone: "idle", note: `Turned off on this server (DREY_WORKER=off). ${waiting}.` });
  }
  if (w.lastError && w.lastError.at > (w.lastTickAt ?? 0) - 60_000 && w.lastError.at > now() - 15 * 60_000) {
    return check({ id: "worker", group: "app", label: "Background worker", tone: "warn", state: "Hit a problem", note: `${w.lastError.message} · ${waiting}`, at: w.lastError.at, atLabel: "Last problem" });
  }
  const last = w.lastTickAt ?? w.startedAt ?? now();
  if (now() - last > 10 * 60_000) {
    return check({ id: "worker", group: "app", label: "Background worker", tone: "warn", state: "Stuck", note: `Hasn't finished a round in ${Math.round((now() - last) / 60_000)} minutes. Restart Drey if this stays. ${waiting}.`, at: last, atLabel: "Last round" });
  }
  return check({ id: "worker", group: "app", label: "Background worker", tone: w.busy || queue.length ? "busy" : "ok", note: waiting });
}

function serverCheck(): StatusCheck {
  const up = process.uptime();
  const mem = process.memoryUsage().rss;
  const days = Math.floor(up / 86400);
  const hours = Math.floor((up % 86400) / 3600);
  const mins = Math.floor((up % 3600) / 60);
  const upText = days ? `${days} ${days === 1 ? "day" : "days"}` : hours ? `${hours} ${hours === 1 ? "hour" : "hours"}` : `${Math.max(1, mins)} ${mins === 1 ? "minute" : "minutes"}`;
  return check({ id: "server", group: "app", label: "Server", tone: "ok", note: `Up ${upText} · using ${bytesText(mem)} of memory` });
}

async function storageCheck(b: BucketRow): Promise<StatusCheck> {
  const label = `${b.name} storage`;
  const started = performance.now();
  try {
    await Promise.race([
      s3(b).send(new ListObjectsV2Command({ Bucket: b.name, MaxKeys: 1 })),
      new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error("No answer within 8 seconds."), { name: "Timeout" })), 8000).unref?.()),
    ]);
    const ms = Math.round(performance.now() - started);
    markReachable(b.id, true);
    return check({ id: `storage-${b.id}`, group: "storage", label, tone: ms > 3000 ? "warn" : "ok", state: ms > 3000 ? "Slow" : undefined, note: `${whereStored(b.region)} · answered in ${ms} ms` });
  } catch (err) {
    const message = (err as Error).name === "Timeout" ? "No answer within 8 seconds." : s3ErrorMessage(err);
    markReachable(b.id, false, message, errorCode(err));
    const since = (getDb().prepare("select last_error_at from buckets where id = ?").get(b.id) as { last_error_at: number | null } | undefined)?.last_error_at;
    return check({ id: `storage-${b.id}`, group: "storage", label, tone: "bad", state: "Can't reach", note: message, at: since ?? null, atLabel: "Since", fix: { label: "Check storage", href: "/settings/storage" } });
  }
}

function scanCheck(b: BucketRow): StatusCheck {
  const row = getDb().prepare("select * from buckets where id = ?").get(b.id) as BucketRow;
  const label = `${b.name} index`;
  const id = `scan-${b.id}`;
  if (row.scan_state === "running" || isScanning(b.id)) {
    return check({ id, group: "storage", label, tone: "busy", state: "Reading", note: `Reading your storage · ${row.scan_listed.toLocaleString("en-GB")} files so far`, at: row.scan_started_at, atLabel: "Started" });
  }
  if (row.scan_error) {
    return check({ id, group: "storage", label, tone: "warn", state: "Last read failed", note: row.scan_error, at: row.scan_finished_at, atLabel: "Tried", fix: { label: "Check storage", href: "/settings/storage" } });
  }
  if (!row.scan_finished_at) return check({ id, group: "storage", label, tone: "warn", state: "Not read yet", note: "Drey hasn't finished reading this storage yet.", fix: { label: "Check storage", href: "/settings/storage" } });
  const every = row.scan_every_min ? row.scan_every_min * 60_000 : scanEveryMs();
  const age = indexAge(row.scan_finished_at, every, now());
  return check({
    id,
    group: "storage",
    label,
    tone: age.tone,
    state: age.state,
    note: age.note,
    at: age.showLastRead ? row.scan_finished_at : null,
    atLabel: "Last read",
    fix: age.stale ? { label: "Check storage", href: "/settings/storage" } : undefined,
  });
}

export async function runStatus() {
  const buckets = listBuckets();
  const app = [serverCheck(), databaseCheck(), diskCheck(), workerCheck()];
  const storage = (await Promise.all(buckets.map(async (b) => [await storageCheck(b), scanCheck(b)]))).flat();
  const checks = [...app, ...storage];
  const rank: Record<Tone, number> = { bad: 3, warn: 2, busy: 1, ok: 0, idle: 0 };
  const worst = checks.reduce((m, c) => Math.max(m, rank[c.tone]), 0);
  return { checkedAt: now(), overall: worst === 3 ? "bad" : worst === 2 ? "warn" : "ok", checks, storageCount: buckets.length };
}

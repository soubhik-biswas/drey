import fs from "node:fs";
import { route, strList, type Ctx } from "../http";
import { requireOwner, requireRole } from "@/lib/access";
import { getBucket, listBuckets } from "@/lib/buckets";
import { badRequest } from "@/lib/errors";
import { logActivity } from "@/lib/activity";
import { isScanning } from "@/lib/indexer";
import { mailEnabled } from "@/lib/mail";
import { budgetStatus, costHistory, estimate, getProtection, measureDelete, monthKey, monthProgress, PRICES_AS_OF, priceTable, recordMonth, updateProtection } from "@/lib/cost";
import { measuredUsage } from "@/lib/usage";
import { getCurrency } from "@/lib/currency";
import { getSettings } from "@/lib/settings";
import {
  BACKUP_PREFIX,
  backupPath,
  createBackup,
  getBackupSettings,
  latestDrill,
  listBackups,
  nextScheduledBackup,
  publicBackup,
  publicDrill,
  startDrill,
  updateBackupSettings,
} from "@/lib/backups";

route("GET", "/cost", (ctx) => {
  requireOwner(ctx.principal);
  const est = estimate();
  recordMonth(est);
  const progress = monthProgress();
  const buckets = listBuckets();
  return {
    asOf: PRICES_AS_OF,
    currency: "USD",
    month: monthKey(),
    monthDay: progress.day,
    monthDays: progress.days,
    usd: est.usd,
    soFarUsd: est.usd * progress.fraction,
    allReadyUsd: est.allReadyUsd,
    bytes: est.bytes,
    buckets: est.buckets,
    scanning: buckets.some((b) => isScanning(b.id) || b.scan_state === "running"),
    neverScanned: buckets.filter((b) => !b.last_good_scan_at).map((b) => b.name),
    history: costHistory(6),
    budget: budgetStatus(est),
    measured: { requests: true, transfer: true },
    usage: measuredUsage(),
    prices: priceTable(),
    displayCurrency: getCurrency(),
  };
});

route("GET", "/cost/status", (ctx) => {
  requireOwner(ctx.principal);
  return budgetStatus();
});

route("GET", "/protection", (ctx) => {
  requireOwner(ctx.principal);
  return { protection: getProtection(), budget: budgetStatus(), mailEnabled: mailEnabled(), currency: getCurrency() };
});

route("PATCH", "/protection", (ctx) => {
  requireOwner(ctx.principal);
  const protection = updateProtection(ctx.body);
  logActivity(ctx.principal, "protection.update", null, null, { fields: Object.keys(ctx.body).slice(0, 10) });
  return { protection, budget: budgetStatus(), mailEnabled: mailEnabled(), currency: getCurrency() };
});

route("POST", "/files/delete-check", (ctx) => {
  const id = Number(ctx.body.bucket);
  if (!Number.isInteger(id) || id < 1) throw badRequest("Missing bucket.");
  const bucket = getBucket(id);
  const keys = strList(ctx.body.keys);
  if (keys.length > 100_000) throw badRequest("Pick fewer items.");
  for (const k of keys) requireRole(ctx.principal, bucket.id, k, "modify");
  return measureDelete(bucket.id, keys, { folderRule: ctx.principal.type !== "token" });
});

function safetyJson() {
  const settings = getBackupSettings();
  return {
    settings,
    timeZone: getSettings().timeZone,
    nextRun: nextScheduledBackup(),
    storagePath: BACKUP_PREFIX,
    storage: listBuckets().map((b) => ({ id: b.id, name: b.name })),
    backups: listBackups().map(publicBackup),
    drill: publicDrill(latestDrill()),
  };
}

route("GET", "/safety", (ctx) => {
  requireOwner(ctx.principal);
  return safetyJson();
});

route("PATCH", "/safety", (ctx) => {
  requireOwner(ctx.principal);
  updateBackupSettings(ctx.body);
  logActivity(ctx.principal, "backup.settings");
  return safetyJson();
});

route("POST", "/safety/backups", async (ctx) => {
  requireOwner(ctx.principal);
  const backup = await createBackup("manual");
  return { backup: publicBackup(backup), ...safetyJson() };
});

route("GET", "/safety/backups/:name", (ctx: Ctx) => {
  requireOwner(ctx.principal);
  const full = backupPath(ctx.params.name);
  return new Response(new Uint8Array(fs.readFileSync(full)), {
    headers: {
      "Content-Type": "application/vnd.sqlite3",
      "Content-Disposition": `attachment; filename="${ctx.params.name}"`,
      "Cache-Control": "no-store",
    },
  });
});

route("POST", "/safety/drill", (ctx) => {
  requireOwner(ctx.principal);
  const { drill } = startDrill();
  logActivity(ctx.principal, "drill.start");
  return { drill: publicDrill(drill) };
});

import { getDb, now } from "./db";
import { listBuckets, getBucket } from "./buckets";
import { isScanning, startScan } from "./indexer";
import { scanEveryMs, thumbnailsEnabled } from "./config";
import { makeThumb, metaOnly, pendingMeta, pendingThumbs } from "./thumbs";
import { announceEndedShares, sendShareReminders } from "./shares";
import { sendReviewReminder } from "./access-review";
import { contentCandidates, extractContent } from "./content";
import { getSettings } from "./settings";
import { abortStaleUploads } from "./uploads";
import { notifyEndingShares } from "./notifications";
import { assignPlaces } from "./places";
import { analysePending } from "./photo-traits";
import { checkRestores } from "./storage-classes";
import { checkBudget } from "./cost";
import { runScheduledBackup } from "./backups";
import { deliverDue } from "./webhooks";
import { sendTwoStepReminders } from "./two-step-reminders";
import { flushEmails } from "./notification-mail";
import { sweepAbandonedUploads } from "./vault";
import { runDueUpdate } from "./updater";

type WorkerState = { timer: NodeJS.Timeout | null; busy: boolean; lastCleanup: number; startedAt: number; lastTickAt: number | null; lastError: { at: number; message: string } | null };

const g = globalThis as typeof globalThis & { __dreyWorker?: WorkerState };

export function startWorker() {
  if (g.__dreyWorker) return;
  g.__dreyWorker = { timer: null, busy: false, lastCleanup: 0, startedAt: now(), lastTickAt: null, lastError: null };
  for (const b of listBuckets()) {
    if (b.scan_state === "running") void startScan(b.id);
  }
  g.__dreyWorker.timer = setInterval(() => void tick(), 15_000);
  g.__dreyWorker.timer.unref?.();
}

export function stopWorker() {
  if (g.__dreyWorker?.timer) clearInterval(g.__dreyWorker.timer);
  g.__dreyWorker = undefined;
}

export function workerInfo() {
  const s = g.__dreyWorker;
  return s ? { running: true, busy: s.busy, startedAt: s.startedAt, lastTickAt: s.lastTickAt, lastError: s.lastError } : { running: false, busy: false, startedAt: null, lastTickAt: null, lastError: null };
}

export async function tick() {
  const state = g.__dreyWorker;
  if (state?.busy) return;
  if (state) state.busy = true;
  try {
    announceEndedShares();
    await deliverDue();
    await flushEmails().catch((err) => console.error("[drey] notification email:", (err as Error).message));
    if (!state || now() - state.lastCleanup > 3600_000) {
      cleanup();
      await abortStaleUploads();
      await sweepAbandonedUploads();
      await sendShareReminders();
      notifyEndingShares();
      await sendReviewReminder();
      await sendTwoStepReminders().catch((err) => console.error("[drey] two-step reminders:", (err as Error).message));
      await checkBudget().catch((err) => console.error("[drey] budget check:", (err as Error).message));
      if (state) state.lastCleanup = now();
    }
    await runScheduledBackup().catch((err) => console.error("[drey] backup:", (err as Error).message));
    runDueUpdate();
    for (const b of listBuckets()) {
      const every = b.scan_every_min ? b.scan_every_min * 60_000 : scanEveryMs();
      if (every && b.scan_state !== "running" && !isScanning(b.id) && (b.scan_finished_at ?? 0) < now() - every) void startScan(b.id);
    }
    if (thumbnailsEnabled()) {
      for (const o of pendingThumbs(4)) {
        if (isScanning(o.bucket_id)) continue;
        await makeThumb(getBucket(o.bucket_id), o);
      }
    }
    for (const o of pendingMeta(4)) await metaOnly(getBucket(o.bucket_id), o);
    await analysePending(getBucket);
    assignPlaces();
    await checkRestores(getBucket);
    if (getSettings().addons.search) {
      for (const o of contentCandidates(4)) await extractContent(getBucket(o.bucket_id), o);
    }
  } catch (err) {
    console.error("[drey] worker:", (err as Error).message);
    if (state) state.lastError = { at: now(), message: (err as Error).message };
  } finally {
    if (state) (state.busy = false), (state.lastTickAt = now());
  }
}

export function cleanup() {
  const d = getDb();
  d.prepare("delete from sessions where expires_at < ?").run(now());
  d.prepare("delete from challenges where expires_at < ?").run(now());
  d.prepare("delete from resets where expires_at < ? or used_at is not null").run(now() - 86400_000);
  d.prepare("delete from activity where at < ?").run(now() - 365 * 86400_000);
}

import { getDb, now } from "./db";
import { HttpError } from "./errors";
import { onS3Request } from "./s3";
import { budgetStatus, getProtection, monthKey, pricesFor } from "./cost";
import { getOwner } from "./auth";
import { notify } from "./notifications";
import { principalKey, principalLabel, type Principal } from "./access";

const GB = 1024 ** 3;

export type UsageKind = "get" | "put" | "sent" | "restore";

let cachedMonth = { key: "", until: 0 };

function month(): string {
  if (cachedMonth.until > now()) return cachedMonth.key;
  cachedMonth = { key: monthKey(), until: now() + 60_000 };
  return cachedMonth.key;
}

export function recordUsage(region: string, kind: UsageKind, count: number, bytes = 0, usd = 0) {
  getDb()
    .prepare(
      `insert into usage_counts (month, region, kind, count, bytes, usd) values (?, ?, ?, ?, ?, ?)
       on conflict(month, region, kind) do update set count = count + excluded.count, bytes = bytes + excluded.bytes, usd = usd + excluded.usd`,
    )
    .run(month(), region, kind, count, Math.round(bytes), usd);
}

// Amazon prices LIST, COPY and writes as the dearer request type; reads and HEADs as the cheaper one.
function requestKind(op: string): "get" | "put" | null {
  if (/^(Get|Head)/.test(op)) return "get";
  if (/^(Put|Post|List|Copy|Create|Upload|Complete)/.test(op)) return "put";
  return null;
}

onS3Request((region, op) => {
  const kind = requestKind(op);
  if (kind) recordUsage(region, kind, 1);
});

export function recordSent(region: string, files: number, bytes: number) {
  if (files > 0) recordUsage(region, "sent", files, bytes);
}

export type MeasuredRow = { kind: "sent" | "restore" | "requests"; label: string; count: number; bytes: number; usd: number };

export function measuredUsage(monthKeyValue = monthKey()) {
  const rows = getDb().prepare("select region, kind, count, bytes, usd from usage_counts where month = ?").all(monthKeyValue) as {
    region: string;
    kind: UsageKind;
    count: number;
    bytes: number;
    usd: number;
  }[];
  const out = {
    sent: { kind: "sent" as const, label: "Sent to people through links", count: 0, bytes: 0, usd: 0 },
    restore: { kind: "restore" as const, label: "Bringing back from Archive and Deep freeze", count: 0, bytes: 0, usd: 0 },
    requests: { kind: "requests" as const, label: "Requests", count: 0, bytes: 0, usd: 0 },
  };
  for (const r of rows) {
    const p = pricesFor(r.region);
    if (r.kind === "sent") {
      out.sent.count += r.count;
      out.sent.bytes += r.bytes;
      out.sent.usd += (r.bytes / GB) * p.sentPerGb;
    } else if (r.kind === "restore") {
      out.restore.count += r.count;
      out.restore.bytes += r.bytes;
      out.restore.usd += r.usd;
    } else {
      out.requests.count += r.count;
      out.requests.usd += (r.count / 1000) * (r.kind === "get" ? p.getPer1000 : p.putPer1000);
    }
  }
  const list: MeasuredRow[] = [out.sent, out.restore, out.requests];
  return { month: monthKeyValue, rows: list, usd: list.reduce((a, r) => a + r.usd, 0) };
}

const isGuestUploader = (p: Principal) => p.type === "guest" || (p.type === "link" && !p.byOwner);

function usedBy(key: string): number {
  const row = getDb().prepare("select bytes from upload_usage where month = ? and principal = ?").get(month(), key) as { bytes: number } | undefined;
  return row?.bytes ?? 0;
}

// Uploads still under way count too, so starting many at once can't slip past the limit.
function inFlight(uploadsLike: string): number {
  const row = getDb()
    .prepare("select coalesce(sum(size), 0) as bytes from uploads where principal like ? and completed_at is null and created_at > ?")
    .get(uploadsLike, now() - 86400_000) as { bytes: number };
  return row.bytes;
}

export function checkUploadCap(key: string, label: string, size: number, uploadsLike = key) {
  const prot = getProtection();
  if (!prot.guestUploads) return;
  const limit = prot.guestUploadsGb * GB;
  const used = usedBy(key);
  if (used + inFlight(uploadsLike) + Math.max(0, size) <= limit) return;
  const owner = getOwner();
  if (owner) {
    notify(
      owner.id,
      "guard",
      { kind: "upload_limit", actor: label, limitGb: prot.guestUploadsGb, usedBytes: used },
      { dedupe: `upload-limit:${month()}:${key}`, within: 31 * 86400_000 },
    );
  }
  throw new HttpError(
    403,
    `Guests can add up to ${prot.guestUploadsGb.toLocaleString("en-GB")} GB a month, and this would go over it. The owner has been told, and can raise the limit.`,
    "guest_upload_limit",
    { limitGb: prot.guestUploadsGb, usedBytes: used },
  );
}

export function recordUploadCap(key: string, bytes: number) {
  if (bytes <= 0) return;
  getDb()
    .prepare("insert into upload_usage (month, principal, bytes) values (?, ?, ?) on conflict(month, principal) do update set bytes = bytes + excluded.bytes")
    .run(month(), key, Math.round(bytes));
}

export function checkGuestUpload(p: Principal, size: number) {
  if (isGuestUploader(p)) checkUploadCap(principalKey(p), principalLabel(p), size);
}

export function recordGuestUpload(p: Principal, bytes: number) {
  if (isGuestUploader(p)) recordUploadCap(principalKey(p), bytes);
}

// Link downloads cost money to send, so the month's measured sends count towards the budget here.
export function bigDownloadPaused(size: number): string | null {
  const prot = getProtection();
  if (!prot.pauseLinkDownloads || !prot.budgetUsd || size <= prot.pauseLinkGb * GB) return null;
  const status = budgetStatus();
  if (status.level !== "over" && status.usd + measuredUsage().usd < prot.budgetUsd) return null;
  return `Downloads over ${prot.pauseLinkGb.toLocaleString("en-GB")} GB from this link are paused until next month. You can still see everything that's shared.`;
}

export function linkDownloadPaused(p: Principal, size: number): string | null {
  if (p.type !== "link" || p.byOwner) return null;
  const reason = bigDownloadPaused(size);
  if (reason) tellOwnerLinkPaused(p.share.id, p.share.bucket_id, p.share.target);
  return reason;
}

// Once a month per link, so a busy link doesn't flood the owner.
function tellOwnerLinkPaused(shareId: number, bucketId: number, target: string) {
  const owner = getOwner();
  if (!owner) return;
  const bucket = getDb().prepare("select name from buckets where id = ?").get(bucketId) as { name: string } | undefined;
  const targetName = target ? target.replace(/\/$/, "").split("/").pop() || target : (bucket?.name ?? "");
  notify(
    owner.id,
    "guard",
    { kind: "link_paused", shareId, bucketId, target, targetName, limitGb: getProtection().pauseLinkGb },
    { dedupe: `link-paused:${month()}:${shareId}`, within: 31 * 86400_000 },
  );
}

export function assertLinkDownload(p: Principal, sizes: number[]) {
  const big = sizes.length ? Math.max(...sizes) : 0;
  const reason = linkDownloadPaused(p, big);
  if (reason) throw new HttpError(403, reason, "link_download_paused");
}

import { getDb, getMeta, now, setMeta } from "./db";
import { badRequest, HttpError } from "./errors";
import { logActivity } from "./activity";
import { getSettings } from "./settings";
import { rangeEnd } from "./indexer";
import { isFolderKey, nameOf } from "./paths";
import { getBucket } from "./buckets";
import type { Principal } from "./access";
import { R2_REGION } from "./r2";

export const PRICES_AS_OF = "2026-11-21";

type ClassPrices = Record<StorageClass, number>;
type StorageClass = "STANDARD" | "INTELLIGENT_TIERING" | "STANDARD_IA" | "ONEZONE_IA" | "GLACIER_IR" | "GLACIER" | "DEEP_ARCHIVE" | "REDUCED_REDUNDANCY";

export const CLASS_LABELS: Record<StorageClass, string> = {
  STANDARD: "Ready storage",
  INTELLIGENT_TIERING: "Auto-tiering",
  STANDARD_IA: "Infrequent access",
  ONEZONE_IA: "Infrequent access, one zone",
  GLACIER_IR: "Instant archive",
  GLACIER: "Archive",
  DEEP_ARCHIVE: "Deep freeze",
  REDUCED_REDUNDANCY: "Reduced redundancy",
};

export type RegionPrices = { place: string; prices: ClassPrices; sentPerGb: number; getPer1000: number; putPer1000: number };
export type EstimatedFrom = Partial<Record<StorageClass, string>>;

const CLASSES = Object.keys(CLASS_LABELS) as StorageClass[];
const ANCHOR = "us-east-1";

// Ready, auto-tiering (frequent), infrequent, one zone, instant archive, Archive, Deep freeze, reduced redundancy.
type Row = [number, number, number, number, number, number, number, number];
const classes = (r: Row): ClassPrices => Object.fromEntries(CLASSES.map((c, i) => [c, r[i]])) as ClassPrices;
const US: Row = [0.023, 0.023, 0.0125, 0.01, 0.004, 0.0036, 0.00099, 0.024];

// US dollars from Amazon's published S3 price list: storage per GB-month (first tier), data sent out per GB, requests per 1,000.
const PRICES: Record<string, RegionPrices> = {
  "us-east-1": { place: "N. Virginia", prices: classes(US), sentPerGb: 0.09, getPer1000: 0.0004, putPer1000: 0.005 },
  "us-east-2": { place: "Ohio", prices: classes(US), sentPerGb: 0.09, getPer1000: 0.0004, putPer1000: 0.005 },
  "us-west-1": { place: "N. California", prices: classes([0.026, 0.026, 0.0144, 0.0115, 0.005, 0.0045, 0.002, 0.0264]), sentPerGb: 0.09, getPer1000: 0.00044, putPer1000: 0.0055 },
  "us-west-2": { place: "Oregon", prices: classes(US), sentPerGb: 0.09, getPer1000: 0.0004, putPer1000: 0.005 },
  "ca-central-1": { place: "Canada", prices: classes([0.025, 0.025, 0.0138, 0.01104, 0.005, 0.00405, 0.0018, 0.0264]), sentPerGb: 0.09, getPer1000: 0.00044, putPer1000: 0.0055 },
  "sa-east-1": { place: "São Paulo", prices: classes([0.0405, 0.0405, 0.0221, 0.0177, 0.0083, 0.00765, 0.0032, 0.0326]), sentPerGb: 0.15, getPer1000: 0.00056, putPer1000: 0.007 },
  "eu-west-1": { place: "Ireland", prices: classes(US), sentPerGb: 0.09, getPer1000: 0.0004, putPer1000: 0.005 },
  "eu-west-2": { place: "London", prices: classes([0.024, 0.024, 0.0131, 0.01048, 0.005, 0.00405, 0.0018, 0.0252]), sentPerGb: 0.09, getPer1000: 0.00042, putPer1000: 0.0053 },
  "eu-west-3": { place: "Paris", prices: classes([0.024, 0.024, 0.0131, 0.01048, 0.005, 0.00405, 0.0018, 0.0252]), sentPerGb: 0.09, getPer1000: 0.00042, putPer1000: 0.0053 },
  "eu-central-1": { place: "Frankfurt", prices: classes([0.0245, 0.0245, 0.0135, 0.0108, 0.005, 0.00405, 0.0018, 0.026]), sentPerGb: 0.09, getPer1000: 0.00043, putPer1000: 0.0054 },
  "eu-north-1": { place: "Stockholm", prices: classes(US), sentPerGb: 0.09, getPer1000: 0.0004, putPer1000: 0.005 },
  "eu-south-1": { place: "Milan", prices: classes([0.024, 0.024, 0.0131, 0.0105, 0.005, 0.00405, 0.0018, 0.024]), sentPerGb: 0.09, getPer1000: 0.0004, putPer1000: 0.0053 },
  "ap-south-1": { place: "Mumbai", prices: classes([0.025, 0.025, 0.0138, 0.011, 0.005, 0.0045, 0.002, 0.024]), sentPerGb: 0.1093, getPer1000: 0.0004, putPer1000: 0.005 },
  "ap-south-2": { place: "Hyderabad", prices: classes([0.025, 0.025, 0.0138, 0.011, 0.005, 0.0045, 0.002, 0.024]), sentPerGb: 0.1093, getPer1000: 0.0004, putPer1000: 0.005 },
  "ap-southeast-1": { place: "Singapore", prices: classes([0.025, 0.025, 0.0138, 0.011, 0.005, 0.0045, 0.002, 0.024]), sentPerGb: 0.12, getPer1000: 0.0004, putPer1000: 0.005 },
  "ap-southeast-2": { place: "Sydney", prices: classes([0.025, 0.025, 0.0138, 0.011, 0.005, 0.0045, 0.002, 0.0264]), sentPerGb: 0.114, getPer1000: 0.00044, putPer1000: 0.0055 },
  "ap-northeast-1": { place: "Tokyo", prices: classes([0.025, 0.025, 0.0138, 0.011, 0.005, 0.0045, 0.002, 0.0264]), sentPerGb: 0.114, getPer1000: 0.00037, putPer1000: 0.0047 },
  "ap-northeast-2": { place: "Seoul", prices: classes([0.025, 0.025, 0.0138, 0.011, 0.005, 0.0045, 0.002, 0.0251]), sentPerGb: 0.126, getPer1000: 0.00035, putPer1000: 0.0045 },
  "ap-east-1": { place: "Hong Kong", prices: classes([0.025, 0.025, 0.0138, 0.011, 0.005, 0.0045, 0.002, 0.024]), sentPerGb: 0.12, getPer1000: 0.0004, putPer1000: 0.005 },
  "me-central-1": { place: "UAE", prices: classes([0.025, 0.025, 0.0138, 0.01104, 0.005, 0.00405, 0.0018, 0.0264]), sentPerGb: 0.11, getPer1000: 0.00044, putPer1000: 0.0055 },
  "af-south-1": { place: "Cape Town", prices: classes([0.0274, 0.0274, 0.0149, 0.0119, 0.005, 0.00405, 0.0018, 0.024]), sentPerGb: 0.154, getPer1000: 0.0004, putPer1000: 0.006 },
  // Cloudflare's R2 list, checked 2026-12-08: free egress, Class A $4.50 and Class B $0.36 a million. R2 has only Standard and
  // Infrequent Access, so the Amazon-only classes carry the Standard price and never match a real file.
  [R2_REGION]: { place: "Cloudflare R2", prices: classes([0.015, 0.015, 0.01, 0.01, 0.015, 0.015, 0.015, 0.015]), sentPerGb: 0, getPer1000: 0.00036, putPer1000: 0.0045 },
};

const GB = 1024 ** 3;

// A region Drey has no list for is priced as N. Virginia, and every class says so.
export function pricesFor(region: string): RegionPrices & { region: string; fallback: boolean; estimatedFrom: EstimatedFrom } {
  if (Object.hasOwn(PRICES, region)) return { region, ...PRICES[region], estimatedFrom: {}, fallback: false };
  const base = PRICES[ANCHOR];
  const estimatedFrom: EstimatedFrom = {};
  for (const c of CLASSES) estimatedFrom[c] = base.place;
  return { region: ANCHOR, ...base, estimatedFrom, fallback: true };
}

export function priceTable() {
  const r2 = !!getDb().prepare("select 1 from buckets where endpoint is not null limit 1").get();
  return Object.keys(PRICES).filter((id) => r2 || id !== R2_REGION).map((id) => {
    const p = pricesFor(id);
    return {
      region: id,
      place: p.place,
      ready: p.prices.STANDARD,
      archive: id === R2_REGION ? null : p.prices.GLACIER,
      freeze: id === R2_REGION ? null : p.prices.DEEP_ARCHIVE,
      estimatedFrom: { ready: p.estimatedFrom.STANDARD ?? null, archive: p.estimatedFrom.GLACIER ?? null, freeze: p.estimatedFrom.DEEP_ARCHIVE ?? null },
      sentPerGb: p.sentPerGb,
      getPer1000: p.getPer1000,
      putPer1000: p.putPer1000,
    };
  });
}

function classOf(raw: string | null): StorageClass {
  const c = (raw || "STANDARD").toUpperCase();
  if (c in CLASS_LABELS) return c as StorageClass;
  return "STANDARD";
}

export type CostRow = { storageClass: StorageClass; label: string; files: number; bytes: number; pricePerGb: number; usd: number; estimatedFrom: string | null };
export type BucketCost = { id: number; name: string; region: string; pricedAs: string; place: string; fallback: boolean; rows: CostRow[]; usd: number; allReadyUsd: number; bytes: number };

export function estimate(): { buckets: BucketCost[]; usd: number; allReadyUsd: number; bytes: number } {
  const d = getDb();
  const buckets = d.prepare("select id, name, region from buckets order by name").all() as { id: number; name: string; region: string }[];
  const sums = d
    .prepare("select bucket_id, storage_class, count(*) as files, coalesce(sum(size), 0) as bytes from objects group by bucket_id, storage_class")
    .all() as { bucket_id: number; storage_class: string | null; files: number; bytes: number }[];
  const out: BucketCost[] = buckets.map((b) => {
    const p = pricesFor(b.region);
    const byClass = new Map<StorageClass, { files: number; bytes: number }>();
    for (const s of sums) {
      if (s.bucket_id !== b.id) continue;
      const c = classOf(s.storage_class);
      const cur = byClass.get(c) ?? { files: 0, bytes: 0 };
      byClass.set(c, { files: cur.files + s.files, bytes: cur.bytes + s.bytes });
    }
    const rows: CostRow[] = [...byClass]
      .map(([c, v]) => ({ storageClass: c, label: CLASS_LABELS[c], files: v.files, bytes: v.bytes, pricePerGb: p.prices[c], usd: (v.bytes / GB) * p.prices[c], estimatedFrom: p.estimatedFrom[c] ?? null }))
      .sort((a, b) => b.usd - a.usd);
    const bytes = rows.reduce((a, r) => a + r.bytes, 0);
    return {
      id: b.id,
      name: b.name,
      region: b.region,
      pricedAs: p.region,
      place: p.place,
      fallback: p.fallback,
      rows,
      usd: rows.reduce((a, r) => a + r.usd, 0),
      allReadyUsd: (bytes / GB) * p.prices.STANDARD,
      bytes,
    };
  });
  return {
    buckets: out,
    usd: out.reduce((a, b) => a + b.usd, 0),
    allReadyUsd: out.reduce((a, b) => a + b.allReadyUsd, 0),
    bytes: out.reduce((a, b) => a + b.bytes, 0),
  };
}

function zoneParts(ms: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour") };
}

export function monthKey(ms = now(), timeZone = getSettings().timeZone): string {
  const p = zoneParts(ms, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
}

export function monthProgress(ms = now(), timeZone = getSettings().timeZone) {
  const p = zoneParts(ms, timeZone);
  const days = new Date(Date.UTC(p.year, p.month, 0)).getUTCDate();
  return { day: p.day, days, fraction: Math.min(1, (p.day - 1 + p.hour / 24) / days) };
}

export type Protection = {
  budgetUsd: number | null;
  budgetEmail: boolean;
  budgetHome: boolean;
  blockUploads: boolean;
  blockUploadsGb: number;
  deleteFiles: number;
  deleteGb: number;
  pauseLinkDownloads: boolean;
  pauseLinkGb: number;
  askFreeze: boolean;
  askFreezeUsd: number;
  guestUploads: boolean;
  guestUploadsGb: number;
  pauseGuestDeletes: boolean;
  guestDeleteFiles: number;
};

export const DEFAULT_DELETE_FILES = 500;
export const DEFAULT_DELETE_GB = 50;
export const DEFAULT_GUEST_DELETE_FILES = 200;

export function getProtection(): Protection {
  const budget = Number(getMeta("budget_usd"));
  return {
    budgetUsd: getMeta("budget_usd") && budget > 0 ? budget : null,
    budgetEmail: getMeta("budget_email") !== "off",
    budgetHome: getMeta("budget_home") !== "off",
    blockUploads: getMeta("budget_block_uploads") === "on",
    blockUploadsGb: Number(getMeta("budget_block_gb")) || 1,
    deleteFiles: Number(getMeta("guard_delete_files")) || DEFAULT_DELETE_FILES,
    deleteGb: Number(getMeta("guard_delete_gb")) || DEFAULT_DELETE_GB,
    pauseLinkDownloads: getMeta("guard_link_pause") === "on",
    pauseLinkGb: Number(getMeta("guard_link_gb")) || 1,
    askFreeze: getMeta("guard_freeze_ask") !== "off",
    askFreezeUsd: Number(getMeta("guard_freeze_usd")) || 5,
    guestUploads: getMeta("guard_guest_uploads") === "on",
    guestUploadsGb: Number(getMeta("guard_guest_gb")) || 50,
    pauseGuestDeletes: getMeta("guard_guest_delete") !== "off",
    guestDeleteFiles: Number(getMeta("guard_guest_delete_files")) || DEFAULT_GUEST_DELETE_FILES,
  };
}

function bounded(v: unknown, min: number, max: number, message: string): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw badRequest(message);
  return n;
}

export function updateProtection(body: Record<string, unknown>): Protection {
  if ("budgetUsd" in body) {
    if (body.budgetUsd === null || body.budgetUsd === "") setMeta("budget_usd", "");
    // Kept to six places so a budget typed in another currency converts back to the same amount.
    else setMeta("budget_usd", String(Math.round(bounded(body.budgetUsd, 0.01, 1_000_000, "Set a budget between $0.01 and $1,000,000 a month.") * 1e6) / 1e6));
  }
  const flag = (field: string, meta: string) => {
    if (field in body) {
      if (typeof body[field] !== "boolean") throw badRequest("Expected on or off.");
      setMeta(meta, body[field] ? "on" : "off");
    }
  };
  flag("budgetEmail", "budget_email");
  flag("budgetHome", "budget_home");
  flag("blockUploads", "budget_block_uploads");
  if ("blockUploadsGb" in body) setMeta("budget_block_gb", String(bounded(body.blockUploadsGb, 0.1, 5000, "Pick a size between 0.1 GB and 5,000 GB.")));
  if ("deleteFiles" in body) setMeta("guard_delete_files", String(Math.round(bounded(body.deleteFiles, 10, 1_000_000, "Pick between 10 and 1,000,000 files."))));
  if ("deleteGb" in body) setMeta("guard_delete_gb", String(bounded(body.deleteGb, 0.1, 1_000_000, "Pick between 0.1 GB and 1,000,000 GB.")));
  flag("pauseLinkDownloads", "guard_link_pause");
  if ("pauseLinkGb" in body) setMeta("guard_link_gb", String(bounded(body.pauseLinkGb, 0.1, 5000, "Pick a size between 0.1 GB and 5,000 GB.")));
  flag("askFreeze", "guard_freeze_ask");
  if ("askFreezeUsd" in body) setMeta("guard_freeze_usd", String(Math.round(bounded(body.askFreezeUsd, 0.01, 1_000_000, "Pick an amount between $0.01 and $1,000,000.") * 1e6) / 1e6));
  flag("guestUploads", "guard_guest_uploads");
  if ("guestUploadsGb" in body) setMeta("guard_guest_gb", String(bounded(body.guestUploadsGb, 0.1, 1_000_000, "Pick a size between 0.1 GB and 1,000,000 GB.")));
  flag("pauseGuestDeletes", "guard_guest_delete");
  if ("guestDeleteFiles" in body) setMeta("guard_guest_delete_files", String(Math.round(bounded(body.guestDeleteFiles, 10, 1_000_000, "Pick between 10 and 1,000,000 files."))));
  return getProtection();
}

export type BudgetLevel = "none" | "ok" | "near" | "over";

export function budgetStatus(est = estimate()) {
  const p = getProtection();
  const ratio = p.budgetUsd ? est.usd / p.budgetUsd : null;
  const level: BudgetLevel = ratio === null ? "none" : ratio >= 1 ? "over" : ratio >= 0.8 ? "near" : "ok";
  return { budgetUsd: p.budgetUsd, usd: est.usd, ratio, level, showOnHome: p.budgetHome };
}

export function recordMonth(est = estimate()) {
  getDb()
    .prepare(
      `insert into cost_months (month, usd, bytes, updated_at) values (?, ?, ?, ?)
       on conflict(month) do update set usd = excluded.usd, bytes = excluded.bytes, updated_at = excluded.updated_at`,
    )
    .run(monthKey(), est.usd, est.bytes, now());
}

export function costHistory(limit = 6): { month: string; usd: number; bytes: number }[] {
  const rows = getDb().prepare("select month, usd, bytes from cost_months order by month desc limit ?").all(limit) as { month: string; usd: number; bytes: number }[];
  return rows.reverse();
}

export async function checkBudget(): Promise<BudgetLevel> {
  const est = estimate();
  recordMonth(est);
  const s = budgetStatus(est);
  if (s.level !== "near" && s.level !== "over") return s.level;
  const month = monthKey();
  const sent = getMeta("budget_alerted") ?? "";
  const [sentMonth, sentLevel] = sent.split(":");
  if (sentMonth === month && (sentLevel === "over" || sentLevel === s.level)) return s.level;
  setMeta("budget_alerted", `${month}:${s.level}`);
  // The activity entry raises the in-app warning and, when the budget email is on, the batched email.
  logActivity(null, s.level === "over" ? "budget.over" : "budget.near", null, null, { usd: Math.round(s.usd * 100) / 100, budget: s.budgetUsd });
  return s.level;
}

export function checkUploadBudget(p: Principal, size: number) {
  const prot = getProtection();
  if (!prot.blockUploads || !prot.budgetUsd || size <= prot.blockUploadsGb * GB) return;
  const s = budgetStatus();
  if (s.level !== "over") return;
  const limit = `${prot.blockUploadsGb} GB`;
  throw new HttpError(
    403,
    p.type === "owner"
      ? `Uploads over ${limit} are paused because this month's estimate is over your budget. Raise the budget or turn the guard off in Settings › Protection.`
      : `Uploads over ${limit} are paused for this month. Ask the owner, or upload smaller files.`,
    "budget_paused",
  );
}

export type DeleteSize = {
  files: number;
  bytes: number;
  needsConfirm: boolean;
  phrase: string;
  limitFiles: number;
  limitGb: number;
  folders: number;
  permanent: boolean;
  why: "limit" | "folder" | null;
};

// A folder with more files than this asks for its name before it is deleted.
export const FOLDER_TYPED_OVER = 100;

export const normalisePhrase = (v: string) => v.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ").replace(/,/g, "");

// folderRule is off for access tokens: the typed name guards a person's slip, not a script.
export function measureDelete(bucketId: number, keys: string[], opts: { folderRule?: boolean } = {}): DeleteSize {
  const d = getDb();
  const one = d.prepare("select size from objects where bucket_id = ? and key = ?");
  const under = d.prepare("select count(*) as n, coalesce(sum(size), 0) as bytes from objects where bucket_id = ? and key >= ? and key < ?");
  let files = 0;
  let bytes = 0;
  let folders = 0;
  const unique = [...new Set(keys)];
  for (const k of unique) {
    if (isFolderKey(k)) {
      folders += 1;
      const r = under.get(bucketId, k, rangeEnd(k)) as { n: number; bytes: number };
      files += r.n;
      bytes += r.bytes;
    } else {
      const r = one.get(bucketId, k) as { size: number } | undefined;
      files += 1;
      bytes += r?.size ?? 0;
    }
  }
  const p = getProtection();
  const permanent = getBucket(bucketId).versioning !== "Enabled";
  const overLimit = files > p.deleteFiles || bytes > p.deleteGb * GB;
  const wholeFolder = opts.folderRule !== false && folders > 0 && files > 0 && (permanent || files > FOLDER_TYPED_OVER);
  return {
    files,
    bytes,
    needsConfirm: overLimit || wholeFolder,
    phrase: unique.length === 1 && folders === 1 ? nameOf(unique[0]) : `delete ${files}`,
    limitFiles: p.deleteFiles,
    limitGb: p.deleteGb,
    folders,
    permanent,
    why: overLimit ? "limit" : wholeFolder ? "folder" : null,
  };
}

export function requireDeleteConfirm(bucketId: number, keys: string[], confirm: unknown, opts: { folderRule?: boolean } = {}): DeleteSize {
  const m = measureDelete(bucketId, keys, opts);
  if (!m.needsConfirm) return m;
  if (typeof confirm === "string" && normalisePhrase(confirm) === normalisePhrase(m.phrase)) return m;
  const count = `${m.files.toLocaleString("en-GB")} ${m.files === 1 ? "file" : "files"}`;
  const extra = { files: m.files, bytes: m.bytes, phrase: m.phrase, limitFiles: m.limitFiles, limitGb: m.limitGb, why: m.why };
  if (m.why === "folder") {
    const what = m.permanent ? `This deletes ${count} for good` : `That's a whole folder: ${count}`;
    throw new HttpError(409, `${what}. Type “${m.phrase}” to confirm.`, "confirm_folder_delete", extra);
  }
  throw new HttpError(409, `That's a big deletion: ${count}. Type “${m.phrase}” to confirm.`, "confirm_mass_delete", extra);
}

import { getDb, getMeta, now, setMeta } from "./db";
import { badRequest, HttpError } from "./errors";
import { logActivity } from "./activity";
import { getSettings } from "./settings";
import { rangeEnd } from "./indexer";
import { isFolderKey } from "./paths";
import type { Principal } from "./access";

export const PRICES_AS_OF = "2026-06-01";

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

const US: ClassPrices = {
  STANDARD: 0.023,
  INTELLIGENT_TIERING: 0.023,
  STANDARD_IA: 0.0125,
  ONEZONE_IA: 0.01,
  GLACIER_IR: 0.004,
  GLACIER: 0.0036,
  DEEP_ARCHIVE: 0.00099,
  REDUCED_REDUNDANCY: 0.024,
};

export type RegionPrices = { place: string; prices: ClassPrices; sentPerGb: number; getPer1000: number; putPer1000: number };

function region(place: string, ready: number, archive: number, freeze: number, sent: [number, number, number], exact?: Partial<ClassPrices>): RegionPrices {
  const k = ready / US.STANDARD;
  const scaled = (n: number) => Math.round(n * k * 100000) / 100000;
  return {
    place,
    prices: {
      STANDARD: ready,
      INTELLIGENT_TIERING: ready,
      STANDARD_IA: scaled(US.STANDARD_IA),
      ONEZONE_IA: scaled(US.ONEZONE_IA),
      GLACIER_IR: scaled(US.GLACIER_IR),
      GLACIER: archive,
      DEEP_ARCHIVE: freeze,
      REDUCED_REDUNDANCY: scaled(US.REDUCED_REDUNDANCY),
      ...exact,
    },
    sentPerGb: sent[0],
    getPer1000: sent[1],
    putPer1000: sent[2],
  };
}

const US_EXTRA: [number, number, number] = [0.09, 0.0004, 0.005];

// US dollars from Amazon's public S3 price list: storage per GB-month and data sent out per GB (first tiers), requests per 1,000.
const PRICES: Record<string, RegionPrices> = {
  "us-east-1": region("N. Virginia", US.STANDARD, US.GLACIER, US.DEEP_ARCHIVE, US_EXTRA, US),
  "us-east-2": region("Ohio", US.STANDARD, US.GLACIER, US.DEEP_ARCHIVE, US_EXTRA, US),
  "us-west-1": region("N. California", 0.026, 0.004, 0.002, [0.09, 0.00044, 0.0055]),
  "us-west-2": region("Oregon", US.STANDARD, US.GLACIER, US.DEEP_ARCHIVE, US_EXTRA, US),
  "ca-central-1": region("Canada", 0.025, 0.004, 0.0018, [0.09, 0.00044, 0.0055]),
  "sa-east-1": region("São Paulo", 0.0405, 0.0063, 0.0032, [0.15, 0.00056, 0.007]),
  "eu-west-1": region("Ireland", US.STANDARD, US.GLACIER, US.DEEP_ARCHIVE, US_EXTRA, US),
  "eu-west-2": region("London", 0.024, 0.00405, 0.0018, [0.09, 0.00042, 0.0053]),
  "eu-west-3": region("Paris", 0.024, 0.00405, 0.0018, [0.09, 0.00042, 0.0053]),
  "eu-central-1": region("Frankfurt", 0.0245, 0.0045, 0.0018, [0.09, 0.00043, 0.0054], { STANDARD_IA: 0.0135, ONEZONE_IA: 0.0108, GLACIER_IR: 0.005, REDUCED_REDUNDANCY: 0.0264 }),
  "eu-north-1": region("Stockholm", 0.023, 0.0036, 0.0018, [0.09, 0.0004, 0.005]),
  "eu-south-1": region("Milan", 0.0239, 0.0042, 0.0018, [0.09, 0.00042, 0.0053]),
  "ap-south-1": region("Mumbai", 0.025, 0.0045, 0.002, [0.1093, 0.00044, 0.0055], { STANDARD_IA: 0.0138, ONEZONE_IA: 0.011, GLACIER_IR: 0.005, REDUCED_REDUNDANCY: 0.026 }),
  "ap-south-2": region("Hyderabad", 0.025, 0.0045, 0.002, [0.1093, 0.00044, 0.0055]),
  "ap-southeast-1": region("Singapore", 0.025, 0.004, 0.002, [0.12, 0.00044, 0.0055]),
  "ap-southeast-2": region("Sydney", 0.025, 0.0045, 0.002, [0.114, 0.00044, 0.0055]),
  "ap-northeast-1": region("Tokyo", 0.025, 0.0045, 0.002, [0.114, 0.00037, 0.0047]),
  "ap-northeast-2": region("Seoul", 0.025, 0.0045, 0.002, [0.126, 0.00035, 0.0045]),
  "ap-east-1": region("Hong Kong", 0.025, 0.005, 0.002, [0.12, 0.00044, 0.0055]),
  "me-central-1": region("UAE", 0.025, 0.0045, 0.002, [0.11, 0.00044, 0.0055]),
  "af-south-1": region("Cape Town", 0.0274, 0.005, 0.0022, [0.154, 0.00048, 0.006]),
};

const GB = 1024 ** 3;

export function pricesFor(region: string): RegionPrices & { region: string; fallback: boolean } {
  const hit = PRICES[region];
  if (hit) return { region, ...hit, fallback: false };
  return { region: "us-east-1", ...PRICES["us-east-1"], fallback: true };
}

export function priceTable() {
  return Object.entries(PRICES).map(([id, p]) => ({
    region: id,
    place: p.place,
    ready: p.prices.STANDARD,
    archive: p.prices.GLACIER,
    freeze: p.prices.DEEP_ARCHIVE,
    sentPerGb: p.sentPerGb,
    getPer1000: p.getPer1000,
    putPer1000: p.putPer1000,
  }));
}

function classOf(raw: string | null): StorageClass {
  const c = (raw || "STANDARD").toUpperCase();
  if (c in CLASS_LABELS) return c as StorageClass;
  return "STANDARD";
}

export type CostRow = { storageClass: StorageClass; label: string; files: number; bytes: number; pricePerGb: number; usd: number };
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
      .map(([c, v]) => ({ storageClass: c, label: CLASS_LABELS[c], files: v.files, bytes: v.bytes, pricePerGb: p.prices[c], usd: (v.bytes / GB) * p.prices[c] }))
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

export type DeleteSize = { files: number; bytes: number; needsConfirm: boolean; phrase: string; limitFiles: number; limitGb: number };

export function measureDelete(bucketId: number, keys: string[]): DeleteSize {
  const d = getDb();
  const one = d.prepare("select size from objects where bucket_id = ? and key = ?");
  const under = d.prepare("select count(*) as n, coalesce(sum(size), 0) as bytes from objects where bucket_id = ? and key >= ? and key < ?");
  let files = 0;
  let bytes = 0;
  for (const k of new Set(keys)) {
    if (isFolderKey(k)) {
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
  return {
    files,
    bytes,
    needsConfirm: files > p.deleteFiles || bytes > p.deleteGb * GB,
    phrase: `delete ${files}`,
    limitFiles: p.deleteFiles,
    limitGb: p.deleteGb,
  };
}

export function requireDeleteConfirm(bucketId: number, keys: string[], confirm: unknown): DeleteSize {
  const m = measureDelete(bucketId, keys);
  if (!m.needsConfirm) return m;
  const typed = typeof confirm === "string" ? confirm.trim().toLowerCase().replace(/\s+/g, " ").replace(/,/g, "") : "";
  if (typed !== m.phrase) {
    throw new HttpError(409, `That's a big deletion: ${m.files.toLocaleString("en-GB")} files. Type “${m.phrase}” to confirm.`, "confirm_mass_delete", {
      files: m.files,
      bytes: m.bytes,
      phrase: m.phrase,
      limitFiles: m.limitFiles,
      limitGb: m.limitGb,
    });
  }
  return m;
}

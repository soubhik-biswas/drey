import { formatDateTime, formatRelative, formatShortDate } from "@/client/format";
import type { StorageState } from "@/components/ui";

const WEEK = 7 * 24 * 60 * 60 * 1000;

export const nameOfKey = (k: string) => k.replace(/\/$/, "").split("/").pop() ?? k;

export function parentPath(key: string): string {
  const parts = key.replace(/\/$/, "").split("/");
  parts.pop();
  return parts.join(" / ");
}

export function modifiedLabel(ms: number | null | undefined): string {
  if (!ms) return "—";
  const diff = Date.now() - ms;
  if (diff >= 0 && diff < WEEK) {
    const r = formatRelative(ms);
    return r.charAt(0).toUpperCase() + r.slice(1);
  }
  return formatShortDate(ms);
}

export const modifiedTitle = (ms: number | null | undefined) => (ms ? formatDateTime(ms) : undefined);

export function storageState(storageClass: string | null | undefined): Extract<StorageState, "archive" | "freeze"> | null {
  const c = (storageClass ?? "").toUpperCase();
  if (c === "DEEP_ARCHIVE") return "freeze";
  if (c.startsWith("GLACIER")) return "archive";
  return null;
}

const CLASS_NAMES: Record<string, string> = {
  STANDARD: "Ready to open",
  STANDARD_IA: "Ready, less often used",
  ONEZONE_IA: "Ready, one zone",
  INTELLIGENT_TIERING: "Ready, priced by use",
  REDUCED_REDUNDANCY: "Ready, reduced copies",
  EXPRESS_ONEZONE: "Ready, express",
  GLACIER_IR: "Archive, opens instantly",
  GLACIER: "Archive",
  DEEP_ARCHIVE: "Deep freeze",
};

export function storageName(storageClass: string | null | undefined): string {
  const c = (storageClass ?? "STANDARD").toUpperCase();
  if (CLASS_NAMES[c]) return CLASS_NAMES[c];
  if (c.includes("GLACIER")) return "Archive";
  return c
    .toLowerCase()
    .split("_")
    .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

// What a folder holds, as one string, so two readings of it can be compared.
export function listingSignature(l: { folders: { key: string }[]; files: { key: string; size: number; lastModified: number }[] }): string {
  return [...l.folders.map((f) => f.key), ...l.files.map((f) => `${f.key}:${f.size}:${f.lastModified}`)].join("\n");
}

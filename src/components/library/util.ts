import { formatDateTime, formatRelative, formatShortDate, WALL_CLOCK } from "@/client/format";
import type { FileKind, StorageState } from "@/components/ui";
import type { FileItem, Sort } from "./types";

const WEEK = 7 * 24 * 60 * 60 * 1000;

export const nameOfKey = (k: string) => k.replace(/\/$/, "").split("/").pop() ?? k;

// A photo's thumbnail speaks for itself; a video or a document needs its kind shown on top.
export const thumbNeedsBadge = (kind: FileKind, thumb: boolean) => thumb && kind !== "image";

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

type Dated = Pick<FileItem, "kind" | "lastModified" | "takenAt">;

const takenOf = (f: Dated) => ((f.kind === "image" || f.kind === "video") && f.takenAt ? f.takenAt : null);

export function fileDate(f: Dated): { label: string; title: string | undefined } {
  const taken = takenOf(f);
  if (!taken) return { label: modifiedLabel(f.lastModified), title: modifiedTitle(f.lastModified) };
  return { label: formatShortDate(taken, WALL_CLOCK), title: `${f.kind === "video" ? "Recorded" : "Taken"} ${formatDateTime(taken, WALL_CLOCK)}` };
}

export function sortFiles<T extends Dated & { size: number }>(list: T[], sort: Sort): T[] {
  const out = [...list];
  if (sort === "size") out.sort((a, b) => b.size - a.size);
  if (sort === "modified") out.sort((a, b) => b.lastModified - a.lastModified);
  if (sort === "taken") out.sort((a, b) => (takenOf(b) ?? b.lastModified) - (takenOf(a) ?? a.lastModified));
  return out;
}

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

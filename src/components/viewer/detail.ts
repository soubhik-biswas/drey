import type { StorageState } from "@/components/ui";

export type Detail = {
  type: "file";
  key: string;
  name: string;
  bucket: { id: number; name: string };
  role: string;
  can: { modify: boolean; share: boolean };
  kind: string;
  size: number;
  lastModified: number;
  contentType: string | null;
  storageClass: string;
  restore: "none" | "archived" | "restoring" | "restored";
  viewUrl: string | null;
  downloadUrl: string | null;
  prev: string | null;
  next: string | null;
  parentAccessible: boolean;
  previewable: boolean;
  uploadedBy: string | null;
  uploadedVia: string | null;
  media: { takenAt: number | null; width: number | null; height: number | null; camera: string | null; duration: number | null; info: string | null } | null;
  position: { index: number; total: number } | null;
  versions: { versionId: string; size: number; lastModified: number; latest: boolean }[];
};

export type PreviewMode = "archived" | "image" | "video" | "audio" | "pdf" | "text" | "none";

const BROWSER_IMAGES = /\.(jpe?g|png|gif|webp|avif|svg|bmp)$/i;
const SAFARI_IMAGES = /\.(heic|heif|tiff?)$/i;

export function previewMode(d: Detail, failed: boolean): PreviewMode {
  if (d.restore === "archived" || d.restore === "restoring") return "archived";
  if (failed) return "none";
  if (d.kind === "image" && (BROWSER_IMAGES.test(d.name) || SAFARI_IMAGES.test(d.name) || d.previewable)) return "image";
  if (d.kind === "video" || d.kind === "audio" || d.kind === "pdf" || d.kind === "text") return d.kind;
  return "none";
}

export function parentOf(key: string) {
  return key.includes("/") ? key.slice(0, key.lastIndexOf("/") + 1) : "";
}

export function whereLabel(d: Detail) {
  const parent = parentOf(d.key);
  return parent ? parent.replace(/\/$/, "").split("/").join(" / ") : d.bucket.name;
}

export function lengthWords(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m ? `${m} min ${s} s` : `${s} s`;
}

export function clock(sec: number) {
  const total = Math.max(0, Math.floor(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

const STORAGE_LABEL: Record<string, string> = {
  STANDARD: "Standard",
  STANDARD_IA: "Infrequent access",
  ONEZONE_IA: "Infrequent access, one zone",
  INTELLIGENT_TIERING: "Automatic tiers",
  GLACIER_IR: "Archive, instant",
  GLACIER: "Archive",
  DEEP_ARCHIVE: "Deep freeze",
  REDUCED_REDUNDANCY: "Reduced redundancy",
  EXPRESS_ONEZONE: "Express",
};

export function storageLabel(cls: string) {
  return STORAGE_LABEL[cls] ?? cls;
}

export function storageMark(cls: string): StorageState | null {
  if (cls === "DEEP_ARCHIVE") return "freeze";
  if (cls === "GLACIER" || cls === "GLACIER_IR") return "archive";
  return null;
}

export function extensionOf(name: string) {
  const dot = name.lastIndexOf(".");
  return dot > 0 && dot < name.length - 1 ? name.slice(dot).toLowerCase() : "";
}

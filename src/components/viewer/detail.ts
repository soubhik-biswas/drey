import { apiUrl } from "@/client/api";
import type { ShareSummary } from "./AccessList";

export type Detail = {
  type: "file";
  key: string;
  name: string;
  bucket: { id: number; name: string };
  hidden?: number;
  role: string;
  can: { modify: boolean; share: boolean; star?: boolean; keeping?: boolean };
  starred?: boolean;
  kind: string;
  size: number;
  lastModified: number;
  contentType: string | null;
  storageClass: string;
  restore: "none" | "archived" | "restoring" | "restored";
  viewUrl: string | null;
  viewPaused?: string | null;
  downloadUrl: string | null;
  prev: string | null;
  next: string | null;
  near?: { key: string; thumb: boolean; preview: boolean; v: number }[];
  strip?: { key: string; thumb: boolean }[];
  thumb?: boolean;
  stamp?: number;
  parentAccessible: boolean;
  previewable: boolean;
  uploadedBy: string | null;
  uploadedVia: string | null;
  media: { takenAt: number | null; width: number | null; height: number | null; camera: string | null; duration: number | null; info: string | null } | null;
  position: { index: number; total: number } | null;
  versions: { versionId: string; size: number; lastModified: number; latest: boolean }[];
  shares?: ShareSummary[];
  lockedUntil?: number | null;
};

export type PreviewMode = "archived" | "image" | "video" | "audio" | "pdf" | "text" | "zip" | "none";

const BROWSER_IMAGES = /\.(jpe?g|png|gif|webp|avif|svg|bmp)$/i;
const SAFARI_IMAGES = /\.(heic|heif|tiff?)$/i;

export function previewMode(d: Detail, failed: boolean): PreviewMode {
  if (d.restore === "archived" || d.restore === "restoring") return "archived";
  if (failed) return "none";
  if (!d.viewUrl && !(d.kind === "image" && d.previewable)) return "none";
  if (d.kind === "image" && (BROWSER_IMAGES.test(d.name) || SAFARI_IMAGES.test(d.name) || d.previewable)) return "image";
  if (d.kind === "video" || d.kind === "audio" || d.kind === "pdf" || d.kind === "text") return d.kind;
  if (/\.zip$/i.test(d.name)) return "zip";
  return "none";
}

const EDITABLE_IMAGES = /\.(jpe?g|png|webp|avif|tiff?)$/i;

export function editablePicture(f: { name: string; kind: string; size: number }) {
  return f.kind === "image" && EDITABLE_IMAGES.test(f.name) && f.size <= 60 * 1024 ** 2;
}

export function canEditImage(d: Detail) {
  return d.can.modify && !!d.viewUrl && (d.restore === "none" || d.restore === "restored") && editablePicture(d);
}

export function previewUrl(d: Detail) {
  return apiUrl("/preview", { bucket: d.bucket.id, key: d.key, v: d.stamp ?? d.lastModified });
}

// With no size on record, a copy that reached the limit was shrunk to fit it.
export function smallerCopy(served: { w: number; h: number }, original: { width: number | null; height: number | null } | null, limit: number) {
  const shown = Math.max(served.w, served.h);
  const full = Math.max(original?.width ?? 0, original?.height ?? 0);
  return full ? shown < full : shown >= limit;
}

export function parentOf(key: string) {
  return key.includes("/") ? key.slice(0, key.lastIndexOf("/") + 1) : "";
}

// A link visitor's paths start at what was shared with them.
export function shownPath(d: Pick<Detail, "key" | "hidden">) {
  return d.key.slice(d.hidden ?? 0);
}

export function whereLabel(d: Detail) {
  const parent = parentOf(shownPath(d));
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

export function extensionOf(name: string) {
  const dot = name.lastIndexOf(".");
  return dot > 0 && dot < name.length - 1 ? name.slice(dot).toLowerCase() : "";
}

const KIND_NAMES: Record<string, string> = {
  "image/jpeg": "JPEG photo",
  "image/png": "PNG image",
  "image/gif": "GIF image",
  "image/webp": "WebP image",
  "image/heic": "HEIC photo",
  "image/heif": "HEIF photo",
  "image/avif": "AVIF image",
  "image/svg+xml": "SVG image",
  "image/tiff": "TIFF image",
  "video/mp4": "MP4 video",
  "video/quicktime": "QuickTime video",
  "video/webm": "WebM video",
  "audio/mpeg": "MP3 audio",
  "audio/mp4": "M4A audio",
  "audio/wav": "WAV audio",
  "audio/x-wav": "WAV audio",
  "application/pdf": "PDF document",
  "application/zip": "ZIP file",
  "application/json": "JSON file",
  "text/plain": "Text file",
  "text/markdown": "Markdown file",
  "text/csv": "CSV spreadsheet",
  "text/html": "Web page",
};

export function kindLabel(name: string, contentType: string | null | undefined) {
  const type = (contentType ?? "").split(";")[0].trim().toLowerCase();
  if (KIND_NAMES[type]) return KIND_NAMES[type];
  const ext = extensionOf(name);
  if (ext) return `${ext.slice(1).toUpperCase()} file`;
  return "Unknown kind";
}

export function stripOf(d: Pick<Detail, "key" | "prev" | "next" | "strip">): { key: string; thumb: boolean }[] {
  if (d.strip?.length) return d.strip;
  return [d.prev, d.key, d.next].filter((k): k is string => !!k).map((key) => ({ key, thumb: true }));
}

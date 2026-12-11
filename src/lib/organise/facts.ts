import type { FileFacts, Kind, Orientation, Tone } from "./types";

const EXT: Record<Kind, string[]> = {
  image: ["jpg", "jpeg", "png", "gif", "webp", "avif", "bmp", "heic", "heif", "tif", "tiff", "svg", "ico", "jxl"],
  raw: ["cr2", "cr3", "nef", "arw", "dng", "raf", "orf", "rw2", "pef", "srw", "x3f", "3fr", "iiq"],
  video: ["mp4", "mov", "m4v", "webm", "mkv", "avi", "3gp", "wmv", "mts", "m2ts", "flv", "mpg", "mpeg"],
  audio: ["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus", "aiff", "aif", "wma", "mid", "midi"],
  document: ["pdf", "doc", "docx", "odt", "rtf", "txt", "md", "pages", "epub", "tex"],
  spreadsheet: ["xls", "xlsx", "ods", "csv", "tsv", "numbers"],
  presentation: ["ppt", "pptx", "odp", "key"],
  archive: ["zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz", "zst"],
  installer: ["dmg", "pkg", "exe", "msi", "deb", "rpm", "appimage", "apk", "ipa", "iso", "msix"],
  code: ["js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "rb", "go", "rs", "java", "kt", "swift", "c", "h", "cpp", "hpp", "cs", "php", "sh", "html", "css", "scss", "json", "yaml", "yml", "toml", "xml", "sql", "ipynb"],
  font: ["ttf", "otf", "woff", "woff2"],
  design: ["psd", "ai", "sketch", "fig", "xd", "indd", "afdesign", "afphoto", "blend", "prproj", "aep", "fcpxml", "drp"],
  other: [],
};

const BY_EXT = new Map<string, Kind>();
for (const [kind, list] of Object.entries(EXT) as [Kind, string[]][]) for (const e of list) BY_EXT.set(e, kind);

export const KIND_LABEL: Record<Kind, string> = {
  image: "Photos",
  raw: "RAW photos",
  video: "Videos",
  audio: "Audio",
  document: "Documents",
  spreadsheet: "Spreadsheets",
  presentation: "Presentations",
  archive: "Archives",
  installer: "Installers",
  code: "Code",
  font: "Fonts",
  design: "Design files",
  other: "Other",
};

export const TONE_LABEL: Record<Tone, string> = {
  dark: "Night and moody",
  bright: "Bright and airy",
  warm: "Golden hour",
  cool: "Sky and sea",
  green: "Green and leafy",
  neutral: "Everyday",
};

export function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 && i < name.length - 1 ? name.slice(i + 1).toLowerCase() : "";
}

export function baseOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 && i < name.length - 1 ? name.slice(0, i) : name;
}

export function kindOf(name: string, mime = ""): Kind {
  const byExt = BY_EXT.get(extOf(name));
  if (byExt) return byExt;
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("text/")) return "document";
  return "other";
}

export const isVisual = (kind: Kind) => kind === "image" || kind === "raw" || kind === "video";

const SCREENSHOT_NAME = /screen ?shot|screen recording|screencap|bildschirmfoto|captura de pantalla|capture d.écran|schermata|スクリーンショット|屏幕截图|截屏|스크린샷|снимок экрана/i;

function phoneShaped(w: number, h: number) {
  const r = Math.max(w, h) / Math.min(w, h);
  return r >= 1.7 && r <= 2.4;
}

const COMMON_SCREENS = new Set(["1920x1080", "2560x1440", "1440x900", "2880x1800", "3024x1964", "3456x2234", "1366x768", "1536x864", "2560x1600", "3840x2160"]);

export function looksLikeScreenshot(f: Pick<FileFacts, "name" | "dir" | "ext" | "width" | "height" | "camera">): boolean {
  if (SCREENSHOT_NAME.test(f.name)) return true;
  if (f.dir.some((d) => /^screenshots?$/i.test(d))) return true;
  if (f.camera || !f.width || !f.height || !["png", "webp"].includes(f.ext)) return false;
  const size = `${Math.max(f.width, f.height)}x${Math.min(f.width, f.height)}`;
  return phoneShaped(f.width, f.height) || COMMON_SCREENS.has(size);
}

export function orientationOf(w?: number, h?: number): Orientation | undefined {
  if (!w || !h) return undefined;
  const r = w / h;
  if (r > 1.05) return "landscape";
  if (r < 0.95) return "portrait";
  return "square";
}

// r, g, b are 0..255 averages over a small thumbnail.
export function toneOf(r: number, g: number, b: number): Tone {
  const brightness = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (brightness < 0.3) return "dark";
  if (r > b * 1.2 && r - b > 20 && r >= g * 0.95) return "warm";
  if (g > r * 1.08 && g > b * 1.08) return "green";
  if (b > r && b >= g * 0.92) return "cool";
  if (brightness > 0.78) return "bright";
  return "neutral";
}

// EXIF dates have no zone; they are wall-clock times where the photo was taken.
export function parseExifDate(v: unknown): number | undefined {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.getTime();
  if (typeof v !== "string") return undefined;
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(v);
  if (!m) return undefined;
  const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
  return Number.isNaN(t) ? undefined : t;
}

export const dateOf = (f: Pick<FileFacts, "taken" | "modified">) => f.taken ?? f.modified;

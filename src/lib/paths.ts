import { badRequest } from "./errors";

export type Kind = "image" | "video" | "audio" | "pdf" | "text" | "archive" | "document" | "other";

const KINDS: Record<string, Kind> = {};
const add = (kind: Kind, exts: string) => exts.split(" ").forEach((e) => (KINDS[e] = kind));
add("image", "jpg jpeg png gif webp avif bmp svg heic heif tif tiff");
add("video", "mp4 m4v mov webm mkv ogv avi 3gp mts m2ts");
add("audio", "mp3 wav ogg m4a aac flac opus");
add("pdf", "pdf");
add("text", "txt md markdown csv tsv json geojson yaml yml xml log ini toml conf js ts tsx jsx py go rs java c h cpp rb php sh sql css html htm");
add("archive", "zip tar gz tgz zst bz2 xz 7z rar");
add("document", "doc docx xls xlsx ppt pptx odt ods odp pages numbers key rtf");

export function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}

export function kindOf(name: string): Kind {
  return KINDS[extOf(name)] ?? "other";
}

export const HIDDEN_PREFIX = ".drey/";

export function isHidden(key: string): boolean {
  return key.startsWith(HIDDEN_PREFIX);
}

export function isFolderKey(key: string): boolean {
  return key.endsWith("/");
}

export function parentOf(key: string): string {
  const trimmed = key.endsWith("/") ? key.slice(0, -1) : key;
  const i = trimmed.lastIndexOf("/");
  return i < 0 ? "" : trimmed.slice(0, i + 1);
}

export function nameOf(key: string): string {
  const trimmed = key.endsWith("/") ? key.slice(0, -1) : key;
  return trimmed.slice(trimmed.lastIndexOf("/") + 1);
}

export function ancestorsOf(key: string): string[] {
  const parts = key.split("/");
  const out: string[] = [];
  let acc = "";
  for (let i = 0; i < parts.length - 1; i++) {
    acc += parts[i] + "/";
    out.push(acc);
  }
  return out;
}

export function normalizePrefix(prefix: string | null | undefined): string {
  if (!prefix) return "";
  const p = prefix.replace(/^\/+/, "");
  return p === "" || p.endsWith("/") ? p : p + "/";
}

export function validateName(name: string): string {
  const n = name.trim();
  if (!n) throw badRequest("Give it a name.");
  if (n.includes("/")) throw badRequest("Names can't contain a slash.");
  if (n === "." || n === "..") throw badRequest("That name isn't allowed.");
  if (Buffer.byteLength(n) > 255) throw badRequest("That name is too long.");
  return n;
}

export function validateKey(key: string): string {
  if (!key || Buffer.byteLength(key) > 1024) throw badRequest("File paths must be 1 to 1024 bytes long.");
  if (key.startsWith("/")) throw badRequest("File paths can't start with a slash.");
  if (isHidden(key)) throw badRequest("That path is reserved for Drey.");
  return key;
}

export function keepBothName(name: string, taken: (candidate: string) => boolean): string {
  const ext = extOf(name);
  const base = ext ? name.slice(0, -(ext.length + 1)) : name;
  for (let i = 1; i < 10_000; i++) {
    const candidate = ext ? `${base} (${i}).${ext}` : `${base} (${i})`;
    if (!taken(candidate)) return candidate;
  }
  throw badRequest("Too many files with this name.");
}

export function copyName(name: string, taken: (candidate: string) => boolean, opts: { folder?: boolean } = {}): string {
  const ext = opts.folder || !extOf(name) ? "" : name.slice(name.lastIndexOf(".") + 1);
  const raw = ext ? name.slice(0, -(ext.length + 1)) : name;
  const base = raw.replace(/ \(copy(?: \d+)?\)$/, "") || raw;
  for (let i = 1; i < 10_000; i++) {
    const candidate = `${base} (${i === 1 ? "copy" : `copy ${i}`})${ext ? `.${ext}` : ""}`;
    if (!taken(candidate)) return candidate;
  }
  throw badRequest("Too many copies with this name.");
}

export function contentTypeFor(name: string): string {
  const ext = extOf(name);
  const map: Record<string, string> = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", avif: "image/avif",
    svg: "image/svg+xml", heic: "image/heic", bmp: "image/bmp", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime",
    webm: "video/webm", mkv: "video/x-matroska", ogv: "video/ogg", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg",
    m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac", opus: "audio/opus", pdf: "application/pdf",
    txt: "text/plain; charset=utf-8", md: "text/markdown; charset=utf-8", csv: "text/csv; charset=utf-8",
    json: "application/json", html: "text/plain; charset=utf-8", htm: "text/plain; charset=utf-8",
  };
  return map[ext] ?? "application/octet-stream";
}

import { KIND_LABEL, TONE_LABEL, baseOf, dateOf } from "./facts";
import type { FileFacts } from "./types";

export const TOKENS = ["year", "month", "month-name", "day", "date", "kind", "ext", "name", "camera", "tone"] as const;
export type Token = (typeof TOKENS)[number];

export const TOKEN_HELP: Record<Token, string> = {
  year: "Year, like 2026",
  month: "Month number, like 12",
  "month-name": "Month name, like December",
  day: "Day of the month, like 01",
  date: "Full date, like 2026-12-01",
  kind: "Kind of file, like Photos or Documents",
  ext: "Extension, like PDF",
  name: "The file's own name, without the extension",
  camera: "Camera that took the photo",
  tone: "Colour of the photo, like Golden hour",
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const TOKEN_RE = /\{([a-z-]+)\}/g;

export function unknownTokens(pattern: string): string[] {
  const bad: string[] = [];
  for (const m of pattern.matchAll(TOKEN_RE)) if (!(TOKENS as readonly string[]).includes(m[1])) bad.push(m[1]);
  return bad;
}

export const usesToken = (pattern: string, ...tokens: Token[]) => tokens.some((t) => pattern.includes(`{${t}}`));

const pad = (n: number) => String(n).padStart(2, "0");

function tokenValue(token: Token, f: FileFacts): string {
  const d = new Date(dateOf(f));
  switch (token) {
    case "year":
      return String(d.getFullYear());
    case "month":
      return pad(d.getMonth() + 1);
    case "month-name":
      return MONTHS[d.getMonth()];
    case "day":
      return pad(d.getDate());
    case "date":
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    case "kind":
      return KIND_LABEL[f.kind];
    case "ext":
      return f.ext ? f.ext.toUpperCase() : "No extension";
    case "name":
      return baseOf(f.name);
    case "camera":
      return f.camera || "Unknown camera";
    case "tone":
      return f.tone ? TONE_LABEL[f.tone] : "Everyday";
  }
}

export function fill(pattern: string, f: FileFacts): string {
  return pattern.replace(TOKEN_RE, (all, t: string) => ((TOKENS as readonly string[]).includes(t) ? tokenValue(t as Token, f) : all));
}

const ILLEGAL = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const encoder = new TextEncoder();

export function cutToBytes(s: string, max: number): string {
  if (encoder.encode(s).length <= max) return s;
  let out = "";
  let used = 0;
  for (const ch of s) {
    const n = encoder.encode(ch).length;
    if (used + n > max) break;
    out += ch;
    used += n;
  }
  return out;
}

export function cleanSegment(raw: string, maxBytes = 200): string {
  let s = raw.normalize("NFC").replace(ILLEGAL, "-").replace(/\s+/g, " ").trim();
  s = s.replace(/^\.+/, "").replace(/[. ]+$/, "");
  s = cutToBytes(s, maxBytes).replace(/[. ]+$/, "");
  if (RESERVED.test(s)) s += "_";
  return s;
}

export function destinationDir(pattern: string, f: FileFacts): string[] {
  return fill(pattern, f)
    .split(/[\\/]/)
    .map((s) => cleanSegment(s))
    .filter(Boolean);
}

export function cleanFileName(base: string, ext: string): string {
  const tail = ext ? "." + ext : "";
  const b = cleanSegment(base, 255 - encoder.encode(tail).length) || "Untitled";
  return b + tail;
}

// The extension always survives a rename, so a file never changes type by accident.
export function renamed(pattern: string, f: FileFacts): string {
  const realExt = f.name.slice(baseOf(f.name).length + 1);
  return cleanFileName(fill(pattern, f), realExt);
}

export function withNumber(name: string, n: number): string {
  const base = baseOf(name);
  const ext = name.slice(base.length);
  return cleanFileName(`${base} (${n})`, ext.replace(/^\./, ""));
}

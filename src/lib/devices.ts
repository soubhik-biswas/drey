import { getDb, now } from "./db";
import { sha256 } from "./crypto";
import { HttpError } from "./errors";
import { asSignInMethod, type SignInMethod } from "./auth";

export type DeviceKind = "desktop" | "phone" | "tablet" | "other";

export type Device = {
  id: string;
  device: string;
  kind: DeviceKind;
  ip: string | null;
  createdAt: number;
  lastSeenAt: number;
  current: boolean;
  method: SignInMethod | null;
};

const BROWSERS: [RegExp, string][] = [
  [/\bEdg(?:e|A|iOS)?\//, "Edge"],
  [/\bOPR\/|\bOpera\b/, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\bVivaldi\//, "Vivaldi"],
  [/\bFirefox\/|\bFxiOS\//, "Firefox"],
  [/\bChrome\/|\bCriOS\/|\bChromium\//, "Chrome"],
  [/\bVersion\/[\d.]+.*\bSafari\/|\bAppleWebKit\/.*\b(?:iPhone|iPad)\b/, "Safari"],
];

const TOOLS: [RegExp, string][] = [
  [/^curl\//i, "curl"],
  [/^Wget\//i, "Wget"],
  [/^rclone\//i, "rclone"],
  [/^python-requests\/|^Python-urllib\//i, "Python script"],
  [/^node-fetch|^undici|^node\b/i, "Script"],
];

export function parseDevice(ua: string | null | undefined): { name: string; kind: DeviceKind } {
  const s = (ua ?? "").trim();
  if (!s) return { name: "Unknown device", kind: "other" };
  for (const [re, name] of TOOLS) if (re.test(s)) return { name, kind: "other" };

  let os = "";
  let kind: DeviceKind = "desktop";
  if (/\biPad\b/.test(s)) (os = "iPad"), (kind = "tablet");
  else if (/\biPhone\b|\biPod\b/.test(s)) (os = "iPhone"), (kind = "phone");
  else if (/\bAndroid\b/.test(s)) (os = "Android"), (kind = /\bMobile\b/.test(s) ? "phone" : "tablet");
  else if (/\bCrOS\b/.test(s)) os = "ChromeOS";
  else if (/\bWindows\b/.test(s)) os = "Windows";
  else if (/\bMac OS X\b|\bMacintosh\b/.test(s)) os = "macOS";
  else if (/\bLinux\b|\bX11\b/.test(s)) os = "Linux";

  const browser = BROWSERS.find(([re]) => re.test(s))?.[1] ?? "";
  if (browser && os) return { name: `${browser} on ${os}`, kind };
  if (browser) return { name: browser, kind };
  if (os) return { name: `Browser on ${os}`, kind };
  return { name: "Unknown device", kind: "other" };
}

type SessionRow = { id: string; public_id: string; ip: string | null; user_agent: string | null; created_at: number; last_seen_at: number | null; method: string | null };

export function listDevices(userId: number, currentToken: string | undefined): Device[] {
  const currentHash = currentToken ? sha256(currentToken) : "";
  const rows = getDb()
    .prepare("select id, public_id, ip, user_agent, created_at, last_seen_at, method from sessions where user_id = ? and expires_at > ?")
    .all(userId, now()) as SessionRow[];
  return rows
    .map((r) => {
      const { name, kind } = parseDevice(r.user_agent);
      return {
        id: r.public_id,
        device: name,
        kind,
        ip: r.ip && r.ip !== "local" ? r.ip : null,
        createdAt: r.created_at,
        lastSeenAt: r.last_seen_at ?? r.created_at,
        current: r.id === currentHash,
        method: asSignInMethod(r.method),
      };
    })
    .sort((a, b) => Number(b.current) - Number(a.current) || b.lastSeenAt - a.lastSeenAt);
}

export function revokeDevice(userId: number, publicId: string, currentToken: string | undefined): { current: boolean; device: string } {
  const gone = () => new HttpError(404, "That device is already signed out.", "device_gone");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(publicId)) throw gone();
  const row = getDb().prepare("select id, user_agent from sessions where public_id = ? and user_id = ?").get(publicId, userId) as
    | { id: string; user_agent: string | null }
    | undefined;
  if (!row) throw gone();
  getDb().prepare("delete from sessions where id = ? and user_id = ?").run(row.id, userId);
  return { current: !!currentToken && row.id === sha256(currentToken), device: parseDevice(row.user_agent).name };
}

export function revokeOtherDevices(userId: number, currentToken: string | undefined): number {
  const r = getDb()
    .prepare("delete from sessions where user_id = ? and id != ?")
    .run(userId, currentToken ? sha256(currentToken) : "");
  return Number(r.changes);
}

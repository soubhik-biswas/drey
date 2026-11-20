import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export function dataDir(): string {
  const dir = path.resolve(process.env.DREY_DATA_DIR || "./data");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

let cachedSecret: { dir: string; value: string } | null = null;

export function appSecret(): string {
  if (process.env.DREY_SECRET && process.env.DREY_SECRET.length >= 16) return process.env.DREY_SECRET;
  const dir = dataDir();
  if (cachedSecret?.dir === dir) return cachedSecret.value;
  const file = path.join(dir, "secret.key");
  let value: string;
  if (fs.existsSync(file)) {
    value = fs.readFileSync(file, "utf8").trim();
  } else {
    value = crypto.randomBytes(32).toString("base64url");
    fs.writeFileSync(file, value, { mode: 0o600 });
  }
  cachedSecret = { dir, value };
  return value;
}

export function publicUrl(fallbackOrigin?: string): string {
  const url = process.env.DREY_PUBLIC_URL || fallbackOrigin || "http://localhost:3000";
  return url.replace(/\/+$/, "");
}

export function thumbnailsEnabled(): boolean {
  return (process.env.DREY_THUMBNAILS || "on") !== "off";
}

export function scanEveryMs(): number {
  const hours = Number(process.env.DREY_SCAN_EVERY_HOURS || 6);
  return Number.isFinite(hours) && hours > 0 ? hours * 3600_000 : 0;
}

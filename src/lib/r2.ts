export type Provider = "aws" | "r2";

// R2 takes "auto" as its region; no Amazon region has that name, so it also marks an R2 storage's prices.
export const R2_REGION = "auto";

const R2_HOST = /^[0-9a-f]{32}(\.(eu|fedramp))?\.r2\.cloudflarestorage\.com$/;
export const R2_NAME = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

export const providerOf = (endpoint: string | null | undefined): Provider => (endpoint ? "r2" : "aws");

export function isR2Endpoint(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && R2_HOST.test(u.hostname) && !u.port && !u.username && !u.password && `https://${u.hostname}` === value;
  } catch {
    return false;
  }
}

// Reads the "S3 API" address Cloudflare shows on a bucket's settings page, such as https://<account>.r2.cloudflarestorage.com/photos.
export function parseR2Address(input: string): { endpoint: string; name: string } | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || !R2_HOST.test(u.hostname) || u.port || u.username || u.password || u.search || u.hash) return null;
  const parts = u.pathname.split("/").filter(Boolean);
  if (parts.length !== 1 || !R2_NAME.test(parts[0])) return null;
  return { endpoint: `https://${u.hostname}`, name: parts[0] };
}

export const r2Address = (endpoint: string, name: string) => `${endpoint}/${name}`;

export const whereStored = (region: string | null | undefined) => (region === R2_REGION ? "Cloudflare R2" : region ?? "");

export const NO_ARCHIVE_ON_R2 = "Cloudflare R2 has no Archive or Deep freeze, so files there are always ready to open.";
export const NO_LOCK_ON_R2 = "Cloudflare R2 can’t lock files from Drey.";

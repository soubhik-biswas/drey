import { hosting } from "./hosting";
import pkg from "../../package.json";
import { getDb } from "./db";
import { publicUrl } from "./config";

const startedAt = Date.now();

export const appVersion = (): string => pkg.version;

export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core, pre = ""] = v.trim().replace(/^v/i, "").split("-", 2);
    return { nums: core.split(".").map((n) => Number.parseInt(n, 10) || 0), pre };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length, 3); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d) return Math.sign(d);
  }
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}

const HOSTS: Record<string, string> = { github: "github.com", gitlab: "gitlab.com", bitbucket: "bitbucket.org" };

export function sourceUrl(raw: unknown = (pkg as { repository?: unknown }).repository): string | null {
  const value = typeof raw === "string" ? raw : raw && typeof raw === "object" ? (raw as { url?: unknown }).url : null;
  if (typeof value !== "string" || !value.trim()) return null;
  let url = value.trim().replace(/^git\+/, "").replace(/\.git$/, "");
  const short = /^(github|gitlab|bitbucket):(.+)$/.exec(url);
  if (short) url = `https://${HOSTS[short[1]]}/${short[2]}`;
  else if (/^[\w.-]+\/[\w.-]+$/.test(url)) url = `https://github.com/${url}`;
  url = url.replace(/^git:\/\//, "https://").replace(/^ssh:\/\/[^@/]+@/, "https://").replace(/^[\w.-]+@([^:/]+):/, "https://$1/");
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString().replace(/\/$/, "") : null;
  } catch {
    return null;
  }
}

export function aboutInfo(origin?: string) {
  const schema = getDb().prepare("select version from schema_version").get() as { version: number } | undefined;
  const commit = process.env.DREY_BUILD_COMMIT || process.env.SOURCE_COMMIT || null;
  const builtAt = Number(process.env.DREY_BUILD_TIME ? Date.parse(process.env.DREY_BUILD_TIME) : NaN);
  return {
    name: "Drey",
    version: appVersion(),
    licence: pkg.license.replace(/-only$/, ""),
    description: pkg.description,
    build: {
      commit: commit ? commit.slice(0, 12) : null,
      builtAt: Number.isFinite(builtAt) ? builtAt : null,
      node: process.versions.node,
      platform: `${process.platform} ${process.arch}`,
      mode: process.env.NODE_ENV === "production" ? "production" : "development",
      schema: schema?.version ?? 0,
    },
    startedAt,
    instance: publicUrl(origin),
    updateFeed: !!process.env.DREY_UPDATE_URL,
    updateCommand: !!process.env.DREY_UPDATE_COMMAND?.trim(),
    source: sourceUrl(),
    hosting: hosting(),
  };
}

export type UpdateCheck =
  | { state: "off" }
  | { state: "current"; latest: string; checkedAt: number; url: string | null }
  | { state: "available"; latest: string; notes: string[]; url: string | null; publishedAt: number | null; checkedAt: number }
  | { state: "error"; error: string; checkedAt: number };

let cache: { at: number; feed: string; result: UpdateCheck } | null = null;

function notesOf(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((x): x is string => typeof x === "string").map((s) => s.trim()).filter(Boolean).slice(0, 12);
  if (typeof raw !== "string") return [];
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^[-*•]\s+/.test(l))
    .map((l) => l.replace(/^[-*•]\s+/, "").replace(/\*\*|__|`/g, ""))
    .slice(0, 12);
}

function safeLink(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function readFeed(body: unknown): { version: string; notes: string[]; url: string | null; publishedAt: number | null } | null {
  const first = Array.isArray(body) ? body.find((r) => r && !(r as { draft?: boolean; prerelease?: boolean }).draft && !(r as { prerelease?: boolean }).prerelease) : body;
  if (!first || typeof first !== "object") return null;
  const r = first as Record<string, unknown>;
  const version = typeof r.version === "string" ? r.version : typeof r.tag_name === "string" ? r.tag_name : null;
  if (!version || !/^v?\d+(\.\d+){0,3}(-[\w.]+)?$/.test(version.trim())) return null;
  const published = Date.parse(String(r.publishedAt ?? r.published_at ?? ""));
  return {
    version: version.trim().replace(/^v/i, ""),
    notes: notesOf(r.notes ?? r.body),
    url: safeLink(r.url ?? r.html_url),
    publishedAt: Number.isFinite(published) ? published : null,
  };
}

export async function checkForUpdate(opts: { force?: boolean; fetcher?: typeof fetch } = {}): Promise<UpdateCheck> {
  const feed = process.env.DREY_UPDATE_URL;
  if (!feed) return { state: "off" };
  if (!opts.force && cache && cache.feed === feed && Date.now() - cache.at < 3600_000) return cache.result;
  const checkedAt = Date.now();
  let result: UpdateCheck;
  try {
    const res = await (opts.fetcher ?? fetch)(feed, { headers: { accept: "application/json", "user-agent": `Drey/${appVersion()}` }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`The release address answered ${res.status}.`);
    const info = readFeed(await res.json().catch(() => null));
    if (!info) throw new Error("The release address didn't send a version Drey understands.");
    result =
      compareVersions(info.version, appVersion()) > 0
        ? { state: "available", latest: info.version, notes: info.notes, url: info.url, publishedAt: info.publishedAt, checkedAt }
        : { state: "current", latest: info.version, checkedAt, url: info.url };
  } catch (err) {
    const e = err as Error;
    result = { state: "error", error: e.name === "TimeoutError" ? "The release address didn't answer within 8 seconds." : !e.message || e.message === "fetch failed" ? "Couldn't reach the release address." : e.message, checkedAt };
  }
  cache = { at: checkedAt, feed, result };
  return result;
}

export function clearUpdateCache() {
  cache = null;
}

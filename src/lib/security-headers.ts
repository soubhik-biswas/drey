import { createHash } from "node:crypto";
import { themeBootScript } from "@/client/theme";

export type PolicyMode = "enforce" | "report" | "off";

export type RequestFacts = {
  nonce: string;
  dev: boolean;
  https: boolean;
  host: string;
  publicUrl?: string;
  mode: PolicyMode;
};

export const DEFAULT_POLICY_MODE: PolicyMode = "report";

// 180 days: long enough to count, short enough that a move off HTTPS is not a year-long lock-out.
export const TRANSPORT_MAX_AGE = 15_552_000;

export function policyMode(value: string | undefined): PolicyMode {
  const v = (value ?? "").trim().toLowerCase();
  return v === "enforce" || v === "report" || v === "off" ? v : DEFAULT_POLICY_MODE;
}

// The theme script is the one inline script Drey writes itself, and it never changes between requests.
const themeScriptSource = `'sha256-${createHash("sha256").update(themeBootScript).digest("base64")}'`;

// These four name nothing the app loads, so they can be enforced before the rest is proven.
export function guardPolicy(): string {
  return ["base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'", "object-src 'none'"].join("; ");
}

export function contentPolicy(f: Pick<RequestFacts, "nonce" | "dev" | "https">): string {
  // Files come straight from whichever storage is connected, so its host is not known here: any secure address is allowed for pictures, video and uploads only.
  const storage = f.https ? ["https:"] : ["https:", "http:"];
  const script = ["'self'", `'nonce-${f.nonce}'`, "'strict-dynamic'", themeScriptSource, ...(f.dev ? ["'unsafe-eval'"] : [])];
  const connect = ["'self'", "blob:", "data:", ...storage, ...(f.dev ? ["ws:", "wss:"] : [])];
  const rules: [string, string[]][] = [
    ["default-src", ["'self'"]],
    ["script-src", script],
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "blob:", "data:", ...storage]],
    ["media-src", ["'self'", "blob:", ...storage]],
    ["connect-src", connect],
    ["font-src", ["'self'", "data:"]],
    ["frame-src", ["'self'", "blob:", ...storage]],
    ["worker-src", ["'self'", "blob:"]],
    ["manifest-src", ["'self'"]],
  ];
  return [...rules.map(([name, sources]) => `${name} ${sources.join(" ")}`), guardPolicy()].join("; ");
}

function hostName(host: string): string {
  const h = host.trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1);
  return h.split(":")[0];
}

const isLocalHost = (name: string) => name === "localhost" || name.endsWith(".localhost") || name.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(name);

// Sent only where HTTPS is the address the owner chose: a browser that has seen it refuses plain http there for months.
export function transportPolicy(f: Pick<RequestFacts, "https" | "host" | "publicUrl">): string | null {
  if (!f.https) return null;
  const name = hostName(f.host);
  if (!name || isLocalHost(name)) return null;
  if (f.publicUrl) {
    try {
      const chosen = new URL(f.publicUrl);
      if (chosen.protocol !== "https:" || chosen.hostname.toLowerCase() !== name) return null;
    } catch {
      return null;
    }
  }
  return `max-age=${TRANSPORT_MAX_AGE}`;
}

const ENFORCED = "content-security-policy";
const WATCHED = "content-security-policy-report-only";

export type SecurityHeaders = { request: Record<string, string>; response: Record<string, string> };

export function securityHeaders(f: RequestFacts): SecurityHeaders {
  const response: Record<string, string> = {};
  const request: Record<string, string> = {};
  if (f.mode !== "off") {
    const full = contentPolicy(f);
    // The framework reads the nonce for its own scripts from this request header.
    request[ENFORCED] = full;
    if (f.mode === "enforce") response[ENFORCED] = full;
    else {
      response[ENFORCED] = guardPolicy();
      response[WATCHED] = full;
    }
  }
  const transport = transportPolicy(f);
  if (transport) response["strict-transport-security"] = transport;
  return { request, response };
}

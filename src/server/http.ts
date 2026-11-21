import { HttpError, badRequest, forbidden } from "@/lib/errors";
import { principalFrom, principalUser, type Principal, type RequestLike } from "@/lib/access";
import { enforceTwoStep } from "@/lib/two-step";
import { guardPublicVisit } from "@/lib/blocked-addresses";
import { publicUrl } from "@/lib/config";
import { requestContext, sourceOf } from "@/lib/activity";

export type CookieOptions = { maxAge?: number; httpOnly?: boolean; path?: string; sameSite?: "Lax" | "Strict" };

export type Ctx = {
  req: Request;
  url: URL;
  method: string;
  params: Record<string, string>;
  query: URLSearchParams;
  body: Record<string, unknown>;
  principal: Principal;
  ip: string;
  origin: string;
  setCookie(name: string, value: string, opts?: CookieOptions): void;
  clearCookie(name: string): void;
};

export type Handler = (ctx: Ctx) => unknown | Promise<unknown>;
type Route = { method: string; parts: string[]; handler: Handler };

const routes: Route[] = [];

export function route(method: string, pattern: string, handler: Handler) {
  routes.push({ method, parts: pattern.split("/").filter(Boolean), handler });
}

function match(method: string, path: string[]): { handler: Handler; params: Record<string, string> } | "method" | null {
  let methodMismatch = false;
  for (const r of routes) {
    if (r.parts.length !== path.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < r.parts.length; i++) {
      if (r.parts[i].startsWith(":")) params[r.parts[i].slice(1)] = decodeURIComponent(path[i]);
      else if (r.parts[i] !== path[i]) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    if (r.method !== method) {
      methodMismatch = true;
      continue;
    }
    return { handler: r.handler, params };
  }
  return methodMismatch ? "method" : null;
}

export function parseCookies(header: string | null): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (k) out.set(k, decodeURIComponent(part.slice(i + 1).trim()));
  }
  return out;
}

export function requestOrigin(req: Request): string {
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  return publicUrl(`${proto}://${host}`);
}

export function requestLike(req: Request, url: URL, cookies: Map<string, string>): RequestLike {
  return {
    cookie: (name) => cookies.get(name),
    header: (name) => req.headers.get(name) ?? (name === "x-drey-link" ? url.searchParams.get("link") ?? undefined : undefined),
  };
}

function serializeCookie(name: string, value: string, opts: CookieOptions, secure: boolean) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${opts.path ?? "/"}`, `SameSite=${opts.sameSite ?? "Lax"}`];
  if (opts.httpOnly !== false) parts.push("HttpOnly");
  if (secure) parts.push("Secure");
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${Math.floor(opts.maxAge)}`);
  return parts.join("; ");
}

export function json(data: unknown, status = 200, headers?: HeadersInit) {
  return new Response(JSON.stringify(data ?? { ok: true }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
}

export async function handle(req: Request, path: string[]): Promise<Response> {
  const url = new URL(req.url);
  const method = req.method.toUpperCase();
  const found = match(method, path);
  if (!found) return json({ error: { message: "Unknown API route.", code: "not_found" } }, 404);
  if (found === "method") return json({ error: { message: "Method not allowed.", code: "method" } }, 405);

  const cookies = parseCookies(req.headers.get("cookie"));
  const origin = requestOrigin(req);
  const setCookies: string[] = [];
  const secure = origin.startsWith("https://");
  try {
    if (method !== "GET" && method !== "HEAD") {
      const sentOrigin = req.headers.get("origin");
      const site = req.headers.get("sec-fetch-site");
      if ((sentOrigin && sentOrigin !== origin && sentOrigin !== new URL(req.url).origin) || site === "cross-site") {
        throw forbidden("Cross-site requests aren't allowed.");
      }
    }
    let body: Record<string, unknown> = {};
    if (method !== "GET" && method !== "HEAD") {
      const text = await req.text();
      if (text) {
        try {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed;
          else throw new Error();
        } catch {
          throw badRequest("The request body isn't valid JSON.");
        }
      }
    }
    const ctx: Ctx = {
      req,
      url,
      method,
      params: found.params,
      query: url.searchParams,
      body,
      principal: principalFrom(requestLike(req, url, cookies)),
      ip: req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? req.headers.get("x-real-ip") ?? "local",
      origin,
      setCookie: (name, value, opts = {}) => setCookies.push(serializeCookie(name, value, opts, secure)),
      clearCookie: (name) => setCookies.push(serializeCookie(name, "", { maxAge: 0 }, secure)),
    };
    guardPublicVisit(ctx.principal, path, ctx.ip);
    enforceTwoStep(principalUser(ctx.principal), path);
    const result = await requestContext.run({ source: sourceOf(ctx.principal, req.headers.get("user-agent")) }, () => found.handler(ctx));
    const res = result instanceof Response ? result : json(result);
    for (const c of setCookies) res.headers.append("Set-Cookie", c);
    return res;
  } catch (err) {
    if (err instanceof HttpError) {
      const res = json({ error: { message: err.message, code: err.code, ...err.extra } }, err.status);
      for (const c of setCookies) res.headers.append("Set-Cookie", c);
      return res;
    }
    console.error("[drey] api error:", err);
    return json({ error: { message: "Something went wrong on the server.", code: "internal" } }, 500);
  }
}

export const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : v == null ? fallback : String(v));
export const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) throw badRequest("Expected a number.");
  return n;
};
export const strList = (v: unknown): string[] => {
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) throw badRequest("Expected a list of paths.");
  return v as string[];
};

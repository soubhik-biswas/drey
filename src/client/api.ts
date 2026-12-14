"use client";

let linkToken: string | null = null;

export function setLinkToken(token: string | null) {
  linkToken = token;
}

export function getLinkToken() {
  return linkToken;
}

export const LINK_PAUSED_EVENT = "drey:link-paused";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const OFFLINE = "Can't reach Drey right now. Check your connection and try again.";
const UNREADABLE = "Drey isn't answering right now. Try again in a moment.";
const SLOW = "Drey is taking too long to answer. Try again.";
const STOPPED = "Stopped before Drey answered.";

export const READ_TIMEOUT = 30_000;

export type ApiOptions = {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  // Milliseconds, or null for none. Writes have none by default: a move or copy that is still running must not be reported as failed.
  timeout?: number | null;
};

export async function api<T = any>(path: string, opts: ApiOptions = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined ? "POST" : "GET");
  const limit = opts.timeout !== undefined ? opts.timeout : method === "GET" ? READ_TIMEOUT : null;
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (linkToken) headers["x-drey-link"] = linkToken;
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = limit ? setTimeout(() => ((timedOut = true), ctrl.abort()), limit) : undefined;
  const stop = () => ctrl.abort();
  if (opts.signal?.aborted) ctrl.abort();
  opts.signal?.addEventListener("abort", stop, { once: true });
  let res: Response;
  let text: string;
  try {
    res = await fetch("/api/v1" + path, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: "same-origin",
      signal: ctrl.signal,
    });
    text = await res.text();
  } catch {
    if (timedOut) throw new ApiError(0, SLOW, "timeout");
    if (opts.signal?.aborted) throw new ApiError(0, STOPPED, "aborted");
    throw new ApiError(0, OFFLINE, "network");
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", stop);
  }
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new ApiError(res.ok ? 502 : res.status, UNREADABLE, "bad_gateway");
    }
  }
  if (!res.ok) {
    const err = data?.error ?? {};
    if (err.code === "link_paused" && typeof window !== "undefined") window.dispatchEvent(new Event(LINK_PAUSED_EVENT));
    throw new ApiError(res.status, err.message ?? `Request failed (${res.status}).`, err.code, err);
  }
  return data as T;
}

export function apiUrl(path: string, params: Record<string, string | number> = {}) {
  const q = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  if (linkToken) q.set("link", linkToken);
  return `/api/v1${path}?${q}`;
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

"use client";

let linkToken: string | null = null;

export function setLinkToken(token: string | null) {
  linkToken = token;
}

export function getLinkToken() {
  return linkToken;
}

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

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (linkToken) headers["x-drey-link"] = linkToken;
  const res = await fetch("/api/v1" + path, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    credentials: "same-origin",
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = data?.error ?? {};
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

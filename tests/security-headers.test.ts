import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { themeBootScript } from "@/client/theme";
import { DEFAULT_POLICY_MODE, TRANSPORT_MAX_AGE, contentPolicy, guardPolicy, policyMode, securityHeaders, transportPolicy, type RequestFacts } from "@/lib/security-headers";
import { WANTED_PATH_HEADER } from "@/client/redirect";
import { config, proxy } from "@/proxy";

const live: RequestFacts = { nonce: "bm9uY2U", dev: false, https: true, host: "drive.example.org", publicUrl: "https://drive.example.org", mode: "enforce" };

const rule = (policy: string, name: string) =>
  policy
    .split("; ")
    .find((r) => r.startsWith(`${name} `))
    ?.split(" ")
    .slice(1) ?? [];

describe("content policy", () => {
  it("lets only Drey's own scripts run in production", () => {
    const script = rule(contentPolicy(live), "script-src");
    expect(script).toContain("'self'");
    expect(script).toContain("'nonce-bm9uY2U'");
    expect(script).toContain("'strict-dynamic'");
    expect(script).not.toContain("'unsafe-inline'");
    expect(script).not.toContain("'unsafe-eval'");
    expect(script.some((s) => /^https?:$/.test(s) || s === "*")).toBe(false);
  });

  it("allows the one inline script Drey writes, by its exact content", () => {
    const hash = createHash("sha256").update(themeBootScript).digest("base64");
    expect(rule(contentPolicy(live), "script-src")).toContain(`'sha256-${hash}'`);
  });

  it("lets pictures, video, uploads and document frames reach the connected storage over HTTPS", () => {
    const policy = contentPolicy(live);
    for (const name of ["img-src", "media-src", "connect-src", "frame-src"]) {
      expect(rule(policy, name), name).toContain("https:");
      expect(rule(policy, name), name).not.toContain("http:");
      expect(rule(policy, name), name).toContain("blob:");
    }
    expect(rule(policy, "default-src")).toEqual(["'self'"]);
    expect(rule(policy, "worker-src")).toEqual(["'self'", "blob:"]);
    expect(rule(policy, "manifest-src")).toEqual(["'self'"]);
  });

  it("also allows plain-http storage when Drey itself is on plain http", () => {
    const policy = contentPolicy({ ...live, https: false });
    for (const name of ["img-src", "media-src", "connect-src", "frame-src"]) expect(rule(policy, name), name).toContain("http:");
    expect(rule(policy, "script-src")).not.toContain("http:");
  });

  it("loosens scripts and live reload only while developing", () => {
    const dev = contentPolicy({ ...live, dev: true });
    expect(rule(dev, "script-src")).toContain("'unsafe-eval'");
    expect(rule(dev, "connect-src")).toEqual(expect.arrayContaining(["ws:", "wss:"]));
    expect(rule(contentPolicy(live), "connect-src")).not.toContain("ws:");
  });

  it("always carries the four rules that name nothing the app loads", () => {
    for (const part of ["base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'", "object-src 'none'"]) {
      expect(guardPolicy()).toContain(part);
      expect(contentPolicy(live)).toContain(part);
    }
  });
});

describe("HTTPS-only header", () => {
  it("is sent on the HTTPS address the owner chose", () => {
    expect(transportPolicy(live)).toBe(`max-age=${TRANSPORT_MAX_AGE}`);
    expect(transportPolicy({ ...live, host: "drive.example.org:443" })).toBe(`max-age=${TRANSPORT_MAX_AGE}`);
    expect(transportPolicy({ ...live, publicUrl: undefined })).toBe(`max-age=${TRANSPORT_MAX_AGE}`);
  });

  it("never covers other names under the same domain, and never asks for the browsers' built-in list", () => {
    expect(transportPolicy(live)).not.toMatch(/includeSubDomains|preload/i);
    expect(TRANSPORT_MAX_AGE).toBeGreaterThanOrEqual(15_552_000);
    expect(TRANSPORT_MAX_AGE).toBeLessThanOrEqual(31_536_000);
  });

  it("is never sent on plain http, on this computer, or on a bare number address", () => {
    expect(transportPolicy({ ...live, https: false })).toBeNull();
    for (const host of ["localhost:3000", "drey.localhost", "192.168.1.20", "192.168.1.20:8443", "[::1]:3000", ""]) expect(transportPolicy({ ...live, host, publicUrl: undefined }), host).toBeNull();
  });

  it("is not sent when the chosen address is plain http or another name", () => {
    expect(transportPolicy({ ...live, publicUrl: "http://drive.example.org" })).toBeNull();
    expect(transportPolicy({ ...live, publicUrl: "https://other.example.org" })).toBeNull();
    expect(transportPolicy({ ...live, publicUrl: "not an address" })).toBeNull();
  });
});

describe("which headers go out", () => {
  it("starts in the watching mode unless told otherwise", () => {
    expect(DEFAULT_POLICY_MODE).toBe("report");
    expect(policyMode(undefined)).toBe("report");
    expect(policyMode("nonsense")).toBe("report");
    expect(policyMode(" Enforce ")).toBe("enforce");
    expect(policyMode("off")).toBe("off");
  });

  it("enforces everything when asked", () => {
    const h = securityHeaders(live);
    expect(h.response["content-security-policy"]).toBe(contentPolicy(live));
    expect(h.response["content-security-policy-report-only"]).toBeUndefined();
    expect(h.request["content-security-policy"]).toContain("'nonce-bm9uY2U'");
  });

  it("while watching, sends the whole policy as report-only and nothing enforced beside it", () => {
    const h = securityHeaders({ ...live, mode: "report" });
    expect(h.response["content-security-policy"]).toBeUndefined();
    expect(h.response["content-security-policy-report-only"]).toBe(contentPolicy(live));
    expect(h.request["content-security-policy"]).toBeUndefined();
    expect(h.request["content-security-policy-report-only"]).toContain("'nonce-bm9uY2U'");
  });

  it("hands the framework the same header the browser gets, so its scripts carry the nonce", () => {
    for (const mode of ["enforce", "report"] as const) {
      const h = securityHeaders({ ...live, mode });
      expect(Object.keys(h.request)).toEqual(Object.keys(h.response).filter((name) => name.startsWith("content-security-policy")));
      for (const name of Object.keys(h.request)) expect(h.request[name]).toBe(h.response[name]);
    }
  });

  it("sends no content policy when switched off, but still the HTTPS-only header", () => {
    const h = securityHeaders({ ...live, mode: "off" });
    expect(h.response["content-security-policy"]).toBeUndefined();
    expect(h.request["content-security-policy"]).toBeUndefined();
    expect(h.response["strict-transport-security"]).toBe(`max-age=${TRANSPORT_MAX_AGE}`);
  });
});

describe("the proxy in front of every page", () => {
  const visit = (url: string, headers: Record<string, string> = {}) => proxy(new NextRequest(url, { headers }));
  const passedOn = (res: Response, name: string) => res.headers.get(`x-middleware-request-${name}`);

  it("stays out of the way of the API and of built files", () => {
    const [source] = config.matcher;
    const hit = (path: string) => new RegExp(`^${source}$`).test(path);
    for (const path of ["/api/v1/uploads/part", "/_next/static/chunks/a.js", "/_next/image", "/sw.js", "/manifest.webmanifest", "/icons.svg", "/icon-192.png", "/favicon.svg", "/mascot/wave.svg"]) expect(hit(path), path).toBe(false);
    for (const path of ["/", "/home", "/b/drive/Photos/Goa 2026", "/v/drive/Photos/DSC_4001.jpg", "/l/abc", "/signin", "/apiary"]) expect(hit(path), path).toBe(true);
  });

  it("gives each page a fresh nonce and hands it to the framework", () => {
    const a = visit("https://drive.example.org/home", { host: "drive.example.org" });
    const b = visit("https://drive.example.org/home", { host: "drive.example.org" });
    const nonce = (res: Response) => passedOn(res, "content-security-policy-report-only")?.match(/'nonce-([A-Za-z0-9+/_-]+={0,2})'/)?.[1];
    expect(nonce(a)).toBeTruthy();
    expect(nonce(a)).not.toBe(nonce(b));
    expect(a.headers.get("content-security-policy-report-only")).toContain(`'nonce-${nonce(a)}'`);
    expect(a.headers.get("content-security-policy")).toBeNull();
  });

  it("ignores a policy header sent by the browser", () => {
    const res = visit("https://drive.example.org/home", { host: "drive.example.org", "content-security-policy": "script-src 'nonce-chosenbyvisitor'" });
    expect(passedOn(res, "content-security-policy")).toBeNull();
    expect(passedOn(res, "content-security-policy-report-only")).not.toContain("chosenbyvisitor");
    expect(res.headers.get("x-middleware-override-headers")?.split(",")).not.toContain("content-security-policy");
  });

  it("reads HTTPS from the hosting service in front of it", () => {
    const res = visit("http://drive.example.org/home", { host: "drive.example.org", "x-forwarded-proto": "https" });
    expect(res.headers.get("strict-transport-security")).toBe(`max-age=${TRANSPORT_MAX_AGE}`);
    expect(visit("http://localhost:3000/home", { host: "localhost:3000" }).headers.get("strict-transport-security")).toBeNull();
  });

  it("notes the page that was asked for, path and query, for the sign-in redirect", () => {
    const res = visit("https://drive.example.org/b/drive/Photos/Goa%202026?view=list&_rsc=abc12", { host: "drive.example.org", [WANTED_PATH_HEADER]: "/chosen-by-visitor" });
    expect(passedOn(res, WANTED_PATH_HEADER)).toBe("/b/drive/Photos/Goa%202026?view=list");
  });
});

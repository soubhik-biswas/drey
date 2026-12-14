import { describe, expect, it } from "vitest";
import { safeNext, signInHref, wantedPath } from "@/client/redirect";

const origin = "https://drey.example";

describe("safeNext", () => {
  it("keeps same-site paths", () => {
    expect(safeNext("/b/photos?x=1")).toBe("/b/photos?x=1");
    expect(safeNext("/b/photos?x=1", origin)).toBe("/b/photos?x=1");
    expect(safeNext("/")).toBe("/");
  });

  it("rejects paths a browser would send to another site", () => {
    for (const bad of ["//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "https://evil.com", "evil.com", "", "javascript:alert(1)"]) {
      expect(safeNext(bad)).toBe("/");
      expect(safeNext(bad, origin)).toBe("/");
    }
  });

  it("rejects missing or repeated values", () => {
    expect(safeNext(undefined)).toBe("/");
    expect(safeNext(["/a", "/b"])).toBe("/");
  });
});

describe("the sign-in address for a page that needs an account", () => {
  it("carries the wanted page, path and query", () => {
    expect(signInHref("/b/drive/Photos/Goa%202026?view=list")).toBe("/signin?next=%2Fb%2Fdrive%2FPhotos%2FGoa%25202026%3Fview%3Dlist");
    expect(safeNext(new URL(signInHref("/b/drive/Photos?sort=size"), origin).searchParams.get("next"))).toBe("/b/drive/Photos?sort=size");
  });

  it("falls back to plain sign-in for anything that would leave the site", () => {
    for (const bad of ["//evil.com", "/\\evil.com", "/\t/evil.com", "https://evil.com", "javascript:alert(1)", "", null, undefined, ["/a"]]) expect(signInHref(bad)).toBe("/signin");
  });

  it("does not bother returning to Home, sign-in itself, setup, or an absurdly long address", () => {
    for (const path of ["/", "/signin", "/signin?next=/home", "/setup", `/b/${"a".repeat(600)}`]) expect(signInHref(path)).toBe("/signin");
  });

  it("drops the query the framework adds to its own background fetches", () => {
    expect(wantedPath("/photos", "?_rsc=1x2y")).toBe("/photos");
    expect(wantedPath("/photos", "?year=2026&_rsc=1x2y")).toBe("/photos?year=2026");
    expect(wantedPath("/photos", "")).toBe("/photos");
  });
});

import { describe, expect, it } from "vitest";
import { safeNext } from "@/client/redirect";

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

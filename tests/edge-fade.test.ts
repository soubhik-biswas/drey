import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { centred, fadeMask, scrollEdges } from "@/components/ui/edge-fade";

const read = (file: string) => fs.readFileSync(path.join(__dirname, "..", "src", file), "utf8");

describe("the hint that a strip of tabs goes on", () => {
  it("shows nothing when every tab fits", () => {
    expect(scrollEdges(0, 600, 600)).toEqual({ before: false, after: false });
    expect(scrollEdges(0, 600, 601)).toEqual({ before: false, after: false });
    expect(fadeMask({ before: false, after: false })).toBeUndefined();
  });

  it("fades the far edge at the start, both in the middle and the near edge at the end", () => {
    expect(scrollEdges(0, 358, 900)).toEqual({ before: false, after: true });
    expect(scrollEdges(200, 358, 900)).toEqual({ before: true, after: true });
    expect(scrollEdges(542, 358, 900)).toEqual({ before: true, after: false });
  });

  it("fades only the edges that have more", () => {
    const after = fadeMask({ before: false, after: true })!;
    expect(after.startsWith("linear-gradient(to right, #000, #000,")).toBe(true);
    expect(after.endsWith("#000 calc(100% - 40px), transparent)")).toBe(true);
    const before = fadeMask({ before: true, after: false })!;
    expect(before).toBe("linear-gradient(to right, transparent, #000 40px, #000)");
    const both = fadeMask({ before: true, after: true })!;
    expect(both).toBe("linear-gradient(to right, transparent, #000 40px, #000 calc(100% - 40px), transparent)");
  });

  it("brings the chosen tab to the middle without scrolling past the start", () => {
    expect(centred(700, 120, 358)).toBe(581);
    expect(centred(20, 80, 358)).toBe(0);
  });

  it("is one rule, used by both kinds of tab strip and never smooth when motion is reduced", () => {
    const tabs = read("components/ui/Tabs.tsx");
    expect(tabs.match(/useEdgeFade</g)?.length).toBe(2);
    expect(tabs).not.toMatch(/maskImage|addEventListener|ResizeObserver/);
    const hook = read("components/ui/edge-fade.ts");
    expect(hook).toMatch(/prefers-reduced-motion: reduce/);
    expect(hook).toMatch(/addEventListener\("scroll", read, \{ passive: true \}\)/);
    expect(hook).toMatch(/removeEventListener\("scroll", read\)/);
    expect(hook).toMatch(/watch\.disconnect\(\)/);
  });

  it("hints at more actions when the selection bar's row scrolls sideways on a phone", () => {
    const bar = read("components/library/SelectionBar.tsx");
    expect(bar).toMatch(/useEdgeFade<HTMLDivElement>\(\{ key: inline\.length \+ overflow\.length \}\)/);
    expect(bar).toMatch(/<div ref=\{fade\.ref\} style=\{fade\.style\} className="[^"]*\boverflow-x-auto\b/);
  });
});

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { duration } from "@/client/motion";

const root = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

function walk(dir: string, ends: RegExp): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const at = path.join(dir, e.name);
    if (e.isDirectory()) return walk(at, ends);
    return ends.test(e.name) ? [at] : [];
  });
}

const ms = (value: string) => (value.endsWith("ms") ? parseFloat(value) : parseFloat(value) * 1000);

// Timings that are allowed to stay literal, each with its own reduced-motion handling.
const LITERAL_OK = [/^animation: shimmer 1\.6s /, /^--animate-drain: drain var\(--toast-time, 6s\) /, /^animation-duration: 120ms !important;$/];

describe("motion rules", () => {
  const tokens = read("styles/tokens.css");
  const normal = Object.fromEntries([...tokens.matchAll(/^\s*--duration-([a-z]+):\s*([\d.]+m?s);/gm)].map((m) => [m[1], ms(m[2])]));
  const reduced = tokens.match(/@media \(prefers-reduced-motion: reduce\) \{\s*:root \{([^}]*)\}/)?.[1] ?? "";
  const calm = Object.fromEntries([...reduced.matchAll(/--duration-([a-z]+):\s*([\d.]+m?s)/g)].map((m) => [m[1], ms(m[2])]));

  it("keeps interface durations between 120 and 400 ms", () => {
    for (const name of ["instant", "quick", "base", "sheet"]) {
      expect(normal[name], name).toBeGreaterThanOrEqual(120);
      expect(normal[name], name).toBeLessThanOrEqual(400);
    }
  });

  it("uses the same durations in scripts as in styles", () => {
    for (const [name, seconds] of Object.entries(duration)) expect(normal[name], name).toBe(seconds * 1000);
  });

  it("shortens every duration to 120 ms or less when reduced motion is on", () => {
    expect(Object.keys(calm).sort()).toEqual(Object.keys(normal).sort());
    for (const [name, value] of Object.entries(calm)) expect(value, name).toBeLessThanOrEqual(120);
  });

  it("caps animations and stops smooth scrolling when reduced motion is on", () => {
    const rule = read("app/globals.css").match(/@media \(prefers-reduced-motion: reduce\) \{\s*html:focus-within[\s\S]*?\n\}/)?.[0] ?? "";
    expect(rule).toContain("scroll-behavior: auto");
    expect(rule).toContain("animation-duration: 120ms !important");
    expect(rule).toContain("animation-iteration-count: 1 !important");
  });

  it("times every transition and animation in the stylesheets with a duration token", () => {
    const literal = [...walk("styles", /\.css$/), "app/globals.css"].flatMap((file) =>
      read(file)
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => /(^|[\s(,])\d*\.?\d+m?s\b/.test(line) && !line.includes("--duration-") && !LITERAL_OK.some((ok) => ok.test(line)))
        .map((line) => `${file}: ${line}`),
    );
    expect(literal).toEqual([]);
  });

  it("never eases the focus ring in, so it is there the moment focus lands", () => {
    const base = read("app/globals.css").match(/:where\(a, button, summary, \[role="button"\]\) \{[^}]*\}/)?.[0] ?? "";
    expect(base).toContain("transition-duration: var(--duration-quick)");
    expect(base).not.toContain("box-shadow");
    expect(base).not.toMatch(/transition-property:[^;]*\ball\b/);
    const all = walk("components", /\.tsx$/).filter((file) => /\btransition-all\b/.test(read(file)));
    expect(all).toEqual([]);
  });

  it("uses duration tokens in components, or switches the transition off for reduced motion", () => {
    const raw = [...walk("components", /\.tsx$/), ...walk("app", /\.tsx$/)].flatMap((file) =>
      read(file)
        .split("\n")
        .filter((line) => /(^|[\s"'`:])duration-(\d|\[)/.test(line) && !line.includes("motion-reduce:transition-none"))
        .map((line) => `${file}: ${line.trim().slice(0, 80)}`),
    );
    expect(raw).toEqual([]);
  });
});

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { curve, duration } from "@/client/motion";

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

  it("keeps interface durations between 150 and 400 ms, except the 120 ms kept for things that leave", () => {
    for (const name of ["quick", "base", "sheet"]) {
      expect(normal[name], name).toBeGreaterThanOrEqual(150);
      expect(normal[name], name).toBeLessThanOrEqual(400);
    }
    expect(normal.instant).toBe(120);
  });

  it("lets menus, dialogs, sheets and notices leave on the exit curve, no slower than they arrive", () => {
    const files = [...walk("components", /\.tsx$/), ...walk("app", /\.tsx$/)];
    const exits = files.flatMap((file) =>
      read(file)
        .split("\n")
        .filter((line) => line.includes("data-[ending-style]:duration-"))
        .map((line) => ({ file, line })),
    );
    expect(exits.length).toBeGreaterThan(5);
    for (const { file, line } of exits) {
      const leave = line.match(/data-\[ending-style\]:duration-\(--duration-([a-z]+)\)/)?.[1];
      const arrive = line.match(/(?:^|[\s"'`])duration-\(--duration-([a-z]+)\)/)?.[1];
      expect(leave, file).toMatch(/^(instant|base)$/);
      expect(line, file).toContain("data-[ending-style]:ease-exit");
      if (leave && arrive) expect(normal[leave], file).toBeLessThanOrEqual(normal[arrive]);
    }
  });

  it("draws the same curves in scripts as in styles", () => {
    const token = (name: string) => tokens.match(new RegExp(`--ease-${name}:\\s*cubic-bezier\\(([^)]*)\\)`))?.[1].split(",").map(Number);
    expect(curve.drey.split(",").map(Number)).toEqual(token("drey"));
    expect(curve.exit.split(",").map(Number)).toEqual(token("exit"));
  });

  it("keeps every hand-timed animation in the script short and off when reduced motion is on", () => {
    const blocks = read("client/motion.ts").split(/\n(?=export function )/);
    const timed = blocks.filter((block) => /duration: \d/.test(block));
    expect(timed.length).toBeGreaterThan(0);
    for (const block of timed) {
      const name = block.match(/export function (\w+)/)?.[1];
      expect(block, name).toContain("reducedMotion()");
      for (const m of block.matchAll(/duration: (\d*\.?\d+)/g)) expect(Number(m[1]), name).toBeLessThanOrEqual(duration.brand);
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
    const all = [...walk("components", /\.tsx$/), ...walk("app", /\.tsx$/)].filter((file) => /\btransition-all\b|(^|[\s"'`])transition([\s"'`]|$)/m.test(read(file)));
    expect(all).toEqual([]);
    const sheets = [...walk("styles", /\.css$/), "app/globals.css"].filter((file) => /transition(-property)?:\s*all\b/.test(read(file)));
    expect(sheets).toEqual([]);
  });

  it("never eases a shadow on something that shows its focus ring as a shadow", () => {
    const eased = [...walk("components", /\.tsx$/), ...walk("app", /\.tsx$/)].flatMap((file) =>
      read(file)
        .split("\n")
        .filter((line) => /transition-\[[^\]]*box-shadow[^\]]*\]|transition-shadow/.test(line) && /focus-ring|focus-visible[\]:]*:shadow-|<(a|button|input|Link)\b/.test(line))
        .map((line) => `${file}: ${line.trim().slice(0, 80)}`),
    );
    expect(eased).toEqual([]);
  });

  it("lifts things under the pointer only when motion is welcome, and keeps the pointer on them", () => {
    const lifts = [...walk("components", /\.tsx$/), ...walk("app", /\.tsx$/)].flatMap((file) =>
      read(file)
        .split("\n")
        .filter((line) => /hover:(not-disabled:)?-translate-y-/.test(line))
        .map((line) => ({ file, line })),
    );
    expect(lifts.length).toBeGreaterThan(0);
    for (const { file, line } of lifts) {
      expect(line, file).not.toMatch(/(^|[\s"'`])(group-)?hover:(not-disabled:)?-translate-y-/);
      expect(line, file).toContain("lift-strip");
    }
    const strip = read("app/globals.css").match(/@utility lift-strip \{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(strip).toContain("prefers-reduced-motion: no-preference");
    expect(strip).toContain("top: 100%");
  });

  it("never sets smooth scrolling in a stylesheet, so keyboard and anchor jumps stay instant", () => {
    const smooth = [...walk("styles", /\.css$/), "app/globals.css"].filter((file) => /scroll-behavior:\s*smooth/.test(read(file)));
    expect(smooth).toEqual([]);
  });

  it("shows the busy cursor on a loading button, after the rule that hides the hand on disabled things", () => {
    const css = read("app/globals.css");
    expect(css.indexOf('[aria-busy="true"]:where(button, a, [role="button"])')).toBeGreaterThan(css.indexOf('label:has(:disabled, [data-disabled])'));
    expect(css).toMatch(/:where\(\s*button,[\s\S]*?select\s*\) \{\s*cursor: pointer;/);
    for (const file of ["components/ui/Button.tsx", "components/ui/IconButton.tsx"]) {
      expect(read(file), file).toContain("aria-disabled:not-aria-busy:pointer-events-none");
      expect(read(file), file).not.toMatch(/[\s"]aria-disabled:pointer-events-none/);
    }
  });

  it("moves the highlight through a menu at once, on links and plain items alike", () => {
    expect(read("components/ui/Menu.tsx").match(/export const menuItemClass =\s*"([^"]*)"/)?.[1]).toContain("transition-none");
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
